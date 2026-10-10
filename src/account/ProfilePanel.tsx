import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CardHoverPreview, FullCardPreview, FullItemPreview, FullModifierPreview, ItemHoverPreview, type PreviewItem } from '../game/CardPreview';
import { cardById, cards, classById, classes, modifierById, modifiers } from '../game/catalog';
import type { CardDefinition, CardRarity, ClassId } from '../game/types';
import type { AdminRole, AdminUser, LeaderboardRow, PlayerDeck, UserSettings } from './types';
import type { AccountController } from './useAccount';

type ProfileTab = 'overview' | 'inventory' | 'decks' | 'quests' | 'lore' | 'codex' | 'leaderboards' | 'settings' | 'admin-users';
type ClassScope = ClassId | 'convergence';
type LeaderboardMetric = 'xp' | 'pve' | 'pvp';
type ClaimedRewardPreview = {
  item: PreviewItem;
  rarity: Exclude<CardRarity, 'standard'>;
  quantity: number;
  itemId: string;
};
const newDeckValue = '__new_deck__';
const profileAssetUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`;
const allVectorsPortrait = profileAssetUrl('assets/art/all-vectors.png');
export interface ProfileDestination {
  key: number;
  tab: ProfileTab;
  classId?: ClassId;
  itemId?: string;
}
const googleScriptId = 'google-identity-services';
let googleScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityServices() {
  if (window.google?.accounts.id) return Promise.resolve();
  if (googleScriptPromise) return googleScriptPromise;
  googleScriptPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(googleScriptId) as HTMLScriptElement | null;
    const script = existing ?? document.createElement('script');
    const loaded = () => resolve();
    const failed = () => {
      googleScriptPromise = null;
      reject(new Error('Google sign-in could not be loaded.'));
    };
    script.addEventListener('load', loaded, { once: true });
    script.addEventListener('error', failed, { once: true });
    if (!existing) {
      script.id = googleScriptId;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
  return googleScriptPromise;
}

export function AccountExperience({
  account,
  guestAvatar,
  destination,
  onPracticeClass,
  onQueueClass,
}: {
  account: AccountController;
  guestAvatar: string;
  destination?: ProfileDestination | null;
  onPracticeClass?: (classId: ClassId) => void;
  onQueueClass?: (classId: ClassId) => void;
}) {
  const [open, setOpen] = useState(false);
  const profile = account.profile;
  const avatar = profile?.user.avatarUrl ?? guestAvatar;

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  useEffect(() => {
    if (destination) setOpen(true);
  }, [destination?.key]);

  return (
    <>
      <button
        className="account-dock"
        type="button"
        onClick={() => setOpen(true)}
        aria-label={profile ? `Open profile for ${profile.user.displayName}` : 'Open guest account menu'}
      >
        <img src={avatar} alt="" />
        <span>
          <small>{profile ? profile.rank.tier : 'Guest'}</small>
          <strong>{profile?.user.displayName ?? 'Guest Pilot'}</strong>
        </span>
      </button>
      {open ? (
        <div className="profile-overlay" role="presentation">
          <section
            className="profile-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={profile ? 'Pilot profile' : 'Pilot access'}
          >
            <button className="profile-back" type="button" onClick={() => setOpen(false)} aria-label="Back to game">
              <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            {profile ? (
              <ProfileWorkspace account={account} guestAvatar={guestAvatar} destination={destination} onPracticeClass={onPracticeClass} onQueueClass={onQueueClass} onClose={() => setOpen(false)} />
            ) : (
              <AuthWorkspace account={account} guestAvatar={guestAvatar} />
            )}
          </section>
        </div>
      ) : null}
    </>
  );
}

function AuthWorkspace({ account, guestAvatar }: { account: AccountController; guestAvatar: string }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    try {
      if (mode === 'login') {
        await account.login(String(values.get('identifier') ?? ''), String(values.get('password') ?? ''));
      } else {
        await account.register({
          username: String(values.get('username') ?? ''),
          email: String(values.get('email') ?? ''),
          displayName: String(values.get('displayName') ?? ''),
          password: String(values.get('password') ?? ''),
        });
      }
    } catch {
      // The account hook exposes a user-facing error in the dialog.
    }
  }

  return (
    <div className="auth-workspace">
      <aside className="auth-identity">
        <img src={guestAvatar} alt="" />
        <p className="eyebrow">Guest access</p>
        <h2>Build a persistent pilot record.</h2>
        <p>Guest play stays open. Sign in to keep drops, rank, quests, avatars, and custom class decks.</p>
      </aside>
      <form className="auth-form" onSubmit={submit}>
        <div className="segmented-control" aria-label="Account action">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
            Sign in
          </button>
          <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>
            Register
          </button>
        </div>
        <div>
          <p className="eyebrow">Pilot access</p>
          <h2>{mode === 'login' ? 'Return to the rift' : 'Create a pilot'}</h2>
        </div>
        {account.googleEnabled ? (
          <>
            <GoogleSignInButton account={account} />
            <div className="auth-divider"><span>or use a password</span></div>
          </>
        ) : account.status !== 'loading' && account.status !== 'unavailable' ? (
          <div className="google-config-notice" role="status">
            <strong>Google sign-in is not configured</strong>
            <span>Set google_client_id in api/config.local.php on the PHP server.</span>
          </div>
        ) : null}
        {mode === 'login' ? (
          <label>
            Username or email
            <input name="identifier" autoComplete="username" required />
          </label>
        ) : (
          <>
            <label>
              Username
              <input name="username" autoComplete="username" minLength={3} maxLength={24} required />
            </label>
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label>
              Display name
              <input name="displayName" autoComplete="nickname" maxLength={32} required />
            </label>
          </>
        )}
        <label>
          Password
          <input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={10} required />
        </label>
        {account.status === 'unavailable' ? <p className="form-error">Account server is unavailable. Guest play still works. If this persists, clear this site&apos;s cookies and try again.</p> : null}
        {account.error ? <p className="form-error">{account.error}</p> : null}
        <button className="primary-action" type="submit" disabled={Boolean(account.busy)}>
          {account.busy ? 'Transmitting...' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
      </form>
    </div>
  );
}

function ProfileWorkspace({
  account,
  guestAvatar,
  destination,
  onPracticeClass,
  onQueueClass,
  onClose,
}: {
  account: AccountController;
  guestAvatar: string;
  destination?: ProfileDestination | null;
  onPracticeClass?: (classId: ClassId) => void;
  onQueueClass?: (classId: ClassId) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ProfileTab>(destination?.tab ?? 'overview');
  const [classScope, setClassScope] = useState<ClassScope>(destination?.classId ?? 'starforged');
  const profile = account.profile;
  const isAdmin = profile?.user.role === 'admin';
  useEffect(() => {
    if (destination) setTab(destination.tab);
  }, [destination?.key, destination?.tab]);
  useEffect(() => {
    if (destination?.classId) setClassScope(destination.classId);
  }, [destination?.key, destination?.classId]);
  if (!profile) return null;

  return (
    <div className="profile-workspace">
      <aside className="profile-sidebar">
        <div className="profile-avatar-block">
          <img src={profile.user.avatarUrl ?? guestAvatar} alt="" />
          <span>
            <strong>{profile.user.displayName}</strong>
            <small>@{profile.user.username}</small>
          </span>
        </div>
        <nav aria-label="Profile sections">
          {(['overview', 'inventory', 'decks', 'quests', 'codex', 'leaderboards', 'lore', 'settings'] as ProfileTab[]).map((item) => (
            <button type="button" className={tab === item ? 'active' : ''} onClick={() => setTab(item)} key={item}>
              {item === 'codex' ? 'card codex' : item}
              {item === 'inventory' ? <span>{profile.inventory.reduce((sum, entry) => sum + entry.quantity, 0)}</span> : null}
              {item === 'quests' ? <span>{profile.quests.filter((quest) => quest.complete && !quest.claimed).length}</span> : null}
            </button>
          ))}
          {isAdmin ? (
            <>
              <div className="profile-admin-divider"><span>admin</span></div>
              <button type="button" className={tab === 'admin-users' ? 'active' : ''} onClick={() => setTab('admin-users')}>
                users
              </button>
            </>
          ) : null}
        </nav>
        <button className="link-action profile-logout" type="button" onClick={() => account.logout()} disabled={Boolean(account.busy)}>
          Sign out
        </button>
      </aside>
      <div className="profile-content">
        {account.error ? (
          <div className="form-error profile-error-banner" role="alert">
            <span>{account.error}</span>
            <button type="button" onClick={account.clearError} aria-label="Dismiss error">
              <span className="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </div>
        ) : null}
        {tab === 'overview' ? <OverviewPanel account={account} guestAvatar={guestAvatar} /> : null}
        {tab === 'inventory' ? <InventoryPanel account={account} classScope={classScope} setClassScope={setClassScope} focusItemId={destination?.itemId} onPracticeClass={onPracticeClass} onQueueClass={onQueueClass} onClose={onClose} /> : null}
        {tab === 'decks' ? <DeckPanel account={account} classScope={classScope} setClassScope={setClassScope} onPracticeClass={onPracticeClass} onQueueClass={onQueueClass} onClose={onClose} /> : null}
        {tab === 'quests' ? (
          <QuestPanel
            account={account}
            classScope={classScope}
            setClassScope={setClassScope}
            onPracticeClass={onPracticeClass}
            onQueueClass={onQueueClass}
            onClose={onClose}
            onOpenDeckBuilder={(classId) => {
              setClassScope(classId);
              setTab('decks');
            }}
          />
        ) : null}
        {tab === 'lore' ? <LoreAccessPanel /> : null}
        {tab === 'codex' ? <ProfileCodexPanel /> : null}
        {tab === 'leaderboards' ? <LeaderboardPanel account={account} /> : null}
        {tab === 'settings' ? <SettingsPanel account={account} /> : null}
        {tab === 'admin-users' && isAdmin ? <AdminUsersPanel account={account} /> : null}
      </div>
    </div>
  );
}

function OverviewPanel({ account, guestAvatar }: { account: AccountController; guestAvatar: string }) {
  const profile = account.profile!;
  const [displayName, setDisplayName] = useState(profile.user.displayName);
  const nextProgress = profile.rank.nextTierAt
    ? Math.min(100, Math.round((profile.rank.points / profile.rank.nextTierAt) * 100))
    : 100;

  useEffect(() => setDisplayName(profile.user.displayName), [profile.user.displayName]);

  async function selectAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await account.uploadAvatar(file);
    } catch {
      // The account hook reports upload validation errors.
    } finally {
      event.target.value = '';
    }
  }

  return (
    <section className="profile-section">
      <header className="section-heading">
        <div>
          <p className="eyebrow">Pilot profile</p>
          <h2>{profile.rank.tier} / Level {profile.rank.level}</h2>
        </div>
        <span className="access-badge">{profile.user.role} access</span>
      </header>
      <div className="overview-grid">
        <div className="avatar-editor">
          <img src={profile.user.avatarUrl ?? guestAvatar} alt="Current pilot avatar" />
          <label className="secondary-action avatar-upload">
            Upload avatar
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectAvatar} />
          </label>
          <small>PNG, JPEG, or WebP. Maximum 2 MB.</small>
        </div>
        <div className="identity-editor">
          <label>
            Display name
            <input value={displayName} maxLength={32} onChange={(event) => setDisplayName(event.target.value)} />
          </label>
          <label>
            Account email
            <input value={profile.user.email} disabled />
          </label>
          <button
            className="primary-action"
            type="button"
            disabled={Boolean(account.busy) || displayName.trim() === profile.user.displayName}
            onClick={() => account.updateDisplayName(displayName)}
          >
            Save profile
          </button>
        </div>
      </div>
      <div className="rank-panel">
        <div>
          <strong>{profile.rank.points} rank points</strong>
          <span>{profile.rank.nextTierAt ? `${profile.rank.nextTierAt - profile.rank.points} to next tier` : 'Maximum tier reached'}</span>
        </div>
        <div className="progress-track"><span style={{ width: `${nextProgress}%` }} /></div>
      </div>
      <div className="identity-provider-panel">
        <div>
          <p className="eyebrow">Sign-in methods</p>
          <strong>{profile.user.authProviders.includes('google') ? 'Google connected' : 'Password account'}</strong>
          <span>
            {profile.user.authProviders.includes('google')
              ? 'This pilot can sign in with its verified Google identity.'
              : 'Link Google only when its verified email matches this account.'}
          </span>
        </div>
        {account.googleEnabled && !profile.user.authProviders.includes('google') ? <GoogleSignInButton account={account} /> : null}
        {!account.googleEnabled && !profile.user.authProviders.includes('google') ? (
          <div className="google-config-notice compact" role="status">
            <strong>Google unavailable</strong>
            <span>Missing server configuration.</span>
          </div>
        ) : null}
      </div>
      <div className="stat-grid">
        <Stat label="Matches" value={profile.stats.matchesPlayed} />
        <Stat label="Wins" value={profile.stats.wins} />
        <Stat label="Losses" value={profile.stats.losses} />
        <Stat label="Drops" value={profile.inventory.reduce((sum, entry) => sum + entry.quantity, 0)} />
      </div>
    </section>
  );
}

function GoogleSignInButton({ account }: { account: AccountController }) {
  const container = useRef<HTMLDivElement>(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    const target = container.current;
    if (!target) return;
    target.replaceChildren();
    setLoadError('');

    Promise.all([account.getGoogleConfig(), loadGoogleIdentityServices()])
      .then(([configuration]) => {
        if (!active || !container.current || !window.google?.accounts.id) return;
        window.google.accounts.id.initialize({
          client_id: configuration.clientId,
          nonce: configuration.nonce,
          auto_select: false,
          cancel_on_tap_outside: true,
          callback(response) {
            account.googleLogin(response.credential).catch(() => undefined);
          },
        });
        const width = Math.max(220, Math.min(360, Math.floor(container.current.clientWidth)));
        window.google.accounts.id.renderButton(container.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width,
        });
      })
      .catch((caught) => {
        if (active) setLoadError(caught instanceof Error ? caught.message : 'Google sign-in could not be loaded.');
      });

    return () => {
      active = false;
    };
  }, [account.getGoogleConfig, account.googleLogin]);

  return (
    <div className="google-signin-region">
      <div ref={container} aria-label="Continue with Google" />
      {loadError ? <small>{loadError}</small> : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <div className="profile-stat"><strong>{value}</strong><span>{label}</span></div>;
}

function LoreAccessPanel() {
  return (
    <section className="profile-section lore-access-section">
      <header className="section-heading">
        <div><p className="eyebrow">Vast archive</p><h2>Vast Codex</h2></div>
      </header>
      <iframe className="embedded-lorebook" src={profileAssetUrl('lore/vector-parallax-lore-book.html')} title="Vector Parallax Vast Codex" />
    </section>
  );
}

function ProfileCodexPanel() {
  const [classScope, setClassScope] = useState<ClassScope>('convergence');
  const visibleCards = classScope === 'convergence' ? cards : cards.filter((card) => card.classId === classScope);
  return (
    <section className="profile-section">
      <header className="section-heading">
        <div><p className="eyebrow">Pattern archive</p><h2>Card Codex</h2></div>
        <span className="access-badge">{visibleCards.length} cards</span>
      </header>
      <ClassScopeTabs value={classScope} onChange={setClassScope} includeConvergence label="Codex class filter" />
      <div className="profile-codex-grid">
        {visibleCards.map((card) => <FullCardPreview card={card} className="codex-card" key={card.id} />)}
      </div>
    </section>
  );
}

function SettingsPanel({ account }: { account: AccountController }) {
  const profile = account.profile!;
  const settings = Object.assign({ helpMode: false, autoEndTurn: false, opponentPlaySpeed: 1 }, profile.settings ?? {});
  const [draftSettings, setDraftSettings] = useState(settings);

  useEffect(() => {
    setDraftSettings(settings);
  }, [settings.helpMode, settings.autoEndTurn, settings.opponentPlaySpeed]);

  async function update(next: Partial<UserSettings>) {
    setDraftSettings((current) => ({ ...current, ...next }));
    try {
      await account.updateSettings(next);
    } catch {
      setDraftSettings(settings);
      // The account hook exposes the request error at the top of the profile content.
    }
  }

  return (
    <section className="profile-section">
      <header className="section-heading">
        <div><p className="eyebrow">Interface tuning</p><h2>Settings</h2></div>
      </header>
      <div className="settings-list">
        <label className="settings-row">
          <span>
            <strong>Help Mode</strong>
            <small>Show the field guide by default during combat.</small>
          </span>
          <input type="checkbox" checked={draftSettings.helpMode} onChange={(event) => update({ helpMode: event.target.checked })} disabled={Boolean(account.busy)} />
        </label>
        <label className="settings-row">
          <span>
            <strong>Auto End Turn</strong>
            <small>Automatically pass when no card in hand can be paid for.</small>
          </span>
          <input type="checkbox" checked={draftSettings.autoEndTurn} onChange={(event) => update({ autoEndTurn: event.target.checked })} disabled={Boolean(account.busy)} />
        </label>
        <label className="settings-row slider-row">
          <span>
            <strong>Opponent Play Speed</strong>
            <small>{draftSettings.opponentPlaySpeed.toFixed(2)}x pacing for PvE card reveals and attacks.</small>
          </span>
          <input
            type="range"
            min="0.5"
            max="2"
            step="0.05"
            value={draftSettings.opponentPlaySpeed}
            onChange={(event) => update({ opponentPlaySpeed: Number(event.target.value) })}
            disabled={Boolean(account.busy)}
          />
        </label>
      </div>
    </section>
  );
}

function ClassScopeTabs({
  value,
  onChange,
  includeConvergence = false,
  label,
  onPracticeClass,
  onQueueClass,
  highlightClasses = [],
  onClose,
}: {
  value: ClassScope;
  onChange: (value: ClassScope) => void;
  includeConvergence?: boolean;
  label: string;
  onPracticeClass?: (classId: ClassId) => void;
  onQueueClass?: (classId: ClassId) => void;
  highlightClasses?: ClassId[];
  onClose?: () => void;
}) {
  function startPractice(classId: ClassId) {
    onPracticeClass?.(classId);
    onClose?.();
  }

  function queueForPvp(classId: ClassId) {
    onChange(classId);
    onQueueClass?.(classId);
  }

  return (
    <div className="class-tabs" aria-label={label}>
      {classes.map((classDef) => (
        <div className={`class-tab-split ${value === classDef.id ? 'active' : ''} ${highlightClasses.includes(classDef.id) ? 'has-claim' : ''}`} key={classDef.id}>
          <button type="button" className="class-filter-button" onClick={() => onChange(classDef.id)}>
            <img src={classDef.portrait} alt="" /><span>{classDef.name}</span>
          </button>
          {onPracticeClass || onQueueClass ? (
            <div className="class-action-buttons">
              {onPracticeClass ? (
                <button
                  type="button"
                  className="class-play-button pve"
                  onClick={() => startPractice(classDef.id)}
                  aria-label={`Start AI match as ${classDef.name} for PvE`}
                  title={`Start PvE match as ${classDef.name}`}
                >
                  <span>pve</span><span className="material-symbols-outlined" aria-hidden="true">play_arrow</span>
                </button>
              ) : null}
              {onQueueClass ? (
                <button
                  type="button"
                  className="class-play-button pvp"
                  onClick={() => queueForPvp(classDef.id)}
                  aria-label={`Queue for PvP as ${classDef.name}`}
                  title={`Queue for PvP as ${classDef.name}`}
                >
                  <span>pvp</span><span className="material-symbols-outlined" aria-hidden="true">play_arrow</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}
      {includeConvergence ? (
        <button type="button" className={`convergence-tab ${value === 'convergence' ? 'active' : ''}`} onClick={() => onChange('convergence')}>
          <img src={allVectorsPortrait} alt="" /><span>All Vectors</span>
        </button>
      ) : null}
    </div>
  );
}

function InventoryPanel({
  account,
  classScope,
  setClassScope,
  focusItemId,
  onPracticeClass,
  onQueueClass,
  onClose,
}: {
  account: AccountController;
  classScope: ClassScope;
  setClassScope: (value: ClassScope) => void;
  focusItemId?: string;
  onPracticeClass?: (classId: ClassId) => void;
  onQueueClass?: (classId: ClassId) => void;
  onClose?: () => void;
}) {
  const inventory = account.profile!.inventory;
  const [search, setSearch] = useState('');
  const [layout, setLayout] = useState<'compact' | 'cards'>('compact');
  const filteredInventory = (classScope === 'convergence' ? inventory : inventory.filter((item) => (cardById[item.cardId] ?? modifierById[item.cardId])?.classId === classScope))
    .filter((item) => {
      const found = cardById[item.cardId] ?? modifierById[item.cardId];
      const query = search.trim().toLowerCase();
      if (!query || !found) return true;
      return [
        found.name,
        found.role,
        found.rarity,
        found.classId,
        'kind' in found ? found.kind : '',
        found.tags.join(' '),
      ].join(' ').toLowerCase().includes(query);
    });
  const filteredTotal = filteredInventory.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    if (!focusItemId) return;
    const target = document.querySelector<HTMLElement>(`[data-inventory-item="${CSS.escape(focusItemId)}"]`);
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focusItemId, classScope, filteredInventory.length]);

  return (
    <section className="profile-section">
      <header className="section-heading">
        <div><p className="eyebrow">Recovered matter</p><h2>Inventory</h2></div>
        <span className="access-badge">{filteredTotal} bonus cards</span>
      </header>
      <ClassScopeTabs value={classScope} onChange={setClassScope} includeConvergence label="Inventory class filter" onPracticeClass={onPracticeClass} onQueueClass={onQueueClass} onClose={onClose} />
      <div className="inventory-toolbar">
        <label>
          Search inventory
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="name, rarity, role, tag..." />
        </label>
        <div className="icon-toggle" aria-label="Inventory layout">
          <button type="button" className={layout === 'compact' ? 'active' : ''} onClick={() => setLayout('compact')} aria-label="Compact inventory list" title="Compact list">
            <span className="material-symbols-outlined" aria-hidden="true">view_list</span>
          </button>
          <button type="button" className={layout === 'cards' ? 'active' : ''} onClick={() => setLayout('cards')} aria-label="Full card inventory grid" title="Full cards">
            <span className="material-symbols-outlined" aria-hidden="true">grid_view</span>
          </button>
        </div>
      </div>
      {filteredInventory.length === 0 ? (
        <div className="profile-empty"><strong>No matching drops recovered.</strong><span>Adjust search or class filters to widen the recovered matter list.</span></div>
      ) : layout === 'cards' ? (
        <div className="inventory-full-grid">
          {filteredInventory.map((item) => {
            const card = cardById[item.cardId];
            const modifier = modifierById[item.cardId];
            const previewItem = card ?? modifier;
            if (!previewItem) return null;
            return (
              <div className="inventory-full-item" data-inventory-item={item.cardId} key={item.cardId}>
                <b className="item-count-badge">x{item.quantity}</b>
                <FullItemPreview item={previewItem} className="inventory-full-preview" />
              </div>
            );
          })}
        </div>
      ) : (
        <div className="inventory-grid">
          {filteredInventory.map((item) => {
            const card = cardById[item.cardId];
            const modifier = modifierById[item.cardId];
            if (!card && !modifier) return null;
            const content = (
              <article
                className={`inventory-card ${card?.rarity ?? modifier!.rarity} ${modifier ? 'modifier-item' : ''}`}
                data-inventory-item={item.cardId}
              >
                <b className="item-count-badge">x{item.quantity}</b>
                {card ? <b className="card-charge-badge" aria-label={`${card.cost} charge`}>{card.cost}</b> : null}
                <img src={(card ?? modifier)!.art} alt="" />
                <div>
                  <small>{classById[(card ?? modifier)!.classId].name}</small>
                  <strong>{(card ?? modifier)!.name}</strong>
                  <span>
                    {card ? <b className={`type-label ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</b> : <b className={`type-label ${modifier!.kind}`}>{modifier!.kind === 'study' ? 'Study' : modifier!.kind === 'gene-mod' ? 'Gene Mod' : 'Artifact'}</b>}
                    <b className={`rarity-label ${(card ?? modifier)!.rarity}`}>{(card ?? modifier)!.rarity === 'standard' ? 'Common' : (card ?? modifier)!.rarity}</b>
                    {(card ?? modifier)!.role}
                  </span>
                </div>
              </article>
            );
            if (modifier) {
              return (
                <ItemHoverPreview item={modifier} followCursor key={item.cardId}>
                  {content}
                </ItemHoverPreview>
              );
            }
            return (
              <CardHoverPreview card={card} followCursor key={item.cardId}>
                {content}
              </CardHoverPreview>
            );
          })}
        </div>
      )}
    </section>
  );
}

