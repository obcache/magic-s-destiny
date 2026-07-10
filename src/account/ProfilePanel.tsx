import { useEffect, useMemo, useRef, useState } from 'react';
import { cardById, cards, classById, classes } from '../game/catalog';
import type { CardDefinition, ClassId } from '../game/types';
import type { PlayerDeck } from './types';
import type { AccountController } from './useAccount';

type ProfileTab = 'overview' | 'inventory' | 'decks' | 'quests';
const newDeckValue = '__new_deck__';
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
        <div className="profile-overlay" role="presentation">
          <section
            className="profile-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={profile ? 'Pilot profile' : 'Pilot access'}
          >
            <button className="profile-back" type="button" onClick={() => setOpen(false)} aria-label="Back to game">
              &larr;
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
  const customDecks = classDecks.customDecks ?? (classDecks.custom ? [classDecks.custom] : []);
  const equippedCustom = customDecks.find((deck) => deck.id === classDecks.equippedDeckId);
  const initialDeck = equippedCustom ?? customDecks[0];
  const initialCards = normalizeDeckCards(initialDeck?.cardIds ?? classDecks.default.cardIds, classDecks.default.cardIds);
  const [selectedDeckId, setSelectedDeckId] = useState(initialDeck?.id ?? newDeckValue);
  const [deckName, setDeckName] = useState(initialDeck?.name ?? 'Custom Loadout');
  const [editingCards, setEditingCards] = useState<string[]>(initialCards);
  const [previewCardId, setPreviewCardId] = useState(initialCards[0]);
  const [selectedAvailableCardId, setSelectedAvailableCardId] = useState<string | null>(null);
  const requiredSize = classDecks.default.cardIds.length;

  useEffect(() => {
    const decks = profile.decks[selectedClass];
    const savedDecks = decks.customDecks ?? (decks.custom ? [decks.custom] : []);
    const activeDeck = savedDecks.find((deck) => deck.id === decks.equippedDeckId) ?? savedDecks[0];
    const activeCards = normalizeDeckCards(activeDeck?.cardIds ?? decks.default.cardIds, decks.default.cardIds);
    setEditingCards(activeCards);
    setSelectedDeckId(activeDeck?.id ?? newDeckValue);
    setDeckName(activeDeck?.name ?? 'Custom Loadout');
    setPreviewCardId(activeCards[0]);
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
  }

  function loadDeck(deck: PlayerDeck | null) {
    const cardIds = normalizeDeckCards(deck?.cardIds ?? classDecks.default.cardIds, classDecks.default.cardIds);
    setSelectedDeckId(deck?.id ?? newDeckValue);
    setDeckName(deck?.name ?? 'Custom Loadout');
    setEditingCards(cardIds);
    setPreviewCardId(cardIds[0]);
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
    setPreviewCardId(cardIds[0]);
    setSelectedAvailableCardId(null);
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
    setSelectedAvailableCardId(null);
  }

  return (
    <section className="profile-section deck-section">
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
            onClick={() => account.saveDeck(selectedClass, deckName, editingCards, selectedDeckId === newDeckValue ? undefined : selectedDeckId)}
          >
            {selectedDeckId === newDeckValue ? 'Save and equip' : 'Rename / save'}
          </button>
        </div>
      </div>
      <div className="deck-builder-layout">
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
                    onMouseEnter={() => setPreviewCardId(card.id)}
                    onFocus={() => setPreviewCardId(card.id)}
                    onClick={() => replaceDeckCard(index)}
                    aria-label={`${selectedAvailableCardId ? 'Replace' : 'Inspect'} deck slot ${index + 1} ${card.name}`}
                  >
                    <img src={card.art} alt="" />
                    <span>{index + 1}</span>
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
                    className={`available-card ${card.kind} ${card.rarity} ${selectedAvailableCardId === card.id ? 'selected' : ''}`}
                    key={card.id}
                    onMouseEnter={() => setPreviewCardId(card.id)}
                    onFocus={() => setPreviewCardId(card.id)}
                    onClick={() => selectAvailableCard(card.id)}
                    disabled={remaining <= 0}
                    aria-label={`Inspect ${card.name}`}
                  >
                    <img src={card.art} alt="" />
                    <span className="available-count">{remaining}/{available}</span>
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
