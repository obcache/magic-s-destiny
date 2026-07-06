import { useEffect, useMemo, useRef, useState } from 'react';
import { cardById, cards, classById, classes } from '../game/catalog';
import type { CardDefinition, ClassId } from '../game/types';
import type { AccountController } from './useAccount';

type ProfileTab = 'overview' | 'inventory' | 'decks' | 'quests';
export interface ProfileDestination {
  key: number;
  tab: ProfileTab;
  classId?: ClassId;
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
}: {
  account: AccountController;
  guestAvatar: string;
  destination?: ProfileDestination | null;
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
        <div className="profile-overlay" role="presentation" onMouseDown={() => setOpen(false)}>
          <section
            className="profile-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={profile ? 'Pilot profile' : 'Pilot access'}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button className="profile-close" type="button" onClick={() => setOpen(false)} aria-label="Close profile">
              X
            </button>
            {profile ? (
              <ProfileWorkspace account={account} guestAvatar={guestAvatar} destination={destination} />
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
            <span>Set GOOGLE_CLIENT_ID on the API server, then restart it.</span>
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
        {account.status === 'unavailable' ? <p className="form-error">Account server is unavailable. Guest play still works.</p> : null}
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
}: {
  account: AccountController;
  guestAvatar: string;
  destination?: ProfileDestination | null;
}) {
  const [tab, setTab] = useState<ProfileTab>(destination?.tab ?? 'overview');
  const profile = account.profile;
  useEffect(() => {
    if (destination) setTab(destination.tab);
  }, [destination?.key, destination?.tab]);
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
          {(['overview', 'inventory', 'decks', 'quests'] as ProfileTab[]).map((item) => (
            <button type="button" className={tab === item ? 'active' : ''} onClick={() => setTab(item)} key={item}>
              {item}
              {item === 'inventory' ? <span>{profile.inventory.reduce((sum, entry) => sum + entry.quantity, 0)}</span> : null}
              {item === 'quests' ? <span>{profile.quests.filter((quest) => quest.complete && !quest.claimed).length}</span> : null}
            </button>
          ))}
        </nav>
        <button className="link-action profile-logout" type="button" onClick={() => account.logout()} disabled={Boolean(account.busy)}>
          Sign out
        </button>
      </aside>
      <div className="profile-content">
        {account.error ? <p className="form-error">{account.error}</p> : null}
        {tab === 'overview' ? <OverviewPanel account={account} guestAvatar={guestAvatar} /> : null}
        {tab === 'inventory' ? <InventoryPanel account={account} /> : null}
        {tab === 'decks' ? <DeckPanel account={account} /> : null}
        {tab === 'quests' ? <QuestPanel account={account} focusClass={destination?.classId} /> : null}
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

function InventoryPanel({ account }: { account: AccountController }) {
  const inventory = account.profile!.inventory;
  return (
    <section className="profile-section">
      <header className="section-heading">
        <div><p className="eyebrow">Recovered matter</p><h2>Inventory</h2></div>
        <span className="access-badge">{inventory.reduce((sum, item) => sum + item.quantity, 0)} bonus cards</span>
      </header>
      {inventory.length === 0 ? (
        <div className="profile-empty"><strong>No drops recovered yet.</strong><span>Complete matches and quests to expand custom deck options.</span></div>
      ) : (
        <div className="inventory-grid">
          {inventory.map((item) => {
            const card = cardById[item.cardId];
            if (!card) return null;
            return (
              <article className={`inventory-card ${card.rarity}`} key={item.cardId}>
                <img src={card.art} alt="" />
                <div>
                  <small>{classById[card.classId].name}</small>
                  <strong>{card.name}</strong>
                  <span>
                    <b className={`type-label ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</b>
                    {card.rarity !== 'standard' ? <b className={`rarity-label ${card.rarity}`}>{card.rarity}</b> : null}
                    {card.role}
                  </span>
                </div>
                <b>x{item.quantity}</b>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function DeckPanel({ account }: { account: AccountController }) {
  const profile = account.profile!;
  const [selectedClass, setSelectedClass] = useState<ClassId>('starforged');
  const classDecks = profile.decks[selectedClass];
  const initialCards = classDecks.custom?.cardIds ?? classDecks.default.cardIds;
  const [deckName, setDeckName] = useState(classDecks.custom?.name ?? 'Custom Loadout');
  const [editingCards, setEditingCards] = useState<string[]>(initialCards);
  const [previewCardId, setPreviewCardId] = useState(initialCards[0]);
  const requiredSize = classDecks.default.cardIds.length;

  useEffect(() => {
    const decks = profile.decks[selectedClass];
    setEditingCards(decks.custom?.cardIds ?? decks.default.cardIds);
    setDeckName(decks.custom?.name ?? 'Custom Loadout');
    setPreviewCardId((decks.custom?.cardIds ?? decks.default.cardIds)[0]);
  }, [profile.decks, selectedClass]);

  const inventoryCounts = useMemo(
    () => new Map(profile.inventory.map((item) => [item.cardId, item.quantity])),
    [profile.inventory],
  );
  const defaultCounts = useMemo(() => countCards(classDecks.default.cardIds), [classDecks.default.cardIds]);
  const editingCounts = useMemo(() => countCards(editingCards), [editingCards]);
  const classCards = cards.filter((card) => card.classId === selectedClass);
  const previewCard = cardById[previewCardId] ?? classCards[0];

  function addCard(cardId: string) {
    const available = (defaultCounts.get(cardId) ?? 0) + (inventoryCounts.get(cardId) ?? 0);
    if ((editingCounts.get(cardId) ?? 0) >= available || editingCards.length >= requiredSize) return;
    setEditingCards((current) => [...current, cardId]);
  }

  function removeCard(cardId: string) {
    setEditingCards((current) => {
      const index = current.lastIndexOf(cardId);
      return index < 0 ? current : current.filter((_, candidateIndex) => candidateIndex !== index);
    });
  }

  return (
    <section className="profile-section">
      <header className="section-heading">
        <div><p className="eyebrow">Class loadouts</p><h2>Deck forge</h2></div>
        <span className={`deck-count ${editingCards.length === requiredSize ? 'ready' : ''}`}>{editingCards.length}/{requiredSize}</span>
      </header>
      <div className="class-tabs" aria-label="Deck class">
        {classes.map((classDef) => (
          <button type="button" className={selectedClass === classDef.id ? 'active' : ''} onClick={() => setSelectedClass(classDef.id)} key={classDef.id}>
            <img src={classDef.portrait} alt="" /><span>{classDef.name}</span>
          </button>
        ))}
      </div>
      <div className="deck-toolbar">
        <label>
          Custom deck name
          <input value={deckName} maxLength={32} onChange={(event) => setDeckName(event.target.value)} />
        </label>
        <div className="deck-actions">
          <button className="secondary-action" type="button" onClick={() => account.equipDeck(selectedClass, 'default')} disabled={Boolean(account.busy)}>
            {classDecks.equippedDeckId === classDecks.default.id ? 'Default equipped' : 'Use default'}
          </button>
          <button
            className="primary-action"
            type="button"
            disabled={editingCards.length !== requiredSize || Boolean(account.busy)}
            onClick={() => account.saveDeck(selectedClass, deckName, editingCards)}
          >
            Save and equip
          </button>
        </div>
      </div>
      <p className="deck-note">Standard Issue copies are always available. Match and quest drops add extra copies for deeper specialization.</p>
      <div className="deck-builder-layout">
        <div className="deck-card-grid">
          {classCards.map((card) => {
            const current = editingCounts.get(card.id) ?? 0;
            const available = (defaultCounts.get(card.id) ?? 0) + (inventoryCounts.get(card.id) ?? 0);
            return (
              <article
                className={`deck-card-row ${card.rarity} ${previewCard.id === card.id ? 'inspected' : ''}`}
                key={card.id}
                tabIndex={0}
                aria-label={`Inspect ${card.name}`}
                onMouseEnter={() => setPreviewCardId(card.id)}
                onFocus={() => setPreviewCardId(card.id)}
              >
                <img src={card.art} alt="" />
                <div>
                  <strong>{card.name}</strong>
                  <span>
                    <b className={`type-label ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</b>
                    {card.rarity !== 'standard' ? <b className={`rarity-label ${card.rarity}`}>{card.rarity}</b> : null}
                    {card.cost} charge / {card.role}
                  </span>
                </div>
                <span className="copy-count">{current}/{available}</span>
                <div className="copy-stepper">
                  <button type="button" onClick={() => removeCard(card.id)} disabled={current === 0} aria-label={`Remove ${card.name}`}>-</button>
                  <button type="button" onClick={() => addCard(card.id)} disabled={current >= available || editingCards.length >= requiredSize} aria-label={`Add ${card.name}`}>+</button>
                </div>
              </article>
            );
          })}
        </div>
        <CardInspection card={previewCard} />
      </div>
    </section>
  );
}

function CardInspection({ card }: { card: CardDefinition }) {
  return (
    <aside className={`deck-card-preview ${card.rarity}`} aria-live="polite" aria-label={`Inspecting ${card.name}`}>
      <div className="deck-preview-art">
        <img src={card.art} alt={`${card.name} card art`} />
        <span className="deck-preview-cost" aria-label={`${card.cost} charge`}>{card.cost}</span>
      </div>
      <div className="deck-preview-body">
        <div className="deck-preview-heading">
          <div>
            <small>{classById[card.classId].name}</small>
            <h3>{card.name}</h3>
          </div>
          <div className="deck-preview-labels">
            <b className={`type-label ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</b>
            <b className={`rarity-label ${card.rarity}`}>{card.rarity === 'standard' ? 'Standard Issue' : card.rarity}</b>
          </div>
        </div>
        {card.kind === 'unit' ? (
          <div className="deck-preview-stats" aria-label={`${card.attack} strike and ${card.guard} guard`}>
            <span><b>{card.attack}</b> strike</span>
            <span><b>{card.guard}</b> guard</span>
          </div>
        ) : null}
        <p className="deck-preview-rules">{card.text}</p>
        <div className="deck-preview-meta">
          <span>{card.role}</span>
          <span>{card.tags.join(' / ')}</span>
        </div>
      </div>
    </aside>
  );
}

function countCards(cardIds: string[]) {
  const counts = new Map<string, number>();
  for (const cardId of cardIds) counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
  return counts;
}

function QuestPanel({ account, focusClass }: { account: AccountController; focusClass?: ClassId }) {
  const quests = account.profile!.quests;
  const [claimMessage, setClaimMessage] = useState('');
  const [selectedClass, setSelectedClass] = useState<ClassId>(focusClass ?? 'starforged');

  useEffect(() => {
    if (focusClass) setSelectedClass(focusClass);
  }, [focusClass]);

  async function claim(questId: string) {
    try {
      const reward = await account.claimQuest(questId, selectedClass);
      const cardNames = reward.cards
        .map((card) => `${cardById[card.cardId]?.name ?? card.cardId} x${card.quantity}`)
        .join(' and ');
      setClaimMessage(`Recovered ${cardNames} and ${reward.rankPoints} rank points.`);
    } catch {
      setClaimMessage('');
    }
  }

  return (
    <section className="profile-section">
      <header className="section-heading"><div><p className="eyebrow">Active directives</p><h2>Quests</h2></div></header>
      <div className="class-tabs" aria-label="Quest class">
        {classes.map((classDef) => (
          <button type="button" className={selectedClass === classDef.id ? 'active' : ''} onClick={() => setSelectedClass(classDef.id)} key={classDef.id}>
            <img src={classDef.portrait} alt="" /><span>{classDef.name}</span>
          </button>
        ))}
      </div>
      {claimMessage ? <p className="reward-message">{claimMessage}</p> : null}
      <div className="quest-list">
        {quests.filter((quest) => quest.classId === selectedClass).map((quest) => {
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
                    return (
                      <div className={`quest-reward-card ${reward.rarity}`} key={reward.cardId}>
                        {rewardCard ? <img src={rewardCard.art} alt="" /> : null}
                        <span>{rewardCard?.name ?? reward.cardId} x{reward.quantity}<small>{reward.rarity}</small></span>
                      </div>
                    );
                  })}
                </div>
                <span className="quest-rank-reward">+{quest.rewardRankPoints} rank</span>
                <button className="primary-action" type="button" disabled={!quest.complete || quest.claimed || Boolean(account.busy)} onClick={() => claim(quest.id)}>
                  {quest.claimed ? 'Claimed' : 'Claim'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