function DeckPanel({
  account,
  classScope,
  setClassScope,
  onPracticeClass,
  onQueueClass,
  onClose,
}: {
  account: AccountController;
  classScope: ClassScope;
  setClassScope: (value: ClassScope) => void;
  onPracticeClass?: (classId: ClassId) => void;
  onQueueClass?: (classId: ClassId) => void;
  onClose?: () => void;
}) {
  const profile = account.profile!;
  const selectedClass: ClassId = classScope === 'convergence' ? 'starforged' : classScope;
  const classDecks = profile.decks[selectedClass];
  const customDecks = classDecks.customDecks ?? (classDecks.custom ? [classDecks.custom] : []);
  const equippedCustom = customDecks.find((deck) => deck.id === classDecks.equippedDeckId);
  const initialDeck = equippedCustom ?? customDecks[0];
  const initialCards = normalizeDeckCards(initialDeck?.cardIds ?? classDecks.default.cardIds, classDecks.default.cardIds);
  const initialModifiers = normalizeModifierLoadout(initialDeck?.modifierIds ?? []);
  const [selectedDeckId, setSelectedDeckId] = useState(initialDeck?.id ?? newDeckValue);
  const [deckName, setDeckName] = useState(initialDeck?.name ?? 'Custom Loadout');
  const [editingCards, setEditingCards] = useState<string[]>(initialCards);
  const [editingModifiers, setEditingModifiers] = useState<string[]>(initialModifiers);
  const [previewCardId, setPreviewCardId] = useState(initialCards[0]);
  const [previewModifierId, setPreviewModifierId] = useState('');
  const [selectedAvailableCardId, setSelectedAvailableCardId] = useState<string | null>(null);
  const requiredSize = classDecks.default.cardIds.length;

  useEffect(() => {
    if (classScope === 'convergence') setClassScope('starforged');
  }, [classScope, setClassScope]);

  useEffect(() => {
    const decks = profile.decks[selectedClass];
    const savedDecks = decks.customDecks ?? (decks.custom ? [decks.custom] : []);
    const activeDeck = savedDecks.find((deck) => deck.id === decks.equippedDeckId) ?? savedDecks[0];
    const activeCards = normalizeDeckCards(activeDeck?.cardIds ?? decks.default.cardIds, decks.default.cardIds);
    const activeModifiers = normalizeModifierLoadout(activeDeck?.modifierIds ?? []);
    setEditingCards(activeCards);
    setEditingModifiers(activeModifiers);
    setSelectedDeckId(activeDeck?.id ?? newDeckValue);
    setDeckName(activeDeck?.name ?? 'Custom Loadout');
    setPreviewCardId(activeCards[0]);
    setPreviewModifierId('');
    setSelectedAvailableCardId(null);
  }, [profile.decks, selectedClass]);

  const inventoryCounts = useMemo(
    () => new Map(profile.inventory.map((item) => [item.cardId, item.quantity])),
    [profile.inventory],
  );
  const defaultCounts = useMemo(() => countCards(classDecks.default.cardIds), [classDecks.default.cardIds]);
  const editingCounts = useMemo(() => countCards(editingCards), [editingCards]);
  const classCards = cards.filter((card) => card.classId === selectedClass);
  const previewCard = cardById[previewCardId] ?? classCards[0];
  const classModifiers = modifiers.filter((modifier) => modifier.classId === selectedClass);
  const ownedModifiers = classModifiers.filter((modifier) => (inventoryCounts.get(modifier.id) ?? 0) > 0);
  const previewModifier = previewModifierId ? modifierById[previewModifierId] : null;
  const previewItem: PreviewItem = previewModifier ?? previewCard;
  const availableCards = classCards
    .map((card) => ({
      card,
      available: (defaultCounts.get(card.id) ?? 0) + (inventoryCounts.get(card.id) ?? 0),
      inDeck: editingCounts.get(card.id) ?? 0,
    }))
    .filter((entry) => entry.available > 0)
    .sort((a, b) => sortCards(a.card.id, b.card.id));

  function selectAvailableCard(cardId: string) {
    const available = (defaultCounts.get(cardId) ?? 0) + (inventoryCounts.get(cardId) ?? 0);
    if ((editingCounts.get(cardId) ?? 0) >= available) return;
    setSelectedAvailableCardId((current) => (current === cardId ? null : cardId));
    setPreviewCardId(cardId);
    setPreviewModifierId('');
  }

  function loadDeck(deck: PlayerDeck | null) {
    const cardIds = normalizeDeckCards(deck?.cardIds ?? classDecks.default.cardIds, classDecks.default.cardIds);
    setSelectedDeckId(deck?.id ?? newDeckValue);
    setDeckName(deck?.name ?? 'Custom Loadout');
    setEditingCards(cardIds);
    setEditingModifiers(normalizeModifierLoadout(deck?.modifierIds ?? []));
    setPreviewCardId(cardIds[0]);
    setPreviewModifierId('');
    setSelectedAvailableCardId(null);
  }

  function selectSavedDeck(value: string) {
    if (value === newDeckValue) {
      loadDeck(null);
      return;
    }
    const deck = customDecks.find((candidate) => candidate.id === value);
    if (deck) loadDeck(deck);
  }

  function startNewDeck() {
    loadDeck(null);
  }

  function resetDraftToDefault() {
    const cardIds = normalizeDeckCards(classDecks.default.cardIds, classDecks.default.cardIds);
    setEditingCards(cardIds);
    setEditingModifiers([]);
    setPreviewCardId(cardIds[0]);
    setPreviewModifierId('');
    setSelectedAvailableCardId(null);
  }

  function toggleModifier(modifierId: string) {
    setPreviewModifierId(modifierId);
    setEditingModifiers((current) => {
      if (current.includes(modifierId)) return current.filter((candidate) => candidate !== modifierId);
      if (current.length >= 3) return current;
      return [...current, modifierId];
    });
  }

  function replaceDeckCard(index: number) {
    if (!selectedAvailableCardId) return;
    const available = (defaultCounts.get(selectedAvailableCardId) ?? 0) + (inventoryCounts.get(selectedAvailableCardId) ?? 0);
    if ((editingCounts.get(selectedAvailableCardId) ?? 0) >= available) return;
    setEditingCards((current) => {
      if (!current[index]) return current;
      const next = current.map((cardId, candidateIndex) => (candidateIndex === index ? selectedAvailableCardId : cardId));
      return sortDeckCards(next);
    });
    setPreviewCardId(selectedAvailableCardId);
    setPreviewModifierId('');
    setSelectedAvailableCardId(null);
  }

  return (
    <section className="profile-section deck-section">
      <header className="section-heading">
        <div><p className="eyebrow">Class loadouts</p><h2>Deck forge</h2></div>
        <span className={`deck-count ${editingCards.length === requiredSize ? 'ready' : ''}`}>{editingCards.length}/{requiredSize}</span>
      </header>
      <ClassScopeTabs value={selectedClass} onChange={setClassScope} label="Deck class" onPracticeClass={onPracticeClass} onQueueClass={onQueueClass} onClose={onClose} />
      <div className="deck-toolbar">
        <label>
          Saved deck
          <select value={selectedDeckId} onChange={(event) => selectSavedDeck(event.target.value)}>
            <option value={newDeckValue}>New deck from class default</option>
            {customDecks.map((deck) => (
              <option value={deck.id} key={deck.id}>
                {deck.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Deck name
          <input
            value={deckName}
            maxLength={32}
            onChange={(event) => setDeckName(event.target.value)}
            placeholder="Name this loadout"
          />
        </label>
        <div className="deck-actions">
          <button className="secondary-action" type="button" onClick={startNewDeck} disabled={Boolean(account.busy)}>
            New deck
          </button>
          <button className="secondary-action" type="button" onClick={resetDraftToDefault} disabled={Boolean(account.busy)}>
            Fill default
          </button>
          <button className="secondary-action" type="button" onClick={() => account.equipDeck(selectedClass, 'default')} disabled={Boolean(account.busy)}>
            {classDecks.equippedDeckId === classDecks.default.id ? 'Default equipped' : 'Use default'}
          </button>
          <button
            className="primary-action"
            type="button"
            disabled={editingCards.length !== requiredSize || Boolean(account.busy)}
            onClick={() => account.saveDeck(selectedClass, deckName, editingCards, selectedDeckId === newDeckValue ? undefined : selectedDeckId, editingModifiers)}
          >
            {selectedDeckId === newDeckValue ? 'Save and equip' : 'Rename / Save'}
          </button>
        </div>
      </div>
      <div className="deck-builder-layout">
        <section className="modifier-forge-panel">
          <div className="deck-panel-heading">
            <div>
              <p className="eyebrow">{modifierCategoryName(selectedClass)}</p>
              <strong>{editingModifiers.length}/3 passive slots equipped</strong>
            </div>
          </div>
          <div className="modifier-slot-grid" aria-label="Equipped modifiers">
            {Array.from({ length: 3 }, (_, index) => {
              const modifier = modifierById[editingModifiers[index]];
              return modifier ? (
                <button
                  type="button"
                  className={`modifier-slot filled ${modifier.rarity}`}
                  key={modifier.id}
                  onMouseEnter={() => setPreviewModifierId(modifier.id)}
                  onFocus={() => setPreviewModifierId(modifier.id)}
                  onClick={() => toggleModifier(modifier.id)}
                  aria-label={`Unequip ${modifier.name}`}
                >
                  <img src={modifier.art} alt="" />
                  <strong>{modifier.name}</strong>
                  <small>{modifier.role}</small>
                </button>
              ) : (
                <div className="modifier-slot empty" key={`empty-${index}`}>
                  <span>Empty</span>
                </div>
              );
            })}
          </div>
          <div className="available-modifier-grid" aria-label="Available modifiers">
            {ownedModifiers.length === 0 ? (
              <div className="profile-empty compact"><strong>No passives recovered.</strong><span>Quest rewards and match drops can unlock class passives.</span></div>
            ) : (
              ownedModifiers.map((modifier) => {
                const equipped = editingModifiers.includes(modifier.id);
                const blocked = !equipped && editingModifiers.length >= 3;
                return (
                  <button
                    type="button"
                    className={`available-modifier ${modifier.rarity} ${equipped ? 'selected' : ''}`}
                    key={modifier.id}
                    onMouseEnter={() => setPreviewModifierId(modifier.id)}
                    onFocus={() => setPreviewModifierId(modifier.id)}
                    onClick={() => {
                      setPreviewModifierId(modifier.id);
                      if (blocked) return;
                      toggleModifier(modifier.id);
                    }}
                    aria-disabled={blocked}
                  >
                    <img src={modifier.art} alt="" />
                    <strong>{modifier.name}</strong>
                    <small>{modifier.kind === 'study' ? 'Study' : modifier.kind === 'gene-mod' ? 'Gene Mod' : 'Artifact'} / {modifier.role}</small>
                  </button>
                );
              })
            )}
          </div>
        </section>
        <div className="deck-forge-main">
          <section className={`active-deck-panel ${selectedAvailableCardId ? 'replace-mode' : ''}`}>
            <div className="deck-panel-heading">
              <div>
                <p className="eyebrow">Current deck</p>
                <strong>{selectedAvailableCardId ? 'Choose a card to replace' : 'Hover to inspect / select a card below to replace'}</strong>
              </div>
              <span>{editingCards.filter((cardId) => cardById[cardId]?.kind === 'unit').length} units / {editingCards.filter((cardId) => cardById[cardId]?.kind === 'ability').length} abilities</span>
            </div>
            <div className="deck-thumb-grid" aria-label="Current deck cards">
              {editingCards.map((cardId, index) => {
                const card = cardById[cardId];
                if (!card) return null;
                return (
                  <button
                    type="button"
                    className={`deck-thumb ${card.kind} ${card.rarity} ${selectedAvailableCardId ? 'replace-target' : ''} ${previewCard.id === card.id ? 'inspected' : ''}`}
                    key={`${cardId}-${index}`}
                    onMouseEnter={() => {
                      setPreviewCardId(card.id);
                      setPreviewModifierId('');
                    }}
                    onFocus={() => {
                      setPreviewCardId(card.id);
                      setPreviewModifierId('');
                    }}
                    onClick={() => replaceDeckCard(index)}
                    aria-label={`${selectedAvailableCardId ? 'Replace' : 'Inspect'} deck slot ${index + 1} ${card.name}`}
                  >
                    <img src={card.art} alt="" />
                    <span className="card-charge-badge" aria-label={`${card.cost} charge`}>{card.cost}</span>
                    <strong>{card.name}</strong>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="available-deck-panel">
            <div className="deck-panel-heading">
              <div>
                <p className="eyebrow">Available cards</p>
                <strong>{selectedAvailableCardId ? `${cardById[selectedAvailableCardId]?.name} selected` : 'Select one card, then replace a deck card above'}</strong>
              </div>
              {selectedAvailableCardId ? (
                <button className="link-action" type="button" onClick={() => setSelectedAvailableCardId(null)}>
                  Cancel
                </button>
              ) : null}
            </div>
            <div className="available-card-grid" aria-label="Available cards">
              {availableCards.map(({ card, available, inDeck }) => {
                const remaining = available - inDeck;
                return (
                  <button
                    type="button"
                    className={`available-card ${card.kind} ${card.rarity} ${selectedAvailableCardId === card.id ? 'selected' : ''} ${remaining <= 0 ? 'depleted' : ''}`}
                    key={card.id}
                    onMouseEnter={() => {
                      setPreviewCardId(card.id);
                      setPreviewModifierId('');
                    }}
                    onFocus={() => {
                      setPreviewCardId(card.id);
                      setPreviewModifierId('');
                    }}
                    onClick={() => (remaining > 0 ? selectAvailableCard(card.id) : setPreviewCardId(card.id))}
                    aria-disabled={remaining <= 0}
                    aria-label={`Inspect ${card.name}`}
                  >
                    <img src={card.art} alt="" />
                    <span className="available-count">{remaining}/{available}</span>
                    <span className="card-charge-badge" aria-label={`${card.cost} charge`}>{card.cost}</span>
                    <strong>{card.name}</strong>
                    <small>
                      <b className={`type-label ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</b>
                      {card.cost} charge / {card.role}
                    </small>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
        <CardInspection item={previewItem} />
      </div>
    </section>
  );
}

function CardInspection({ item }: { item: PreviewItem }) {
  return 'cost' in item
    ? <FullCardPreview card={item} ariaLabel={`Inspecting ${item.name}`} />
    : <FullModifierPreview modifier={item} className="deck-inspector-modifier" />;
}

function countCards(cardIds: string[]) {
  const counts = new Map<string, number>();
  for (const cardId of cardIds) counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
  return counts;
}

function normalizeDeckCards(cardIds: string[], fallbackCardIds: string[]) {
  const requiredSize = fallbackCardIds.length;
  const next = cardIds.slice(0, requiredSize);
  const fallbackCounts = countCards(fallbackCardIds);
  const nextCounts = countCards(next);
  for (const cardId of fallbackCardIds) {
    if (next.length >= requiredSize) break;
    if ((nextCounts.get(cardId) ?? 0) >= (fallbackCounts.get(cardId) ?? 0)) continue;
    next.push(cardId);
    nextCounts.set(cardId, (nextCounts.get(cardId) ?? 0) + 1);
  }
  return sortDeckCards(next);
}

function normalizeModifierLoadout(modifierIds: string[]) {
  return Array.from(new Set(modifierIds.filter((modifierId) => modifierById[modifierId]))).slice(0, 3);
}

function modifierCategoryName(classId: ClassId) {
  if (classId === 'starforged') return 'Areas of Study';
  if (classId === 'broodmind') return 'Genetic Modifications';
  return 'Artifacts';
}

function sortCards(aId: string, bId: string) {
  const a = cardById[aId];
  const b = cardById[bId];
  if (!a || !b) return aId.localeCompare(bId);
  const kindRank = (card: CardDefinition) => (card.kind === 'unit' ? 0 : 1);
  return (
    kindRank(a) - kindRank(b) ||
    a.cost - b.cost ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}

function sortDeckCards(cardIds: string[]) {
  return [...cardIds].sort(sortCards);
}

function LeaderboardPanel({ account }: { account: AccountController }) {
  const [metric, setMetric] = useState<LeaderboardMetric>('xp');
  const [classScope, setClassScope] = useState<ClassScope>('convergence');
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [sortKey, setSortKey] = useState<keyof LeaderboardRow | 'pveRating' | 'pvpRating'>('rank');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    account
      .fetchLeaderboard(metric, classScope === 'convergence' ? 'global' : classScope)
      .then((response) => {
        if (active) setRows(response.rows);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : 'Leaderboard could not be loaded.');
      });
    return () => {
      active = false;
    };
  }, [account, classScope, metric]);

  const columns = leaderboardColumns(metric);
  const visibleRows = [...rows]
    .filter((row) =>
      columns.every((column) => {
        const filter = filters[column.key]?.trim().toLowerCase();
        return !filter || String(column.value(row)).toLowerCase().includes(filter);
      }),
    )
    .sort((a, b) => {
      const column = columns.find((candidate) => candidate.key === sortKey);
      const aValue = column?.value(a) ?? '';
      const bValue = column?.value(b) ?? '';
      const direction = sortDirection === 'asc' ? 1 : -1;
      return String(aValue).localeCompare(String(bValue), undefined, { numeric: true }) * direction;
    });

  function toggleSort(key: string) {
    setSortKey(key as typeof sortKey);
    setSortDirection((current) => (sortKey === key && current === 'asc' ? 'desc' : 'asc'));
  }

  return (
    <section className="profile-section leaderboard-section">
      <header className="section-heading">
        <div><p className="eyebrow">Command standings</p><h2>Leaderboards</h2></div>
        <span className="access-badge">{visibleRows.length} pilots</span>
      </header>
      <div className="leaderboard-modes" aria-label="Leaderboard metric">
        {[
          ['xp', 'XP Rank'],
          ['pve', 'PvE Skill'],
          ['pvp', 'PvP Skill'],
        ].map(([value, label]) => (
          <button type="button" className={metric === value ? 'active' : ''} onClick={() => setMetric(value as LeaderboardMetric)} key={value}>
            {label}
          </button>
        ))}
      </div>
      <ClassScopeTabs value={classScope} onChange={setClassScope} includeConvergence label="Leaderboard class filter" />
      {error ? <p className="form-error">{error}</p> : null}
      <div className="leaderboard-table-wrap">
        <table className="leaderboard-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key}>
                  <button type="button" onClick={() => toggleSort(column.key)}>
                    {column.label}{sortKey === column.key ? (sortDirection === 'asc' ? ' ▲' : ' ▼') : ''}
                  </button>
                  <input
                    value={filters[column.key] ?? ''}
                    onChange={(event) => setFilters((current) => ({ ...current, [column.key]: event.target.value }))}
                    aria-label={`Filter ${column.label}`}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={`${row.classId}:${row.displayName}:${row.rank}`}>
                {columns.map((column) => <td key={column.key}>{column.value(row)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {visibleRows.length === 0 ? <div className="profile-empty"><strong>No standings yet.</strong><span>Completed matches will seed the board.</span></div> : null}
      </div>
    </section>
  );
}

function leaderboardColumns(metric: LeaderboardMetric) {
  const shared = [
    { key: 'rank', label: '#', value: (row: LeaderboardRow) => row.rank },
    { key: 'displayName', label: 'Pilot', value: (row: LeaderboardRow) => row.displayName },
    { key: 'classId', label: 'Vector', value: (row: LeaderboardRow) => row.classId === 'global' ? 'All Vectors' : classById[row.classId]?.name ?? row.classId },
  ];
  if (metric === 'pve') {
    return [
      ...shared,
      { key: 'pveRating', label: 'PvE MMR', value: (row: LeaderboardRow) => row.pve.rating },
      { key: 'pveWins', label: 'Wins', value: (row: LeaderboardRow) => row.pve.wins },
      { key: 'pveLosses', label: 'Losses', value: (row: LeaderboardRow) => row.pve.losses },
      { key: 'pveMatches', label: 'Matches', value: (row: LeaderboardRow) => row.pve.matches },
    ];
  }
  if (metric === 'pvp') {
    return [
      ...shared,
      { key: 'pvpRating', label: 'PvP MMR', value: (row: LeaderboardRow) => row.pvp.rating },
      { key: 'pvpWins', label: 'Wins', value: (row: LeaderboardRow) => row.pvp.wins },
      { key: 'pvpLosses', label: 'Losses', value: (row: LeaderboardRow) => row.pvp.losses },
      { key: 'pvpMatches', label: 'Matches', value: (row: LeaderboardRow) => row.pvp.matches },
    ];
  }
  return [
    ...shared,
    { key: 'rankPoints', label: 'XP', value: (row: LeaderboardRow) => row.rankPoints },
    { key: 'wins', label: 'Wins', value: (row: LeaderboardRow) => row.wins },
    { key: 'losses', label: 'Losses', value: (row: LeaderboardRow) => row.losses },
    { key: 'matchesPlayed', label: 'Matches', value: (row: LeaderboardRow) => row.matchesPlayed },
  ];
}

function AdminUsersPanel({ account }: { account: AccountController }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('createdAt');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [draft, setDraft] = useState({ displayName: '', role: 'player', status: 'active' });
  const [panelError, setPanelError] = useState('');
  const [note, setNote] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; user: AdminUser } | null>(null);

  const loadUsers = useCallback(() => {
    let active = true;
    setPanelError('');
    account
      .fetchAdminUsers(search, sortKey, sortDirection)
      .then((response) => {
        if (!active) return;
        setRoles(response.roles);
        setUsers(response.users);
        setSelectedUser((current) => current ? response.users.find((user) => user.id === current.id) ?? current : response.users[0] ?? null);
      })
      .catch((caught) => {
        if (active) setPanelError(caught instanceof Error ? caught.message : 'Admin users could not be loaded.');
      });
    return () => {
      active = false;
    };
  }, [account, search, sortDirection, sortKey]);

  useEffect(() => loadUsers(), [loadUsers]);

  useEffect(() => {
    if (!selectedUser) return;
    setDraft({ displayName: selectedUser.displayName, role: selectedUser.role, status: selectedUser.status });
  }, [selectedUser?.id, selectedUser?.role, selectedUser?.status]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);

  function toggleSort(key: string) {
    setSortKey(key);
    setSortDirection((current) => (sortKey === key && current === 'asc' ? 'desc' : 'asc'));
  }

  async function selectUser(user: AdminUser) {
    setSelectedUser(user);
    setNote('');
    try {
      const response = await account.fetchAdminUser(user.id);
      setRoles(response.roles);
      setSelectedUser(response.user);
    } catch (caught) {
      setPanelError(caught instanceof Error ? caught.message : 'User details could not be loaded.');
    }
  }

  async function saveSelected() {
    if (!selectedUser) return;
    setNote('');
    try {
      const response = await account.updateAdminUser(selectedUser.id, draft);
      setRoles(response.roles);
      setSelectedUser(response.user);
      setUsers((current) => current.map((user) => (user.id === response.user.id ? response.user : user)));
      setNote('Access values saved.');
    } catch {
      // The account hook exposes the server error at the top of the profile panel.
    }
  }

  async function disableUser(user: AdminUser) {
    setMenu(null);
    try {
      const response = await account.updateAdminUser(user.id, { status: 'disabled' });
      setSelectedUser(response.user);
      setUsers((current) => current.map((item) => (item.id === response.user.id ? response.user : item)));
      setNote(`${response.user.displayName} disabled.`);
    } catch {
      // The account hook exposes the server error at the top of the profile panel.
    }
  }

  const columns = [
    ['username', 'Username'],
    ['displayName', 'Display'],
    ['email', 'Email'],
    ['role', 'Role'],
    ['status', 'Status'],
    ['rankPoints', 'XP'],
    ['matchesPlayed', 'Matches'],
    ['wins', 'Wins'],
    ['createdAt', 'Created'],
  ];

  return (
    <section className="profile-section admin-users-section">
      <header className="section-heading">
        <div><p className="eyebrow">Administrative access</p><h2>Users</h2></div>
        <span className="access-badge">{users.length} accounts</span>
      </header>
      <div className="admin-toolbar">
        <label>
          Search all account fields
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="pilot, email, role, status..." />
        </label>
        {note ? <span className="admin-note">{note}</span> : null}
      </div>
      {panelError ? <p className="form-error">{panelError}</p> : null}
      <div className="admin-users-grid">
        <div className="admin-table-wrap">
          <table className="leaderboard-table admin-users-table">
            <thead>
              <tr>
                {columns.map(([key, label]) => (
                  <th key={key}>
                    <button type="button" onClick={() => toggleSort(key)}>
                      {label}{sortKey === key ? (sortDirection === 'asc' ? ' ^' : ' v') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr
                  key={user.id}
                  className={selectedUser?.id === user.id ? 'selected' : ''}
                  onClick={() => selectUser(user)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu({ x: event.clientX, y: event.clientY, user });
                  }}
                >
                  <td>{user.username}</td>
                  <td>{user.displayName}</td>
                  <td>{user.email}</td>
                  <td>{user.role}</td>
                  <td>{user.status}</td>
                  <td>{user.rankPoints}</td>
                  <td>{user.matchesPlayed}</td>
                  <td>{user.wins}</td>
                  <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {users.length === 0 ? <div className="profile-empty"><strong>No users found.</strong><span>Adjust the search phrase.</span></div> : null}
        </div>
        <aside className="admin-detail-panel">
          {selectedUser ? (
            <>
              <p className="eyebrow">Selected account</p>
              <h3>{selectedUser.displayName}</h3>
              <dl className="admin-detail-list">
                <div><dt>Username</dt><dd>{selectedUser.username}</dd></div>
                <div><dt>Email</dt><dd>{selectedUser.email}</dd></div>
                <div><dt>Created</dt><dd>{new Date(selectedUser.createdAt).toLocaleString()}</dd></div>
                <div><dt>Updated</dt><dd>{new Date(selectedUser.updatedAt).toLocaleString()}</dd></div>
              </dl>
              <label>
                Display name
                <input value={draft.displayName} onChange={(event) => setDraft((current) => ({ ...current, displayName: event.target.value }))} maxLength={32} />
              </label>
              <label>
                Access level
                <select value={draft.role} onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value }))}>
                  {roles.map((role) => <option value={role.id} key={role.id}>{role.name}</option>)}
                </select>
              </label>
              <label>
                Account status
                <select value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))}>
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </select>
              </label>
              <div className="admin-stat-grid">
                <span><strong>{selectedUser.rankPoints}</strong><small>XP</small></span>
                <span><strong>{selectedUser.matchesPlayed}</strong><small>matches</small></span>
                <span><strong>{selectedUser.wins}</strong><small>wins</small></span>
                <span><strong>{selectedUser.losses}</strong><small>losses</small></span>
                <span><strong>{selectedUser.skill.pve.rating}</strong><small>PvE MMR</small></span>
                <span><strong>{selectedUser.skill.pvp.rating}</strong><small>PvP MMR</small></span>
                <span><strong>{selectedUser.inventoryCount}</strong><small>items</small></span>
                <span><strong>{selectedUser.deckCount}</strong><small>decks</small></span>
              </div>
              <button className="primary-action" type="button" onClick={saveSelected} disabled={Boolean(account.busy)}>
                Save access
              </button>
            </>
          ) : (
            <div className="profile-empty"><strong>No account selected.</strong><span>Select a user from the table.</span></div>
          )}
        </aside>
      </div>
      {menu ? (
        <div className="admin-context-menu" style={{ left: menu.x, top: menu.y }} role="menu">
          <button type="button" role="menuitem" onClick={() => disableUser(menu.user)}>Disable</button>
          <button type="button" role="menuitem" onClick={() => { setSelectedUser(menu.user); setMenu(null); setNote('Edit the selected account display name, then save access.'); }}>Rename</button>
          <button type="button" role="menuitem" onClick={() => { setSelectedUser(menu.user); setMenu(null); setNote('Password reset needs a token/email workflow before it can be safely enabled.'); }}>Reset password</button>
        </div>
      ) : null}
    </section>
  );
}

function QuestPanel({
  account,
  classScope,
  setClassScope,
  onPracticeClass,
  onQueueClass,
  onClose,
  onOpenDeckBuilder,
}: {
  account: AccountController;
  classScope: ClassScope;
  setClassScope: (value: ClassScope) => void;
  onPracticeClass?: (classId: ClassId) => void;
  onQueueClass?: (classId: ClassId) => void;
  onClose?: () => void;
  onOpenDeckBuilder: (classId: ClassId, itemId?: string) => void;
}) {
  const quests = account.profile!.quests;
  const [claimMessage, setClaimMessage] = useState('');
  const [claimReveal, setClaimReveal] = useState<{ rewards: ClaimedRewardPreview[]; source: string; classId: ClassId; rankPoints: number } | null>(null);
  const visibleQuests = classScope === 'convergence' ? quests : quests.filter((quest) => quest.classId === classScope);
  const claimReadyClasses = classes
    .filter((classDef) => quests.some((quest) => quest.classId === classDef.id && quest.complete && !quest.claimed))
    .map((classDef) => classDef.id);

  async function claim(questId: string, classId: ClassId) {
    try {
      const reward = await account.claimQuest(questId, classId);
      const quest = quests.find((candidate) => candidate.id === questId && candidate.classId === classId);
      const cardNames = reward.cards
        .map((card) => `${cardById[card.cardId]?.name ?? modifierById[card.cardId]?.name ?? card.cardId} x${card.quantity}`)
        .join(' and ');
      setClaimMessage(`Recovered ${cardNames} and ${reward.rankPoints} rank points.`);
      const rewards: ClaimedRewardPreview[] = [];
      for (const claimedReward of reward.cards) {
        const item: PreviewItem | undefined = cardById[claimedReward.cardId] ?? modifierById[claimedReward.cardId];
        if (!item) continue;
        rewards.push({
          item,
          rarity: claimedReward.rarity,
          quantity: claimedReward.quantity,
          itemId: claimedReward.cardId,
        });
      }
      if (rewards.length > 0) {
        setClaimReveal({
          rewards,
          source: quest?.name ?? 'Quest reward',
          classId,
          rankPoints: reward.rankPoints,
        });
      }
    } catch {
      setClaimMessage('');
    }
  }

  return (
    <section className="profile-section">
      <header className="section-heading"><div><p className="eyebrow">Active directives</p><h2>Quests</h2></div></header>
      <ClassScopeTabs value={classScope} onChange={setClassScope} includeConvergence label="Quest class filter" onPracticeClass={onPracticeClass} onQueueClass={onQueueClass} highlightClasses={claimReadyClasses} onClose={onClose} />
      {claimMessage ? <p className="reward-message">{claimMessage}</p> : null}
      <div className="quest-list">
        {visibleQuests.map((quest) => {
          const percent = Math.min(100, Math.round((quest.progress / quest.goal) * 100));
          return (
            <article className={`quest-row ${quest.complete ? 'complete' : ''}`} key={`${quest.classId}:${quest.id}`}>
              <div className="quest-main">
                <small>{quest.difficulty} / {quest.claimed ? 'Claimed' : quest.complete ? 'Complete' : 'In progress'}</small>
                <strong>{quest.name}</strong>
                <span>{quest.description}</span>
                <div className="progress-track"><span style={{ width: `${percent}%` }} /></div>
                <b>{quest.progress}/{quest.goal}</b>
              </div>
              <div className="quest-reward">
                <div className="quest-reward-cards">
                  {quest.rewards.map((reward) => {
                    const rewardCard = cardById[reward.cardId];
                    const rewardModifier = modifierById[reward.cardId];
                    const content = (
                      <div className={`quest-reward-card ${reward.rarity}`}>
                        {rewardCard || rewardModifier ? <img src={(rewardCard ?? rewardModifier)!.art} alt="" /> : null}
                        <span>{rewardCard?.name ?? rewardModifier?.name ?? reward.cardId} x{reward.quantity}<small>{reward.itemType === 'modifier' ? 'passive' : reward.rarity}</small></span>
                      </div>
                    );
                    return (
                      <ItemHoverPreview item={rewardCard ?? rewardModifier} followCursor key={reward.cardId}>
                        {content}
                      </ItemHoverPreview>
                    );
                  })}
                </div>
                <span className="quest-rank-reward">+{quest.rewardRankPoints} rank</span>
                <button className="primary-action" type="button" disabled={!quest.complete || quest.claimed || Boolean(account.busy)} onClick={() => claim(quest.id, quest.classId)}>
                  {quest.claimed ? 'Claimed' : 'Claim'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {claimReveal ? (
        <QuestRewardSummary
          reveal={claimReveal}
          onOpenDeckBuilder={(itemId) => {
            onOpenDeckBuilder(claimReveal.classId, itemId);
            setClaimReveal(null);
          }}
          onDismiss={() => setClaimReveal(null)}
        />
      ) : null}
    </section>
  );
}

function QuestRewardSummary({
  reveal,
  onOpenDeckBuilder,
  onDismiss,
}: {
  reveal: { rewards: ClaimedRewardPreview[]; source: string; classId: ClassId; rankPoints: number };
  onOpenDeckBuilder: (itemId: string) => void;
  onDismiss: () => void;
}) {
  const primaryReward = reveal.rewards[0];
  return (
    <div className="quest-reward-summary-backdrop" role="presentation">
      <section className="quest-reward-summary" role="dialog" aria-modal="true" aria-label="Quest rewards recovered">
        <p className="eyebrow">Quest complete</p>
        <h2>Recovered patterns</h2>
        <span className="quest-reward-source">Source: {reveal.source}</span>
        <div className={`quest-reward-preview-grid ${reveal.rewards.length > 1 ? 'multiple' : ''}`}>
          {reveal.rewards.map((reward) => (
            <div className={`quest-reward-preview ${reward.rarity}`} key={reward.itemId}>
              <header>
                <strong>Received {reward.rarity} {reward.quantity > 1 ? `x${reward.quantity}` : ''}</strong>
              </header>
              <FullItemPreview item={reward.item} className="quest-reward-full-card" />
            </div>
          ))}
        </div>
        <p className="quest-reward-detail">+{reveal.rankPoints} rank points. Add recovered cards or passives from the deck forge.</p>
        <div className="quest-reward-actions">
          {primaryReward ? (
            <button type="button" className="primary-action deck-action" onClick={() => onOpenDeckBuilder(primaryReward.itemId)}>
              Deck
            </button>
          ) : null}
          <button type="button" className="primary-action" onClick={onDismiss}>
            Done
          </button>
        </div>
      </section>
    </div>
  );
}
