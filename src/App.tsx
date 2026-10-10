import { useEffect, useMemo, useRef, useState } from 'react';
import { AccountExperience } from './account/ProfilePanel';
import type { ProfileDestination } from './account/ProfilePanel';
import { apiRequest, apiUrl } from './account/api';
import type { LeaderboardResponse, LeaderboardRow } from './account/types';
import { useAccount } from './account/useAccount';
import { arenaArt, cardById, cards, classById, classes, defaultDeckForClass, defaultGuestAvatar, modifierById, rewardCards } from './game/catalog';
import {
  attackCore,
  attackUnit,
  chooseEnemyHandCard,
  coreIsAttackable,
  createGame,
  endPlayerTurn,
  enemyHasReadyAttacker,
  finishEnemyTurn,
  playCard,
  playEnemyCard,
  playCardReplacingUnit,
  runEnemyAttackStep,
  runEnemyTurn,
  selectAttacker,
  summarizeState,
  unitPower,
} from './game/engine';
import {
  loadSoundtrackCatalog,
  scoreGameplayIntensity,
  selectSoundtrackSegment,
  type SoundtrackSegment,
  type SoundtrackTrack,
} from './game/soundtrack';
import { FullCardPreview, FullItemPreview, cardForPreview } from './game/CardPreview';
import type { CardDefinition, CardRarity, ClassId, CombatantState, GameState, HandCard, Side, UnitInstance } from './game/types';

type QueueStatus = 'idle' | 'searching' | 'queued' | 'matched' | 'error';

interface QueuePlayer {
  playerId: string;
  playerName: string;
  classId: ClassId;
}

type MatchStatus = 'active' | 'complete' | 'reserved' | 'forfeit' | 'timeout';

interface MatchmakingResult {
  status: 'queued' | 'matched';
  waitingPlayers?: number;
  match?: {
    matchId: string;
    status?: MatchStatus;
    players: Array<QueuePlayer & { side?: Side; joinedAt?: string }>;
    state?: GameState;
    turnDeadlineMs?: number | null;
    serverTimeMs?: number;
    endedReason?: string | null;
  };
}

type MatchmakingMatch = NonNullable<MatchmakingResult['match']>;

interface MatchStateResponse {
  matchId: string;
  status: MatchStatus;
  players: Array<QueuePlayer & { side: Side; joinedAt?: string }>;
  youAre: Side;
  currentPlayerId: string | null;
  winnerPlayerId?: string | null;
  endedReason?: 'victory' | 'forfeit' | 'timeout' | null;
  turnDeadlineMs?: number | null;
  serverTimeMs?: number;
  state: GameState;
  createdAt: string;
  updatedAt: string;
}

interface PvpSession {
  matchId: string;
  playerId: string;
  side?: Side;
  status?: MatchStatus;
  turnDeadlineMs?: number | null;
  serverTimeOffsetMs?: number;
  endedReason?: string | null;
}

interface SnapshotRef {
  phase: 'setup' | 'playing';
  queueStatus: QueueStatus;
  selectedClass: ClassId;
  game: GameState | null;
}

interface RewardNotice {
  title: string;
  detail: string;
  questClassId?: ClassId;
  inventoryClassId?: ClassId;
  itemId?: string;
  itemType?: 'card' | 'modifier';
  rarity?: Exclude<CardRarity, 'standard'>;
  source?: string;
}

interface EnemyActionStep {
  id: string;
  mode: 'card' | 'attack' | 'end';
  cardId?: string;
  state: 'revealed' | 'dimmed';
  tone: 'buff' | 'debuff' | 'strike' | 'shield' | 'charge' | 'control' | 'summon' | 'neutral';
}

type AppScreen = 'landing' | 'launch' | 'lore' | 'codex' | 'leaderboards';
type AudioPreference = 'enabled' | 'muted';
type OpponentChoice = ClassId | 'random';

const audioPreferenceKey = 'vector-parallax-audio-preference';
const gameplaySoundtrackMutedKey = 'vector-parallax-gameplay-soundtrack-muted';
const gameplaySoundtrackVolumeKey = 'vector-parallax-gameplay-soundtrack-volume';
const gameplayTipsPreferencePrefix = 'vector-parallax-gameplay-tips-hidden';
const secondChancePrefix = 'vector-parallax-recast-fate';
const lastClassPreferenceKey = 'vector-parallax-last-class';
const introSkipCookieName = 'vector_parallax_skip_intro';
const cookieConsentKey = 'vector-parallax-cookie-consent';
const secondChanceDurationMs = 30 * 60 * 1000;
const minimumSoundtrackSegmentMs = 30000;
const minimumSoundtrackSegmentRatio = 0.9;
const defaultUserSettings = { helpMode: false, autoEndTurn: false, opponentPlaySpeed: 1 };

const assetUrl = (path: string) => {
  const relative = `${import.meta.env?.BASE_URL ?? './'}${path}`;
  return typeof document === 'undefined' ? relative : new URL(relative, document.baseURI).href;
};

const brandAssets = {
  logo: assetUrl('assets/branding/vector-parallax-logo.png'),
  music: assetUrl('assets/branding/cherubim-to-vectors.mp3'),
  launch: assetUrl('assets/lore/launch-hero.png'),
};

const loreArt = {
  vast: assetUrl('assets/lore/vast-intersection.png'),
  core: assetUrl('assets/lore/core-burden.png'),
  stewards: assetUrl('assets/lore/stewards-sanctuary.png'),
  vector: assetUrl('assets/lore/vector-choice.png'),
  doctrines: assetUrl('assets/lore/doctrine-parallax.png'),
  starforged: assetUrl('assets/lore/starforged-lattice.png'),
  broodmind: assetUrl('assets/lore/broodmind-communion.png'),
  corsair: assetUrl('assets/lore/ion-corsair-velocity.png'),
  parallax: assetUrl('assets/lore/parallax-conflict.png'),
  engagement: assetUrl('assets/lore/core-engagement.png'),
  patterns: assetUrl('assets/lore/cards-as-patterns.png'),
  music: assetUrl('assets/lore/music-resonance.png'),
  convergence: assetUrl('assets/lore/convergence-bridge.png'),
};

const introSections = [
  {
    id: 'origin',
    title: 'Same Origin. Different Trajectory.',
    kicker: 'Before doctrine, there was contact.',
    copy:
      'Every Core, every battle pattern, and every Vector begins with the same impossible source: a living vastness crossing reality at an angle the mind cannot hold.',
    art: loreArt.vast,
  },
  {
    id: 'vast',
    title: 'The Vast Intersect Reality',
    kicker: 'They do not invade. They intersect.',
    copy:
      'Higher-dimensional life can only be perceived in fragments: luminous geometry, living nebulae, thinking storms, and faces that may be translation attempts.',
    art: loreArt.vast,
  },
  {
    id: 'partial-truth',
    title: 'Every Witness Sees a Fragment',
    kicker: 'The mechanism exceeds the instrument.',
    copy:
      'One culture names the contact divine. Another calls it engine, plague, choir, star, or wound. None are wholly wrong. None are complete.',
    art: loreArt.vast,
  },
  {
    id: 'core',
    title: 'Cores Hold the Wound',
    kicker: 'A Core is not a battery.',
    copy:
      'It is a contained intersection with something too large to hold. It grants power, creates burden, and becomes every Vector\'s greatest vulnerability.',
    art: loreArt.core,
  },
  {
    id: 'stewards',
    title: 'The First Stewards',
    kicker: 'They built a science by surviving.',
    copy:
      'The earliest Corebearers guarded living intersections with songs, containment geometry, ritual maintenance, and battlefield ethics before anyone had names for Vectoring.',
    art: loreArt.stewards,
  },
  {
    id: 'vectors',
    title: 'A Vector Gives Direction',
    kicker: 'Magnitude becomes history through choice.',
    copy:
      'A Vector is not merely bonded to power. A Vector decides what the Core protects, what it breaks, and what meaning the Vast is allowed to carry into matter.',
    art: loreArt.vector,
  },
  {
    id: 'doctrines',
    title: 'One Origin, Three Trajectories',
    kicker: 'Every Doctrine is heroic to itself.',
    copy:
      'Structure becomes shieldcraft. Life becomes swarm and memory. Motion becomes rupture and escape. Each Doctrine preserves a fragment and mistakes it for the whole.',
    art: loreArt.doctrines,
  },
  {
    id: 'starforged',
    title: 'Starforged Arcanists',
    kicker: 'Structure is mercy. A shield is a promise.',
    copy:
      'They shape Vast pressure into radiant lattice, repair, order, and disciplined protection. Their danger is that protection can become control.',
    art: loreArt.starforged,
  },
  {
    id: 'broodmind',
    title: 'Nebula Broodminds',
    kicker: 'No life survives alone.',
    copy:
      'They hear communion in the Core: swarm, membrane, adaptation, and living memory. Their danger is that belonging can forget consent.',
    art: loreArt.broodmind,
  },
  {
    id: 'corsair',
    title: 'Ion Corsairs',
    kicker: 'Nothing owned the route until someone fenced it.',
    copy:
      'They translate the Vast as velocity, breach pressure, overclocking, and escape. Their danger is that freedom can become collapse.',
    art: loreArt.corsair,
  },
  {
    id: 'parallax',
    title: 'Parallax Becomes Conflict',
    kicker: 'The same object changes with position.',
    copy:
      'Two Vectors may share burden, source, and fear, yet each sees the other as the breach because every fragment has mistaken itself for the whole.',
    art: loreArt.parallax,
  },
  {
    id: 'engagement',
    title: 'Guard the Core. Break the Angle.',
    kicker: 'Combat is a failed translation event.',
    copy:
      'Units intercept because they are tethered to the Core. Exposure is vulnerability made visible. Victory proves only that one trajectory survived the field.',
    art: loreArt.engagement,
  },
  {
    id: 'patterns',
    title: 'Cards Are Executable Doctrine',
    kicker: 'The hand is the current interpretive surface.',
    copy:
      'Every unit, shield, burst, repair, and redraw is a pattern the Core can safely perform for a moment before pressure changes the field.',
    art: loreArt.patterns,
  },
  {
    id: 'music',
    title: 'The Music Remembers',
    kicker: 'Lyrics encode what schematics cannot.',
    copy:
      'Song is an old Stewarding technology: a way to preserve pressure, warning, memory, and hidden grammar before the academy can prove the pattern.',
    art: loreArt.music,
  },
  {
    id: 'convergence',
    title: 'Convergence Waits Beneath the War',
    kicker: 'Unity may mean translation, synthesis, or annihilation.',
    copy:
      'The conflict does not prove unity impossible. It proves convergence cannot be reached without translation, and translation is the danger every Vector fears.',
    art: loreArt.convergence,
  },
];

const loreChapters = [
  {
    id: 'premise',
    title: 'Prime Premise',
    body: [
      'The beings called the Vast do not invade reality. They intersect it.',
      'To three-dimensional life, a higher-dimensional organism can only be experienced in partial cross-section: a flare of impossible geometry, a living nebula, a storm that thinks in motion, a face that may be a hallucination or a translation attempt.',
      'Civilizations built Cores from these intersections: compact containment engines that hold a stable fragment of the Vast inside mortal reach. Those who survive bonding with a Core become Vectors.',
    ],
    quote: 'The Vast are converging. The Vectors are not.',
  },
  {
    id: 'taxonomy',
    title: 'Taxonomy of the Setting',
    body: [
      'The Vast exist beyond ordinary dimensional comprehension. Intersections occur where slices of the Vast pass through local reality. Cores stabilize those slices into usable containment engines.',
      'Stewards originated the burden-practices required to survive Core pressure. Vectors carry those Cores into conflict, translating the Vast into directed force. Doctrines are the cultural, technical, and psychological methods by which Vectors survive their burden.',
    ],
  },
  {
    id: 'vast',
    title: 'The Vast',
    body: [
      'The Vast are not supernatural. They are natural things whose mechanism exceeds the range of ordinary instruments and ordinary senses.',
      'Because the Vast are encountered partially, each contact event produces parallax. A Starforged observer may witness luminous order. A Broodmind observer may perceive communion and growth. A Corsair may feel rupture, speed, and release.',
    ],
    quote: 'Nothing about the Vast is impossible. We are simply too small to see the mechanism whole.',
  },
  {
    id: 'cores',
    title: 'Cores and Containment',
    body: [
      'A Core is an astral reactor built around a contained intersection of the Vast. It powers shields, units, strikes, abilities, redraws, and battlefield projection.',
      'The Core is also the Vector\'s greatest vulnerability. If the Core breaks, power collapses. Charge is usable output. Cards are executable Doctrine patterns. Guard occurs because deployed units are tethered to the Core\'s defensive geometry.',
    ],
  },
  {
    id: 'stewards',
    title: 'The First Stewards',
    body: [
      'The first Corebearers were Stewards: keepers of impossible engines, guardians of living intersections, mortals tasked with protecting powers no mind could see whole.',
      'They developed breathing practices, containment geometries, mnemonic songs, ritualized maintenance patterns, and battlefield ethics. Later scholars named their battle function Vectoring.',
    ],
  },
  {
    id: 'vectors',
    title: 'Vectors',
    body: [
      'A Vector is a modern Corebearer trained to give direction to the Vast. A Vector decides where that power goes, what it protects, what it breaks, and what meaning it is allowed to carry into the world.',
      'Every Vector is shaped by origin, Doctrine, trauma, culture, loyalty, training, and fear. The Core amplifies capacity, but it also amplifies angle.',
    ],
  },
  {
    id: 'parallax',
    title: 'Parallax and Human Conflict',
    body: [
      'Parallax is the difference created by position. In Vector theory, parallax is cultural, historical, emotional, and doctrinal.',
      'Two Vectors may share humanity and draw from the same impossible source, yet survival strategy and personal wound can send them along different trajectories. The game\'s conflict requires only that each side possess a partial truth under pressure.',
    ],
    quote: 'The Vectors did not go to war because they carried different truths. They went to war because each fragment mistook itself for the whole.',
  },
  {
    id: 'doctrines',
    title: 'The Three Doctrines',
    body: [
      'Starforged Arcanists treat Vast pressure as luminous structure: lattice, shield, repair, and disciplined radiance.',
      'Nebula Broodminds treat Vast pressure as communion: swarm, membrane, adaptation, and living memory.',
      'Ion Corsairs treat Vast pressure as velocity: rupture, overclocking, breachwork, and escape.',
    ],
  },
  {
    id: 'engagements',
    title: 'Core Engagements',
    body: [
      'A match is a Core Engagement: a localized reality argument about which Doctrine can stabilize, grow, rupture, or survive the field long enough to break the opposing Core.',
      'Guard, exposure, breach, redraw, and replacement are mechanics with lore weight. Every play declares what the Vector believes can keep a Core alive.',
    ],
  },
  {
    id: 'music',
    title: 'Music, Resonance, and the Title Screen',
    body: [
      'Music is one of the oldest Stewarding technologies because it preserves pattern without demanding literal explanation.',
      'Full vocal tracks belong on title screens and major lore thresholds. Instrumentals can carry gameplay as Core resonance states: stable, pressed, breached, and near-collapse.',
    ],
  },
  {
    id: 'modifier-disciplines',
    title: 'Studies, Modifications, and Artifacts',
    body: [
      'Passive disciplines are deeper than deck cards. They change the Vector\'s stance before the first pattern is chosen, which is why only three can remain coherent around a Core at once.',
      'Arcanists equip Areas of Study, Broodminds cultivate Genetic Modifications, and Corsairs carry Artifacts. Each is a lore-specific way to make a class burden useful without erasing the danger that created it.',
    ],
  },
  {
    id: 'glossary',
    title: 'Glossary',
    body: [
      'Breach: a crossing of a defended angle. Charge: the Core\'s available output in a turn. Convergence: the meeting of separated trajectories.',
      'Doctrine: a class tradition and worldview. Exposure: the state in which a Core can be struck without interception. Pattern: a card or executable Core instruction. Visage: a perceived face of the Vast.',
    ],
  },
];

function getOrCreatePlayerId() {
  const key = 'vector-parallax-player-id';
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const created = `pilot-${crypto.randomUUID()}`;
  localStorage.setItem(key, created);
  return created;
}

function storedClassPreference(): ClassId {
  const stored = localStorage.getItem(lastClassPreferenceKey);
  return classes.some((classDef) => classDef.id === stored) ? (stored as ClassId) : 'starforged';
}

function readSecondChancePenalty(key: string) {
  const stored = localStorage.getItem(key);
  if (!stored) return 0;
  try {
    const parsed = JSON.parse(stored) as { penalty?: number; expiresAt?: number };
    if (!parsed.expiresAt || parsed.expiresAt <= Date.now()) {
      localStorage.removeItem(key);
      return 0;
    }
    return Math.max(0, Math.min(6, Number(parsed.penalty) || 0));
  } catch {
    localStorage.removeItem(key);
    return 0;
  }
}

function writeSecondChancePenalty(key: string, penalty: number) {
  localStorage.setItem(
    key,
    JSON.stringify({
      penalty: Math.max(0, Math.min(6, penalty)),
      expiresAt: Date.now() + secondChanceDurationMs,
    }),
  );
}

function randomEnemyClass(_playerClass: ClassId): ClassId {
  const options = classes.map((classDef) => classDef.id);
  return options[Math.floor(Math.random() * options.length)];
}

function shuffled<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5);
}

function scaledAiDeckForClass(classId: ClassId, rating = 1000) {
  const deck = defaultDeckForClass(classId);
  const bonusCards = [
    ...(rating >= 1100 ? shuffled(rewardCards.filter((card) => card.classId === classId && card.rarity === 'rare')).slice(0, 3) : []),
    ...(rating >= 1350 ? shuffled(rewardCards.filter((card) => card.classId === classId && card.rarity === 'legendary')).slice(0, 3) : []),
    ...(rating >= 1700 ? shuffled(rewardCards.filter((card) => card.classId === classId && card.rarity === 'exotic')).slice(0, 2) : []),
    ...(rating >= 2100 ? shuffled(rewardCards.filter((card) => card.classId === classId && card.rarity !== 'rare')).slice(0, 2) : []),
  ];
  if (bonusCards.length === 0) return deck;
  return [...deck.slice(0, Math.max(0, deck.length - bonusCards.length)), ...bonusCards.map((card) => card.id)];
}

function viewStateForSide(state: GameState, side: Side): GameState {
  if (side === 'player') return state;
  return {
    ...state,
    turn: state.turn === 'player' ? 'enemy' : 'player',
    winner: state.winner ? (state.winner === 'player' ? 'enemy' : 'player') : null,
    player: { ...state.enemy, side: 'player' },
    enemy: { ...state.player, side: 'enemy' },
  };
}

function enemyStepTone(cardId?: string): EnemyActionStep['tone'] {
  if (!cardId) return 'neutral';
  const card = cardById[cardId];
  if (!card) return 'neutral';
  const effectTypes = new Set(card.effects.map((effect) => effect.type));
  if (effectTypes.has('summonShard')) return 'summon';
  if (effectTypes.has('debuffEnemies') || effectTypes.has('vulnerable')) return 'debuff';
  if (effectTypes.has('stunStrongest')) return 'control';
  if (effectTypes.has('damage')) return 'strike';
  if (effectTypes.has('buffAllies') || effectTypes.has('buffNewest')) return 'buff';
  if (effectTypes.has('shield') || effectTypes.has('heal')) return 'shield';
  if (effectTypes.has('gainCharge') || effectTypes.has('redrawHand')) return 'charge';
  return 'neutral';
}

function readIntroSkipPreference() {
  if (typeof document === 'undefined') return false;
  return document.cookie
    .split(';')
    .map((entry) => entry.trim())
    .some((entry) => entry === `${introSkipCookieName}=1`);
}

function writeIntroSkipPreference(skip: boolean) {
  if (typeof document === 'undefined') return;
  const maxAge = skip ? 60 * 60 * 24 * 365 : 0;
  document.cookie = `${introSkipCookieName}=${skip ? '1' : ''}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

export default function App() {
  const playerId = useMemo(getOrCreatePlayerId, []);
  const guestPilotName = useMemo(() => `Guest ${playerId.slice(-4).toUpperCase()}`, [playerId]);
  const account = useAccount();
  const [screen, setScreenState] = useState<AppScreen>(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('screen');
    if (requested === 'launch' || requested === 'lore' || requested === 'codex' || requested === 'leaderboards') return requested;
    return readIntroSkipPreference() ? 'launch' : 'landing';
  });
  const [selectedClass, setSelectedClass] = useState<ClassId>(storedClassPreference);
  const [enemyClass, setEnemyClass] = useState<ClassId>('broodmind');
  const [opponentChoice, setOpponentChoice] = useState<OpponentChoice>('broodmind');
  const [queueStatus, setQueueStatus] = useState<QueueStatus>('idle');
  const [queueMessage, setQueueMessage] = useState('PvP matchmaking is ready.');
  const [game, setGame] = useState<GameState | null>(null);
  const [pvpSession, setPvpSession] = useState<PvpSession | null>(null);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [rewardNotice, setRewardNotice] = useState<RewardNotice | null>(null);
  const [enemyActionSteps, setEnemyActionSteps] = useState<EnemyActionStep[]>([]);
  const [profileDestination, setProfileDestination] = useState<ProfileDestination | null>(null);
  const [secondChancePenalty, setSecondChancePenalty] = useState(0);
  const [cookieConsent, setCookieConsent] = useState(() => {
    try {
      return ['accepted', 'declined'].includes(window.localStorage.getItem(cookieConsentKey) ?? '');
    } catch {
      return false;
    }
  });
  const reportedMatches = useRef(new Set<string>());
  const enemyActionIdRef = useRef(0);
  const lastSyncedClassRef = useRef<ClassId | null>(null);
  const restoredClassForUserRef = useRef<string | null>(null);
  const latest = useRef<SnapshotRef>({
    phase: 'setup',
    queueStatus,
    selectedClass,
    game,
  });
  const secondChanceKey = `${secondChancePrefix}:${account.profile?.user.id ?? playerId}`;
  const userSettings = { ...defaultUserSettings, ...(account.profile?.settings ?? {}) };
  const opponentPlayDelay = Math.max(0.5, Math.min(2, userSettings.opponentPlaySpeed || 1));

  function setScreen(nextScreen: AppScreen) {
    setScreenState(nextScreen);
    const url = new URL(window.location.href);
    if (nextScreen === 'landing') {
      url.searchParams.delete('screen');
    } else {
      url.searchParams.set('screen', nextScreen);
    }
    window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const requested = params.get('screen');
      setScreenState(requested === 'launch' || requested === 'lore' || requested === 'codex' || requested === 'leaderboards' ? requested : 'landing');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    setSecondChancePenalty(readSecondChancePenalty(secondChanceKey));
  }, [secondChanceKey]);

  useEffect(() => {
    const userId = account.profile?.user.id;
    if (!userId) {
      restoredClassForUserRef.current = null;
      lastSyncedClassRef.current = null;
      return;
    }
    if (restoredClassForUserRef.current === userId) return;
    restoredClassForUserRef.current = userId;
    const lastClassId = account.profile?.user.lastClassId;
    if (!lastClassId || lastClassId === selectedClass) return;
    setSelectedClass(lastClassId);
  }, [account.profile?.user.id, account.profile?.user.lastClassId, selectedClass]);

  useEffect(() => {
    localStorage.setItem(lastClassPreferenceKey, selectedClass);
    if (!account.profile || lastSyncedClassRef.current === selectedClass || account.profile.user.lastClassId === selectedClass) return;
    lastSyncedClassRef.current = selectedClass;
    void account.updateLastClass(selectedClass);
  }, [account.profile?.user.id, account.profile?.user.lastClassId, selectedClass]);

  useEffect(() => {
    latest.current = {
      phase: game ? 'playing' : 'setup',
      queueStatus,
      selectedClass,
      game,
    };
  }, [game, queueStatus, selectedClass]);

  useEffect(() => {
    if (!pvpSession?.turnDeadlineMs || game?.winner) return;
    const timer = window.setInterval(() => setClockNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [game?.winner, pvpSession?.turnDeadlineMs]);

  useEffect(() => {
    window.render_game_to_text = () => {
      const snapshot = latest.current;
      return JSON.stringify({
        phase: snapshot.phase,
        queueStatus: snapshot.queueStatus,
        selectedClass: snapshot.selectedClass,
        game: snapshot.game ? summarizeState(snapshot.game) : null,
      });
    };

    window.advanceTime = () => {
      const snapshot = latest.current;
      if (snapshot.game?.turn === 'enemy' && !snapshot.game.winner) {
        setGame((current) => (current?.turn === 'enemy' ? runEnemyTurn(current) : current));
      }
      return window.render_game_to_text?.();
    };

    return () => {
      delete window.render_game_to_text;
      delete window.advanceTime;
    };
  }, []);

  useEffect(() => {
    if (!game || game.turn !== 'enemy' || game.winner) {
      setEnemyActionSteps([]);
      return;
    }
    if (pvpSession) return;
    const nextCard = chooseEnemyHandCard(game);
    if (nextCard) {
      const stepId = `enemy-step-${enemyActionIdRef.current++}`;
      setEnemyActionSteps((current) => [
        ...current.slice(-7).map((step) => ({ ...step, state: 'dimmed' as const })),
        { id: stepId, mode: 'card', cardId: nextCard.cardId, state: 'revealed', tone: enemyStepTone(nextCard.cardId) },
      ]);
      const timer = window.setTimeout(() => {
        setGame((current) => {
          if (!current || current.turn !== 'enemy') return current;
          const currentCard = chooseEnemyHandCard(current);
          return currentCard ? playEnemyCard(current, currentCard.instanceId) : current;
        });
        setEnemyActionSteps((current) => current.map((step) => ({ ...step, state: 'dimmed' })));
      }, Math.round(1150 / opponentPlayDelay));
      return () => window.clearTimeout(timer);
    }
    if (enemyHasReadyAttacker(game)) {
      const stepId = `enemy-step-${enemyActionIdRef.current++}`;
      setEnemyActionSteps((current) => [
        ...current.slice(-7).map((step) => ({ ...step, state: 'dimmed' as const })),
        { id: stepId, mode: 'attack', state: 'revealed', tone: 'strike' },
      ]);
      const timer = window.setTimeout(() => {
        setGame((current) => (current?.turn === 'enemy' ? runEnemyAttackStep(current) : current));
        setEnemyActionSteps((current) => current.map((step) => ({ ...step, state: 'dimmed' })));
      }, Math.round(900 / opponentPlayDelay));
      return () => window.clearTimeout(timer);
    }
    const stepId = `enemy-step-${enemyActionIdRef.current++}`;
    setEnemyActionSteps((current) => [
      ...current.slice(-7).map((step) => ({ ...step, state: 'dimmed' as const })),
      { id: stepId, mode: 'end', state: 'revealed', tone: 'neutral' },
    ]);
    const timer = window.setTimeout(() => {
      setGame((current) => (current?.turn === 'enemy' ? finishEnemyTurn(current) : current));
      setEnemyActionSteps([]);
    }, Math.round(900 / opponentPlayDelay));
    return () => window.clearTimeout(timer);
  }, [game, pvpSession, opponentPlayDelay]);

  useEffect(() => {
    if (!userSettings.autoEndTurn || !game || game.turn !== 'player' || game.winner) return;
    const hasPlayableCard = game.player.hand.some((handCard) => {
      const card = cardById[handCard.cardId];
      return card && card.cost <= game.player.charge;
    });
    const hasReadyAttacker = game.player.board.some((unit) => unit.canAttack && unit.stunTurns <= 0 && unitPower(unit) > 0);
    if (hasPlayableCard || hasReadyAttacker) return;
    const timer = window.setTimeout(() => {
      if (pvpSession) void submitPvpAction({ type: 'endTurn' });
      else setGame((current) => (current?.turn === 'player' ? endPlayerTurn(current) : current));
    }, 850);
    return () => window.clearTimeout(timer);
  }, [game, pvpSession, userSettings.autoEndTurn]);

  function matchStatusMessage(status: MatchStatus, endedReason?: string | null) {
    if (status === 'forfeit') return 'PvP match ended: rival pilot withdrew.';
    if (status === 'timeout') return 'PvP match ended: action clock expired.';
    if (status === 'complete') return endedReason === 'forfeit' ? 'PvP match ended by forfeit.' : 'PvP match complete.';
    return null;
  }

  function applyMatchSnapshot(match: MatchStateResponse) {
    setPvpSession((current) =>
      current && current.matchId === match.matchId
        ? {
            ...current,
            side: match.youAre,
            status: match.status,
            turnDeadlineMs: match.turnDeadlineMs ?? null,
            serverTimeOffsetMs: typeof match.serverTimeMs === 'number' ? match.serverTimeMs - Date.now() : current.serverTimeOffsetMs,
            endedReason: match.endedReason ?? null,
          }
        : current,
    );
    setQueueStatus(match.status === 'active' ? 'matched' : 'idle');
    setQueueMessage(matchStatusMessage(match.status, match.endedReason) ?? `Live PvP match ${match.matchId} synchronized.`);
    setGame(viewStateForSide(match.state, match.youAre));
  }

  useEffect(() => {
    if (!pvpSession) return;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const match = await apiRequest<MatchStateResponse>(`/matches/${pvpSession.matchId}/players/${pvpSession.playerId}`);
        if (!active) return;
        applyMatchSnapshot(match);
      } catch (error) {
        if (!active) return;
        setQueueStatus('error');
        setQueueMessage(error instanceof Error ? error.message : 'Could not synchronize PvP match.');
      } finally {
        if (active) timer = window.setTimeout(poll, 1800);
      }
    };
    void poll();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [pvpSession?.matchId, pvpSession?.playerId]);

  useEffect(() => {
    if (queueStatus !== 'queued' || pvpSession) return;
    const timer = window.setTimeout(() => {
      void joinQueue(selectedClass);
    }, game ? 60000 : 12000);
    return () => window.clearTimeout(timer);
  }, [game, pvpSession, queueStatus, selectedClass]);

  useEffect(() => {
    if (!pvpSession || pvpSession.status === 'complete' || pvpSession.status === 'forfeit' || pvpSession.status === 'timeout') return;
    const leavePath = `/matches/${pvpSession.matchId}/players/${pvpSession.playerId}/leave`;
    const handlePageLeave = () => {
      const payload = new Blob(['{}'], { type: 'application/json' });
      if (navigator.sendBeacon) {
        navigator.sendBeacon(apiUrl(leavePath), payload);
        return;
      }
      void fetch(apiUrl(leavePath), { method: 'POST', body: payload, credentials: 'same-origin', keepalive: true });
    };
    window.addEventListener('pagehide', handlePageLeave);
    return () => window.removeEventListener('pagehide', handlePageLeave);
  }, [pvpSession?.matchId, pvpSession?.playerId, pvpSession?.status]);

  useEffect(() => {
    if (pvpSession || !game?.winner || account.status === 'loading' || reportedMatches.current.has(game.id)) return;
    reportedMatches.current.add(game.id);
    if (!account.profile) {
      setRewardNotice({
        title: 'Guest match complete',
        detail: 'Register or sign in before a match to retain card drops, quest progress, and rank.',
      });
      return;
    }

    account
      .recordMatch({
        matchId: game.id,
        classId: game.player.classId,
        won: game.winner === 'player',
        rounds: game.round,
        mode: 'pve',
        finalCoreHp: game.player.hp,
        finalShield: game.player.shield,
      })
      .then((reward) => {
        const questDetail = reward.completedQuestIds.length > 0 ? ` ${reward.completedQuestIds.length} quest ready to claim.` : '';
        if (!reward.drop) {
          setRewardNotice({
            title: reward.dropAwarded ? 'Drop unavailable' : 'No drop recovered',
            detail: `+${reward.rankPoints} rank points. No recoverable item surfaced from this engagement.${questDetail}`,
            questClassId: reward.completedQuestIds.length > 0 ? game.player.classId : undefined,
            source: 'PvE match',
          });
          return;
        }

        const item = cardById[reward.drop.cardId] ?? modifierById[reward.drop.cardId];
        const itemName = item?.name ?? reward.drop.cardId;
        setRewardNotice({
          title: `${reward.drop.rarity} ${reward.drop.itemType === 'modifier' ? 'passive' : 'drop'}: ${itemName} x${reward.drop.quantity}`,
          detail: `+${reward.rankPoints} rank points. Open inventory to review it.${questDetail}`,
          questClassId: reward.completedQuestIds.length > 0 ? game.player.classId : undefined,
          inventoryClassId: game.player.classId,
          itemId: reward.drop.cardId,
          itemType: reward.drop.itemType ?? 'card',
          rarity: reward.drop.rarity,
          source: 'PvE match',
        });
      })
      .catch((error) => {
        setRewardNotice({
          title: 'Reward uplink failed',
          detail: error instanceof Error ? error.message : 'The match result could not be stored.',
        });
      });
  }, [account.profile?.user.id, account.recordMatch, account.status, game?.id, game?.round, game?.winner, game?.player.classId, pvpSession]);

  function equippedDeckForClass(classId: ClassId) {
    const decks = account.profile?.decks[classId];
    if (!decks || decks.equippedDeckId === decks.default.id) return decks?.default.cardIds;
    return decks.customDecks?.find((deck) => deck.id === decks.equippedDeckId)?.cardIds ?? decks.custom?.cardIds ?? decks.default.cardIds;
  }

  function equippedModifiersForClass(classId: ClassId) {
    const decks = account.profile?.decks[classId];
    if (!decks || decks.equippedDeckId === decks.default.id) return [];
    return decks.customDecks?.find((deck) => deck.id === decks.equippedDeckId)?.modifierIds ?? decks.custom?.modifierIds ?? [];
  }

  function currentOpeningHandSize() {
    const penalty = readSecondChancePenalty(secondChanceKey);
    setSecondChancePenalty(penalty);
    return Math.max(1, 7 - penalty);
  }

  function startPractice(playerClass = selectedClass, opponentClass = enemyClass, opponentName = 'Parallax Echo', openingHandSize = currentOpeningHandSize()) {
    setPvpSession(null);
    setSelectedClass(playerClass);
    const pveRating = account.profile?.skill?.pve?.rating ?? 1000;
    if (queueStatus !== 'queued') {
      setQueueStatus('idle');
      setQueueMessage(`PvE battle launched. PvE skill ${pveRating} shapes rival deck pressure.`);
    } else {
      setQueueMessage(`Queued for PvP as ${classById[playerClass].name}. PvE battle launched while matchmaking continues.`);
    }
    setRewardNotice(null);
    setScreenState('launch');
    setGame(
      createGame(
        playerClass,
        opponentClass,
        activePilotName || 'Vector Pilot',
        opponentName,
        equippedDeckForClass(playerClass),
        scaledAiDeckForClass(opponentClass, pveRating),
        openingHandSize,
        equippedModifiersForClass(playerClass),
      ),
    );
  }

  function recastFate() {
    if (pvpSession) return;
    const nextPenalty = Math.min(6, readSecondChancePenalty(secondChanceKey) + 1);
    writeSecondChancePenalty(secondChanceKey, nextPenalty);
    setSecondChancePenalty(nextPenalty);
    setRewardNotice(null);
    setEnemyActionSteps([]);
    startPractice(selectedClass, enemyClass, 'Parallax Echo', Math.max(1, 7 - nextPenalty));
  }

  function startPracticeAsClass(classId: ClassId) {
    const opponentClass = randomEnemyClass(classId);
    setEnemyClass(opponentClass);
    setOpponentChoice(opponentClass);
    startPractice(classId, opponentClass, 'Adaptive Parallax Echo');
  }

  function startConfiguredPractice() {
    const opponentClass = opponentChoice === 'random' ? randomEnemyClass(selectedClass) : opponentChoice;
    setEnemyClass(opponentClass);
    startPractice(selectedClass, opponentClass, opponentChoice === 'random' ? 'Randomized Parallax Echo' : 'Parallax Echo');
  }

  function chooseOpponent(nextChoice: OpponentChoice) {
    setOpponentChoice(nextChoice);
    if (nextChoice !== 'random') setEnemyClass(nextChoice);
  }

  async function joinQueue(classOverride = selectedClass) {
    setQueueStatus('searching');
    setQueueMessage('Checking the MySQL queue for a waiting pilot...');
    try {
      const result = await apiRequest<MatchmakingResult>('/matchmaking/join', {
        method: 'POST',
        body: JSON.stringify({ playerId: account.profile?.user.id ?? playerId, playerName: activePilotName, classId: classOverride }),
      });
      if (result.status === 'matched' && result.match) {
        handleReservedMatch(result.match);
        return;
      }
      setQueueStatus('queued');
      setQueueMessage(`Queued for matchmaking. Waiting pilots: ${result.waitingPlayers ?? 1}.`);
    } catch (error) {
      setQueueStatus('error');
      setQueueMessage(error instanceof Error ? error.message : 'Could not reach matchmaking API.');
    }
  }

  async function cancelQueue() {
    setPvpSession(null);
    setGame(null);
    setQueueStatus('idle');
    setQueueMessage('Removed local player from the queue if present.');
    await apiRequest(`/matchmaking/${account.profile?.user.id ?? playerId}`, { method: 'DELETE' }).catch(() => undefined);
  }

  async function leavePvpSession(session = pvpSession) {
    if (!session || session.status === 'complete' || session.status === 'forfeit' || session.status === 'timeout') return;
    await apiRequest(`/matches/${session.matchId}/players/${session.playerId}/leave`, { method: 'POST', body: JSON.stringify({}) }).catch(() => undefined);
  }

  function handleReservedMatch(match: MatchmakingMatch) {
    const activePlayerId = account.profile?.user.id ?? playerId;
    const opponent = match.players.find((player) => player.playerId !== activePlayerId);
    if (opponent?.classId) setEnemyClass(opponent.classId);
    setQueueStatus('matched');
    setRewardNotice(null);
    setPvpSession({
      matchId: match.matchId,
      playerId: activePlayerId,
      status: match.status ?? 'active',
      turnDeadlineMs: match.turnDeadlineMs ?? null,
      serverTimeOffsetMs: typeof match.serverTimeMs === 'number' ? match.serverTimeMs - Date.now() : 0,
      endedReason: match.endedReason ?? null,
    });
    setGame(match.state ? viewStateForSide(match.state as GameState, match.players.find((player) => player.playerId === activePlayerId)?.side ?? 'player') : null);
    setQueueMessage(`Matched with ${opponent?.playerName ?? 'waiting pilot'} (${match.matchId}). Synchronizing live PvP state...`);
  }

  async function submitPvpAction(action: Record<string, unknown>) {
    if (!pvpSession) return;
    try {
      const match = await apiRequest<MatchStateResponse>(`/matches/${pvpSession.matchId}/players/${pvpSession.playerId}/actions`, {
        method: 'POST',
        body: JSON.stringify(action),
      });
      applyMatchSnapshot(match);
    } catch (error) {
      setQueueStatus('error');
      setQueueMessage(error instanceof Error ? error.message : 'Could not submit PvP action.');
    }
  }

  const activeClass = classById[selectedClass];
  const activeOpponentClass = classById[enemyClass];
  const configuredOpponentClass = opponentChoice === 'random' ? null : classById[opponentChoice];
  const opponentOptions = classes;
  const activePilotName = account.profile?.user.displayName ?? guestPilotName;
  const isSignedIn = Boolean(account.profile);
  const pvpClockRemainingMs =
    pvpSession?.turnDeadlineMs && pvpSession.status === 'active'
      ? Math.max(0, pvpSession.turnDeadlineMs - (clockNowMs + (pvpSession.serverTimeOffsetMs ?? 0)))
      : null;

  if (screen === 'landing' && !game) {
    return <LandingExperience onLaunch={() => setScreen('launch')} />;
  }

  if (screen === 'lore' && !game) {
    return <LoreBookScreen onBack={() => setScreen('launch')} queueStatus={queueStatus} queueMessage={queueMessage} />;
  }

  if (screen === 'codex' && !game) {
    return <CardCodexScreen onBack={() => setScreen('launch')} queueStatus={queueStatus} queueMessage={queueMessage} />;
  }

  if (screen === 'leaderboards' && !game) {
    return <PublicLeaderboardsScreen onBack={() => setScreen('launch')} queueStatus={queueStatus} queueMessage={queueMessage} />;
  }

  return (
    <main className="app-shell" style={{ '--arena-art': `url(${arenaArt})` } as React.CSSProperties}>
      <AccountExperience account={account} guestAvatar={defaultGuestAvatar} destination={profileDestination} onPracticeClass={startPracticeAsClass} onQueueClass={(classId) => void joinQueue(classId)} />
      {!game ? (
        <section
          className={`setup-screen launch-screen ${isSignedIn ? 'pilot-home' : 'guest-home'}`}
          aria-label="Vector Parallax launch"
          style={{ '--launch-art': `url(${brandAssets.launch})` } as React.CSSProperties}
        >
          <QueueStatusBadge status={queueStatus} message={queueMessage} />
          <nav className="launch-nav" aria-label="Launch navigation">
            <button type="button" className="link-action" onClick={() => setScreen('landing')}>
              Intro
            </button>
            <button type="button" className="link-action" onClick={() => setScreen('lore')}>
              Lore
            </button>
            <button type="button" className="link-action" onClick={() => setScreen('codex')}>
              Card Codex
            </button>
            <button type="button" className="link-action" onClick={() => setScreen('leaderboards')}>
              Leaderboards
            </button>
            <p className="launch-nav-tagline">
              Same origin. Different trajectory. Pick a Doctrine, keep seven-card options flowing, and break the rival Core through its unit guard.
            </p>
          </nav>
          <header className="title-band">
            <div>
              <p className="eyebrow">A tactical Core battler</p>
              <h1>Vector Parallax</h1>
              <strong className="brand-subtitle">Convergence of the Vast</strong>
            </div>
          </header>

          <section className="setup-grid">
            <div className="class-grid" aria-label="Choose a class">
              {classes.map((classDef) => (
                <article
                  className={`class-tile ${selectedClass === classDef.id ? 'selected' : ''}`}
                  key={classDef.id}
                  style={{ '--accent': classDef.accent } as React.CSSProperties}
                >
                  <button className="class-select-button" type="button" onClick={() => setSelectedClass(classDef.id)}>
                    <img src={classDef.portrait} alt="" />
                    <span className="class-copy">
                      <strong>{classDef.name}</strong>
                      <small>{classDef.subtitle}</small>
                    </span>
                  </button>
                  <button
                    className="class-deck-link"
                    type="button"
                    onClick={() => setProfileDestination({ key: Date.now(), tab: 'decks', classId: classDef.id })}
                    aria-label={`Open ${classDef.name} decks`}
                    title={`${classDef.name} decks`}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">style</span>
                  </button>
                </article>
              ))}
              <div className="class-grid-heading">
                <p className="eyebrow">Select Your Class</p>
                <strong>Choose the Vector you will pilot in this match.</strong>
              </div>
            </div>

            <section className="launch-command-panel">
              <section className="match-preview-card" style={{ '--accent': activeClass.accent, '--enemy-accent': configuredOpponentClass?.accent ?? activeOpponentClass.accent } as React.CSSProperties}>
                <div className="match-preview-heading">
                  <div>
                    <p className="eyebrow">PvE Battle</p>
                    <h2>Match Preview</h2>
                  </div>
                  <button className="primary-action launch-cta" type="button" onClick={startConfiguredPractice}>
                    Begin Battle
                  </button>
                </div>

                <div className="versus-preview" aria-label="Configured player versus opponent">
                  <article className="versus-card player-vector">
                    <img src={activeClass.portrait} alt="" />
                    <div>
                      <p className="eyebrow">Your Vector</p>
                      <h3>{activeClass.name}</h3>
                      <p>{activeClass.strategy}</p>
                      <div className="pill-row compact">
                        {activeClass.strengths.map((strength) => (
                          <span className="pill" key={strength}>
                            {strength}
                          </span>
                        ))}
                      </div>
                    </div>
                  </article>
                  <strong className="versus-mark">VS</strong>
                  <article className={`versus-card enemy-vector ${opponentChoice === 'random' ? 'randomized' : ''}`}>
                    {configuredOpponentClass ? (
                      <img src={configuredOpponentClass.portrait} alt="" />
                    ) : (
                      <span className="random-opponent-art">?</span>
                    )}
                    <div>
                      <p className="eyebrow">Echo Vector</p>
                      <h3>{configuredOpponentClass?.name ?? 'Random Echo'}</h3>
                      <p>{configuredOpponentClass?.strategy ?? 'A concealed rival doctrine will be chosen when the battle begins.'}</p>
                    </div>
                  </article>
                </div>

                <div className="opponent-select-heading" aria-hidden="true">
                  <span>Select Opponent</span>
                </div>
                <div className="opponent-button-grid" aria-label="Choose opponent class">
                  {opponentOptions.map((classDef) => (
                    <button
                      type="button"
                      className={`opponent-choice ${opponentChoice === classDef.id ? 'selected' : ''}`}
                      key={classDef.id}
                      onClick={() => chooseOpponent(classDef.id)}
                      style={{ '--accent': classDef.accent } as React.CSSProperties}
                    >
                      <img src={classDef.portrait} alt="" />
                      <span>
                        <small>Opponent</small>
                        <strong>{classDef.name}</strong>
                      </span>
                    </button>
                  ))}
                  <button type="button" className={`opponent-choice random ${opponentChoice === 'random' ? 'selected' : ''}`} onClick={() => chooseOpponent('random')} aria-label="Random opponent">
                    <span className="random-opponent-art">?</span>
                  </button>
                </div>
              </section>

              <section className="match-mode-card pvp-mode">
                <p className="eyebrow">PvP Matchmaking</p>
                <h2>Challenge another Vector</h2>
                <p>
                  Queue as <strong>{activeClass.name}</strong>. Matchmaking is turn-based and synchronizes through the account server.
                </p>
                <div className={`readiness-state ${queueStatus}`}>
                  <span>{queueStatus === 'idle' ? 'Ready' : queueStatus}</span>
                  <strong>{queueMessage}</strong>
                </div>
                <div className="action-row">
                  <button className="secondary-action launch-cta" type="button" onClick={() => void joinQueue()} disabled={queueStatus === 'searching'}>
                    {queueStatus === 'queued' ? 'Check Queue' : 'Find Match'}
                  </button>
                  {queueStatus === 'queued' ? (
                    <button className="link-action" type="button" onClick={cancelQueue}>
                      Leave Queue
                    </button>
                  ) : null}
                </div>
              </section>
            </section>
          </section>
          {!cookieConsent ? (
            <CookieConsentNotice
              onChoose={(choice) => {
                try {
                  window.localStorage.setItem(cookieConsentKey, choice);
                } catch {
                  // Still dismiss for this session if storage is unavailable.
                }
                setCookieConsent(true);
              }}
            />
          ) : null}
        </section>
      ) : (
        <GameBoard
          game={game}
          onPlayCard={(instanceId) => {
            if (pvpSession) void submitPvpAction({ type: 'playCard', instanceId });
            else setGame((current) => (current ? playCard(current, instanceId) : current));
          }}
          onPlayCardReplacingUnit={(instanceId, unitId) =>
            pvpSession
              ? void submitPvpAction({ type: 'playCard', instanceId, replaceUnitId: unitId })
              : setGame((current) => (current ? playCardReplacingUnit(current, instanceId, unitId) : current))
          }
          onSelectUnit={(unitId) => {
            if (pvpSession) void submitPvpAction({ type: 'selectAttacker', unitId });
            else setGame((current) => (current ? selectAttacker(current, unitId) : current));
          }}
          onAttackUnit={(unitId) => {
            if (pvpSession) void submitPvpAction({ type: 'attackUnit', targetId: unitId });
            else setGame((current) => (current ? attackUnit(current, unitId) : current));
          }}
          onAttackCore={() => {
            if (pvpSession) void submitPvpAction({ type: 'attackCore' });
            else setGame((current) => (current ? attackCore(current) : current));
          }}
          onEndTurn={() => {
            if (pvpSession) void submitPvpAction({ type: 'endTurn' });
            else setGame((current) => (current ? endPlayerTurn(current) : current));
          }}
          onExit={() => {
            void leavePvpSession();
            setPvpSession(null);
            setGame(null);
            setRewardNotice(null);
            setEnemyActionSteps([]);
          }}
          onRestart={() => {
            recastFate();
          }}
          onBeginMatch={() => {
            void leavePvpSession();
            setPvpSession(null);
            setRewardNotice(null);
            setEnemyActionSteps([]);
            const nextOpponent = opponentChoice === 'random' ? randomEnemyClass(selectedClass) : enemyClass;
            setEnemyClass(nextOpponent);
            startPractice(selectedClass, nextOpponent, opponentChoice === 'random' ? 'Randomized Parallax Echo' : 'Parallax Echo');
          }}
          rewardNotice={rewardNotice}
          onOpenDeckBuilder={(classId, itemId) => {
            setRewardNotice(null);
            setProfileDestination({ key: Date.now(), tab: 'decks', classId, itemId });
          }}
          enemyActionSteps={enemyActionSteps}
          pvpClockRemainingMs={pvpClockRemainingMs}
          instructionPreferenceKey={`${gameplayTipsPreferencePrefix}:${account.profile?.user.id ?? 'guest'}`}
          helpMode={userSettings.helpMode}
          canRecast={!pvpSession}
          recastPenalty={secondChancePenalty}
          queueStatus={queueStatus}
          queueMessage={queueMessage}
        />
      )}
    </main>
  );
}

function CookieConsentNotice({ onChoose }: { onChoose: (choice: 'accepted' | 'declined') => void }) {
  return (
    <aside className="cookie-consent-card" role="status" aria-label="Cookie notice">
      <div>
        <p className="eyebrow">Session memory</p>
        <strong>Allow cookies and local storage?</strong>
        <span>Vector Parallax uses them for sign-in sessions, guest preferences, matchmaking state, and interface settings. The game may not work properly if they are blocked.</span>
      </div>
      <div className="cookie-consent-actions">
        <button className="secondary-action" type="button" onClick={() => onChoose('declined')}>Decline</button>
        <button className="primary-action" type="button" onClick={() => onChoose('accepted')}>Allow</button>
      </div>
    </aside>
  );
}

function QueueStatusBadge({ status, message }: { status: QueueStatus; message: string }) {
  if (status !== 'queued') return null;
  return (
    <aside className="global-queue-badge" role="status" aria-live="polite">
      <span>In PvP queue</span>
      <strong>{message}</strong>
    </aside>
  );
}

function ArchiveBackButton({ onBack, label = 'Back to launch' }: { onBack: () => void; label?: string }) {
  return (
    <button type="button" className="archive-back-button" onClick={onBack} aria-label={label}>
      <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
    </button>
  );
}

function CardCodexScreen({
  onBack,
  queueStatus,
  queueMessage,
}: {
  onBack: () => void;
  queueStatus: QueueStatus;
  queueMessage: string;
}) {
  const [classFilter, setClassFilter] = useState<ClassId | 'all'>('all');
  const [rarityFilter, setRarityFilter] = useState<CardDefinition['rarity'] | 'all'>('all');
  const [kindFilter, setKindFilter] = useState<CardDefinition['kind'] | 'all'>('all');
  const visibleCards = cards.filter((card) =>
    (classFilter === 'all' || card.classId === classFilter) &&
    (rarityFilter === 'all' || card.rarity === rarityFilter) &&
    (kindFilter === 'all' || card.kind === kindFilter),
  );

  return (
    <main className="app-shell codex-page" style={{ '--arena-art': `url(${arenaArt})` } as React.CSSProperties}>
      <ArchiveBackButton onBack={onBack} />
      <QueueStatusBadge status={queueStatus} message={queueMessage} />
      <section className="codex-shell">
        <header className="section-heading">
          <div><p className="eyebrow">Pattern archive</p><h1>Card Codex</h1></div>
          <span className="access-badge">{visibleCards.length} cards</span>
        </header>
        <div className="codex-filters" aria-label="Card codex filters">
          <select value={classFilter} onChange={(event) => setClassFilter(event.target.value as ClassId | 'all')} aria-label="Filter card class">
            <option value="all">All Vectors</option>
            {classes.map((classDef) => <option value={classDef.id} key={classDef.id}>{classDef.name}</option>)}
          </select>
          <select value={rarityFilter} onChange={(event) => setRarityFilter(event.target.value as CardDefinition['rarity'] | 'all')} aria-label="Filter card rarity">
            <option value="all">All rarities</option>
            <option value="standard">Common</option>
            <option value="rare">Rare</option>
            <option value="legendary">Legendary</option>
            <option value="exotic">Exotic</option>
          </select>
          <select value={kindFilter} onChange={(event) => setKindFilter(event.target.value as CardDefinition['kind'] | 'all')} aria-label="Filter card type">
            <option value="all">All patterns</option>
            <option value="unit">Units</option>
            <option value="ability">Abilities</option>
          </select>
        </div>
        <div className="codex-grid">
          {visibleCards.map((card) => <FullCardPreview card={card} className="codex-card" key={card.id} />)}
        </div>
      </section>
    </main>
  );
}

function PublicLeaderboardsScreen({
  onBack,
  queueStatus,
  queueMessage,
}: {
  onBack: () => void;
  queueStatus: QueueStatus;
  queueMessage: string;
}) {
  const [metric, setMetric] = useState<LeaderboardResponse['metric']>('xp');
  const [classId, setClassId] = useState<ClassId | 'global'>('global');
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    apiRequest<LeaderboardResponse>(`/leaderboards?metric=${encodeURIComponent(metric)}&classId=${encodeURIComponent(classId)}`)
      .then((response) => {
        if (active) setRows(response.rows);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : 'Leaderboard could not be loaded.');
      });
    return () => {
      active = false;
    };
  }, [classId, metric]);

  return (
    <main className="app-shell leaderboard-page" style={{ '--arena-art': `url(${arenaArt})` } as React.CSSProperties}>
      <ArchiveBackButton onBack={onBack} />
      <QueueStatusBadge status={queueStatus} message={queueMessage} />
      <section className="public-leaderboard-shell">
        <header className="section-heading">
          <div><p className="eyebrow">Command standings</p><h1>Leaderboards</h1></div>
          <span className="access-badge">{rows.length} pilots</span>
        </header>
        <div className="leaderboard-modes" aria-label="Leaderboard metric">
          {[
            ['xp', 'XP Rank'],
            ['pve', 'PvE Skill'],
            ['pvp', 'PvP Skill'],
          ].map(([value, label]) => (
            <button type="button" className={metric === value ? 'active' : ''} onClick={() => setMetric(value as LeaderboardResponse['metric'])} key={value}>
              {label}
            </button>
          ))}
        </div>
        <div className="codex-filters">
          <select value={classId} onChange={(event) => setClassId(event.target.value as ClassId | 'global')} aria-label="Filter leaderboard class">
            <option value="global">All Vectors</option>
            {classes.map((classDef) => <option value={classDef.id} key={classDef.id}>{classDef.name}</option>)}
          </select>
        </div>
        {error ? <p className="form-error">{error}</p> : null}
        <SimpleLeaderboardTable rows={rows} metric={metric} />
      </section>
    </main>
  );
}

function SimpleLeaderboardTable({ rows, metric }: { rows: LeaderboardRow[]; metric: LeaderboardResponse['metric'] }) {
  return (
    <div className="leaderboard-table-wrap">
      <table className="leaderboard-table">
        <thead>
          <tr>
            <th>#</th><th>Pilot</th><th>Vector</th>
            {metric === 'xp' ? <><th>XP</th><th>Wins</th><th>Matches</th></> : null}
            {metric === 'pve' ? <><th>PvE MMR</th><th>Wins</th><th>Matches</th></> : null}
            {metric === 'pvp' ? <><th>PvP MMR</th><th>Wins</th><th>Matches</th></> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.classId}:${row.displayName}:${row.rank}`}>
              <td>{row.rank}</td>
              <td>{row.displayName}</td>
              <td>{row.classId === 'global' ? 'All Vectors' : classById[row.classId]?.name ?? row.classId}</td>
              {metric === 'xp' ? <><td>{row.rankPoints}</td><td>{row.wins}</td><td>{row.matchesPlayed}</td></> : null}
              {metric === 'pve' ? <><td>{row.pve.rating}</td><td>{row.pve.wins}</td><td>{row.pve.matches}</td></> : null}
              {metric === 'pvp' ? <><td>{row.pvp.rating}</td><td>{row.pvp.wins}</td><td>{row.pvp.matches}</td></> : null}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 ? <div className="profile-empty"><strong>No standings yet.</strong><span>Completed matches will seed the board.</span></div> : null}
    </div>
  );
}

function LandingExperience({ onLaunch }: { onLaunch: () => void }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(() => localStorage.getItem(audioPreferenceKey) === 'muted');
  const [volume, setVolume] = useState(0.72);
  const [showSoundPrompt, setShowSoundPrompt] = useState(false);
  const [showLaunchPrompt, setShowLaunchPrompt] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioPrimed = useRef(false);
  const activeSection = introSections[activeIndex];

  function saveAudioPreference(preference: AudioPreference) {
    localStorage.setItem(audioPreferenceKey, preference);
  }

  function setAudioElement(element: HTMLAudioElement | null) {
    if (element && !audioPrimed.current) {
      element.defaultMuted = muted;
      element.muted = muted;
      element.volume = volume;
      audioPrimed.current = true;
    }
    audioRef.current = element;
  }

  function startAudio(promptOnBlock = true) {
    const audio = audioRef.current;
    if (!audio || muted) return Promise.resolve(false);
    audio.volume = volume;
    audio.muted = false;
    return audio.play()
      .then(() => {
        audio.volume = volume;
        audio.muted = false;
        setShowSoundPrompt(false);
        return true;
      })
      .catch(() => {
        if (promptOnBlock) setShowSoundPrompt(true);
        return false;
      });
  }

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % introSections.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!audioRef.current) return;
    const audio = audioRef.current;
    audio.volume = volume;
    audio.muted = muted;
    if (!muted) startAudio();
  }, [muted, volume]);

  useEffect(() => {
    const playAudio = () => {
      startAudio(false);
    };
    playAudio();
    window.addEventListener('pointerdown', playAudio, { once: true });
    window.addEventListener('keydown', playAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', playAudio);
      window.removeEventListener('keydown', playAudio);
    };
  }, [muted, volume]);

  function toggleAudio() {
    const nextMuted = !muted;
    setMuted(nextMuted);
    saveAudioPreference(nextMuted ? 'muted' : 'enabled');
    if (nextMuted) {
      setShowSoundPrompt(false);
      if (audioRef.current) audioRef.current.muted = true;
      return;
    }
    startAudio();
  }

  function handleVolumeChange(value: number) {
    setVolume(value);
    setMuted(value <= 0);
    saveAudioPreference(value <= 0 ? 'muted' : 'enabled');
    if (value > 0) startAudio();
  }

  function enableSound() {
    setMuted(false);
    saveAudioPreference('enabled');
    startAudio();
  }

  function keepMuted() {
    setMuted(true);
    setShowSoundPrompt(false);
    saveAudioPreference('muted');
    if (audioRef.current) audioRef.current.muted = true;
  }

  function chooseIntroPreference(skipIntro: boolean) {
    writeIntroSkipPreference(skipIntro);
    setShowLaunchPrompt(false);
    onLaunch();
  }

  return (
    <main className="landing-experience">
      {introSections.map((section, index) => (
        <div
          className={`landing-scene ${index === activeIndex ? 'active' : ''}`}
          key={section.id}
          style={{ '--landing-art': `url(${section.art})` } as React.CSSProperties}
          aria-hidden="true"
        />
      ))}
      <audio
        ref={setAudioElement}
        src={brandAssets.music}
        loop
        autoPlay
        playsInline
        preload="auto"
        onCanPlay={() => startAudio()}
        onLoadedData={() => startAudio()}
      />
      <div className="audio-control">
        <button type="button" className="audio-toggle" onClick={toggleAudio} aria-label={muted ? 'Unmute music' : 'Mute music'} aria-pressed={!muted}>
          <span className="material-audio-icon" aria-hidden="true">
            {muted ? (
              <svg viewBox="0 0 24 24" role="img">
                <path d="M16.5 12c0-1.77-1-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63Zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71ZM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73L16.25 17 17.52 15.73 4.27 3ZM12 4 9.91 6.09 12 8.18V4Z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" role="img">
                <path d="M3 9v6h4l5 5V4L7 9H3Zm13.5 3c0-1.77-1-3.29-2.5-4.03v8.05c1.5-.73 2.5-2.25 2.5-4.02ZM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77Z" />
              </svg>
            )}
          </span>
        </button>
        <label className="volume-tray">
          <span>Volume</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={muted ? 0 : volume}
            onChange={(event) => handleVolumeChange(Number(event.target.value))}
            aria-label="Music volume"
          />
        </label>
      </div>
      {showSoundPrompt ? (
        <section className="sound-toast" role="status" aria-live="polite">
          <strong>Enable soundtrack?</strong>
          <span>Your browser needs one tap before it can play audio.</span>
          <div>
            <button type="button" onClick={enableSound}>
              Enable sound
            </button>
            <button type="button" onClick={keepMuted}>
              Keep muted
            </button>
          </div>
        </section>
      ) : null}
      <section className="landing-panel" aria-live="polite">
        <header className="landing-title">
          <h1>Vector Parallax</h1>
          <p className="landing-subtitle">Convergence of the Vast</p>
        </header>
        <div className="landing-copy">
          <span>{activeSection.kicker}</span>
          <p className="landing-narrative">
            <strong>{activeSection.title}.</strong> {activeSection.copy}
          </p>
          <div className="landing-progress" aria-label={`Scene ${activeIndex + 1} of ${introSections.length}`}>
            {introSections.map((section, index) => (
              <span
                key={section.id}
                className={index === activeIndex ? 'active' : ''}
              />
            ))}
          </div>
        </div>
      </section>
      <button type="button" className="skip-launch-button" onClick={() => setShowLaunchPrompt(true)}>
        Launch
      </button>
      {showLaunchPrompt ? (
        <div className="intro-preference-backdrop" role="presentation">
          <section className="intro-preference-modal" role="dialog" aria-modal="true" aria-labelledby="intro-preference-title">
            <p className="eyebrow">Launch preference</p>
            <h2 id="intro-preference-title">Skip the intro next time?</h2>
            <p>The cinematic will remain available from the Intro button on the launch screen.</p>
            <div className="intro-choice-pill" aria-label="Intro preference choices">
              <button type="button" className="intro-choice yes" onClick={() => chooseIntroPreference(true)} aria-label="Yes, skip the intro next time">
                <span className="material-symbols-outlined" aria-hidden="true">check</span>
                <strong>Yes</strong>
              </button>
              <button type="button" className="intro-choice no" onClick={() => chooseIntroPreference(false)} aria-label="No, keep showing the intro">
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
                <strong>No</strong>
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}

function LoreBookScreen({ onBack, queueStatus, queueMessage }: { onBack: () => void; queueStatus: QueueStatus; queueMessage: string }) {
  return (
    <main className="lore-page" style={{ '--lore-page-art': `url(${loreArt.vast})` } as React.CSSProperties}>
      <ArchiveBackButton onBack={onBack} />
      <QueueStatusBadge status={queueStatus} message={queueMessage} />
      <header className="lore-hero">
        <img className="brand-logo" src={brandAssets.logo} alt="" />
        <p className="eyebrow">Vast Codex</p>
        <h1>Vector Parallax</h1>
        <p className="brand-subtitle">Convergence of the Vast</p>
        <p className="tagline">Same origin. Different trajectory. The Vast are converging on reality. The Vectors who carry them are splitting apart.</p>
      </header>
      <div className="lore-book-layout">
        <aside className="lore-toc">
          <h2>Contents</h2>
          {loreChapters.map((chapter) => (
            <a key={chapter.id} href={`#${chapter.id}`}>
              {chapter.title}
            </a>
          ))}
        </aside>
        <section className="lore-chapters">
          {loreChapters.map((chapter) => (
            <article className="lore-chapter" id={chapter.id} key={chapter.id}>
              <h2>{chapter.title}</h2>
              {chapter.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {chapter.quote ? <blockquote>{chapter.quote}</blockquote> : null}
            </article>
          ))}
        </section>
      </div>
    </main>
  );
}

interface GameBoardProps {
  game: GameState;
  onPlayCard: (instanceId: string) => void;
  onPlayCardReplacingUnit: (instanceId: string, unitId: string) => void;
  onSelectUnit: (unitId: string) => void;
  onAttackUnit: (unitId: string) => void;
  onAttackCore: () => void;
  onEndTurn: () => void;
  onExit: () => void;
  onRestart: () => void;
  onBeginMatch: () => void;
  rewardNotice: RewardNotice | null;
  onOpenDeckBuilder: (classId: ClassId, itemId?: string) => void;
  enemyActionSteps: EnemyActionStep[];
  pvpClockRemainingMs: number | null;
  instructionPreferenceKey: string;
  helpMode: boolean;
  canRecast: boolean;
  recastPenalty: number;
  queueStatus: QueueStatus;
  queueMessage: string;
}

function GameBoard({
  game,
  onPlayCard,
  onPlayCardReplacingUnit,
  onSelectUnit,
  onAttackUnit,
  onAttackCore,
  onEndTurn,
  onExit,
  onRestart,
  onBeginMatch,
  rewardNotice,
  onOpenDeckBuilder,
  enemyActionSteps,
  pvpClockRemainingMs,
  instructionPreferenceKey,
  helpMode,
  canRecast,
  recastPenalty,
  queueStatus,
  queueMessage,
}: GameBoardProps) {
  const [replacementCardId, setReplacementCardId] = useState<string | null>(null);
  const [hoveredBattleCardId, setHoveredBattleCardId] = useState<string | null>(null);
  const [selectedHandCardId, setSelectedHandCardId] = useState<string | null>(null);
  const [summaryDismissed, setSummaryDismissed] = useState(false);
  const [instructionsHidden, setInstructionsHidden] = useState(() => {
    const stored = localStorage.getItem(instructionPreferenceKey);
    return stored === null ? !helpMode : stored === 'true';
  });
  const playerClass = classById[game.player.classId];
  const enemyClass = classById[game.enemy.classId];
  const selectedUnit = game.player.board.find((unit) => unit.uid === game.selectedAttackerId);
  const isPlayerTurn = game.turn === 'player' && !game.winner;
  const enemyCoreOpen = coreIsAttackable(game.enemy);
  const replacementCard = replacementCardId ? game.player.hand.find((card) => card.instanceId === replacementCardId) : null;
  const replacementName = replacementCard ? cardById[replacementCard.cardId]?.name : null;
  const hoveredBattleCard = hoveredBattleCardId ? cardById[hoveredBattleCardId] : null;
  const rewardItem = rewardNotice?.itemId ? cardById[rewardNotice.itemId] ?? modifierById[rewardNotice.itemId] : null;
  const pvpClockSeconds = pvpClockRemainingMs === null ? null : Math.max(0, Math.ceil(pvpClockRemainingMs / 1000));
  const showMatchSummary = Boolean(game.winner && !summaryDismissed);

  useEffect(() => {
    setSummaryDismissed(false);
  }, [game.id]);

  useEffect(() => {
    if (!replacementCardId) return;
    const stillAvailable = game.turn === 'player' && !game.winner && game.player.hand.some((card) => card.instanceId === replacementCardId);
    if (!stillAvailable) setReplacementCardId(null);
  }, [game, replacementCardId]);

  useEffect(() => {
    const stored = localStorage.getItem(instructionPreferenceKey);
    setInstructionsHidden(stored === null ? !helpMode : stored === 'true');
  }, [helpMode, instructionPreferenceKey]);

  useEffect(() => {
    if (!selectedHandCardId) return;
    const stillInHand = game.player.hand.some((card) => card.instanceId === selectedHandCardId);
    if (!stillInHand || game.turn !== 'player' || game.winner) setSelectedHandCardId(null);
  }, [game, selectedHandCardId]);

  function setInstructionVisibility(hidden: boolean) {
    setInstructionsHidden(hidden);
    localStorage.setItem(instructionPreferenceKey, hidden ? 'true' : 'false');
  }

  function handlePlayCard(handCard: HandCard) {
    const card = cardById[handCard.cardId];
    if (card.kind === 'unit' && game.player.board.length >= 5) {
      setReplacementCardId((current) => (current === handCard.instanceId ? null : handCard.instanceId));
      return;
    }
    setReplacementCardId(null);
    onPlayCard(handCard.instanceId);
  }

  function handleHandCardAction(handCard: HandCard, requiresConfirm: boolean) {
    setHoveredBattleCardId(handCard.cardId);
    if (requiresConfirm && selectedHandCardId !== handCard.instanceId) {
      setSelectedHandCardId(handCard.instanceId);
      return;
    }
    setSelectedHandCardId(null);
    handlePlayCard(handCard);
  }

  function handlePlayerUnitClick(unitId: string) {
    setSelectedHandCardId(null);
    if (replacementCardId) {
      onPlayCardReplacingUnit(replacementCardId, unitId);
      setReplacementCardId(null);
      return;
    }
    onSelectUnit(unitId);
  }

  return (
    <section className="game-screen" aria-label="Vector Parallax battlefield">
      <div className="battle-control-rail left">
        <button type="button" className="battle-home-button" onClick={onExit} aria-label="Return to home">
          <span className="material-symbols-outlined" aria-hidden="true">home</span>
        </button>
        <GameplaySoundtrack game={game} />
      </div>
      <div className="battle-control-rail right">
        {queueStatus === 'queued' ? (
          <div className="combat-queue-badge" role="status" aria-live="polite">
            <span>pvp queue</span>
            <strong>{queueMessage}</strong>
          </div>
        ) : null}
        {pvpClockSeconds !== null ? (
          <div className={`turn-clock ${pvpClockSeconds <= 15 ? 'urgent' : ''}`} role="status" aria-live="polite">
            <span>Action clock</span>
            <strong>{pvpClockSeconds}s</strong>
          </div>
        ) : null}
        {canRecast && !game.winner ? (
          <button type="button" className="secondary-action recast-action" onClick={onRestart} title="Restart this local match with one fewer opening card for 30 minutes.">
            <img src={cardById['starlit-reweave'].art} alt="" />
            <span>
              <small>{recastPenalty > 0 ? `-${recastPenalty} opening` : 'Second chance'}</small>
              <strong>Recast Fate</strong>
            </span>
          </button>
        ) : game.winner ? (
          <button type="button" className="primary-action begin-match-action" onClick={onBeginMatch}>
            Begin Match
          </button>
        ) : null}
      </div>
      <header className="game-topbar">
        <div>
          <h1>{game.winner ? `${game.winner === 'player' ? game.player.name : game.enemy.name} wins` : 'Core engagement'}</h1>
        </div>
      </header>

      <div className="battle-layout">
        <section className="arena-panel">
          <CorePanel
            compact
            combatant={game.enemy}
            classAccent={enemyClass.accent}
            canAttack={Boolean(selectedUnit) && enemyCoreOpen}
            onAttack={onAttackCore}
          />

          <div className={`lane enemy-lane ${game.enemy.board.length === 0 ? 'empty' : ''}`} aria-label="Enemy units">
            {game.enemy.board.length === 0 ? <EmptyLane label="Enemy board is open" /> : null}
            {game.enemy.board.map((unit) => (
              <UnitCard
                key={unit.uid}
                unit={unit}
                side="enemy"
                selected={false}
                canTarget={Boolean(selectedUnit)}
                onClick={() => onAttackUnit(unit.uid)}
                onHover={setHoveredBattleCardId}
              />
            ))}
          </div>

          <div className="turn-ribbon">
            <span className={isPlayerTurn ? 'ready-dot' : 'busy-dot'} />
            {`Round ${game.round}: ${
              replacementName
                ? `Choose a unit to burn for ${replacementName}`
                : game.winner
                ? 'Match complete'
                : isPlayerTurn
                  ? selectedUnit
                    ? `${selectedUnit.name} is targeting`
                    : 'Your action phase'
                  : 'Rival action phase'
            }`}
          </div>

          {enemyActionSteps.length > 0 ? <EnemyActionReveal steps={enemyActionSteps} onHover={setHoveredBattleCardId} /> : null}

          <div className={`lane player-lane ${game.player.board.length === 0 ? 'empty' : ''}`} aria-label="Player units">
            {game.player.board.length === 0 ? <EmptyLane label="Deploy a unit to claim the lane" /> : null}
            {game.player.board.map((unit) => (
              <UnitCard
                key={unit.uid}
                unit={unit}
                side="player"
                selected={game.selectedAttackerId === unit.uid}
                replacing={Boolean(replacementCardId)}
                canTarget={Boolean(replacementCardId) || (isPlayerTurn && unit.canAttack && unitPower(unit) > 0)}
                onClick={() => handlePlayerUnitClick(unit.uid)}
                onHover={setHoveredBattleCardId}
              />
            ))}
          </div>

          <CorePanel combatant={game.player} classAccent={playerClass.accent} compact />
        </section>

        <aside className="side-console" aria-label="Match log">
          <div className="instruction-toggle-row">
            <p className="eyebrow">Field guide</p>
            <button className="link-action" type="button" onClick={() => setInstructionVisibility(!instructionsHidden)}>
              {instructionsHidden ? 'Show guide' : 'Hide guide'}
            </button>
          </div>
          {!instructionsHidden ? (
            <>
              <section className="rule-card">
                <p className="eyebrow">Hand refill</p>
                <strong>Open hand slots refill to seven each turn.</strong>
                <span>Unused cards remain in hand. Only spaces left by played cards draw replacements from the active deck.</span>
              </section>
              <section className="rule-card guard-rule">
                <p className="eyebrow">Core guard</p>
                <strong>Units intercept attacks against their core.</strong>
                <span>When a core is exposed, attacks bypass its units and each hit gains the listed bonus breach.</span>
              </section>
            </>
          ) : null}
          <div className={`console-focus ${hoveredBattleCard ? 'previewing' : ''}`}>
            {hoveredBattleCard ? (
              <FullCardPreview card={hoveredBattleCard} className="battle-console-preview" />
            ) : (
              <section className="log-card">
                <p className="eyebrow">Combat log</p>
                <ol>
                  {game.log.map((entry, index) => (
                    <li key={`${entry}-${index}`}>{entry}</li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        </aside>
      </div>

      <footer className="hand-panel" aria-label="Player hand">
        <div className="hand-summary">
          <div>
            <p className="eyebrow">Your hand</p>
            <strong>
              {game.player.charge}/{game.player.maxCharge} charge
            </strong>
          </div>
          <button type="button" className="primary-action" onClick={onEndTurn} disabled={!isPlayerTurn}>
            End Turn
          </button>
        </div>
        <div className="hand-rail" onScroll={() => setSelectedHandCardId(null)}>
          {game.player.hand.map((handCard) => (
            <HandCardView
              key={handCard.instanceId}
              handCard={handCard}
              game={game}
              replacing={replacementCardId === handCard.instanceId}
              selected={selectedHandCardId === handCard.instanceId}
              onPlay={(requiresConfirm) => handleHandCardAction(handCard, requiresConfirm)}
              onHover={setHoveredBattleCardId}
            />
          ))}
        </div>
      </footer>
      {showMatchSummary ? (
        <div className="play-again-popover" role="status" aria-live="polite">
          <p className="eyebrow">Match complete</p>
          <strong>{game.winner === 'player' ? 'Victory secured' : 'Parallax echo prevailed'}</strong>
          <span>Begin another engagement with the current setup.</span>
          {rewardNotice ? (
            <section className={`end-match-reward ${rewardNotice.rarity ?? ''}`} aria-label="Match reward">
              <header>
                <strong>{rewardNotice.rarity ? `Received ${rewardNotice.rarity} drop` : rewardNotice.title}</strong>
                <span>{rewardNotice.source ? `Source: ${rewardNotice.source}` : 'Match result'}</span>
              </header>
              {rewardItem ? <FullItemPreview item={rewardItem} className="end-match-reward-preview" /> : null}
              <p>{rewardNotice.detail}</p>
            </section>
          ) : null}
          <div className="play-again-actions">
            <button type="button" className="primary-action" onClick={onBeginMatch}>
              Begin Match
            </button>
            {rewardNotice?.inventoryClassId ? (
              <button
                type="button"
                className="primary-action deck-action"
                onClick={() => {
                  setSummaryDismissed(true);
                  onOpenDeckBuilder(rewardNotice.inventoryClassId!, rewardNotice.itemId);
                }}
              >
                Deck
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function GameplaySoundtrack({ game }: { game: GameState }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const switchedAtRef = useRef(0);
  const [tracks, setTracks] = useState<SoundtrackTrack[]>([]);
  const [activeTrack, setActiveTrack] = useState<SoundtrackTrack | null>(null);
  const [activeSegment, setActiveSegment] = useState<SoundtrackSegment | null>(null);
  const [loadError, setLoadError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [muted, setMuted] = useState(() => localStorage.getItem(gameplaySoundtrackMutedKey) === 'true');
  const [volume, setVolume] = useState(() => {
    const stored = Number(localStorage.getItem(gameplaySoundtrackVolumeKey));
    return Number.isFinite(stored) && stored >= 0 && stored <= 1 ? stored : 0.48;
  });
  const intensity = useMemo(() => scoreGameplayIntensity(game), [game]);

  useEffect(() => {
    let active = true;
    loadSoundtrackCatalog()
      .then((catalog) => {
        if (!active) return;
        setTracks(catalog);
        setActiveTrack(catalog[0] ?? null);
      })
      .catch((error) => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Soundtrack could not be loaded.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(gameplaySoundtrackMutedKey, muted ? 'true' : 'false');
    const audio = audioRef.current;
    if (audio) audio.muted = muted;
    if (!muted) void startPlayback();
  }, [muted]);

  useEffect(() => {
    localStorage.setItem(gameplaySoundtrackVolumeKey, String(volume));
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    if (!activeTrack) return;
    if (!activeSegment) {
      queueSegment(selectSoundtrackSegment(activeTrack, intensity));
      return;
    }
    const hasPlayedFor = performance.now() - switchedAtRef.current;
    const minimumDwell = Math.max(
      minimumSoundtrackSegmentMs,
      activeSegment.duration * minimumSoundtrackSegmentRatio * 1000,
    );
    if (activeSegment.band !== intensity.band && hasPlayedFor > minimumDwell) {
      queueSegment(selectSoundtrackSegment(activeTrack, intensity, activeSegment.id));
    }
  }, [activeTrack, activeSegment, intensity.band, intensity.score, intensity.momentum]);

  useEffect(() => {
    if (!activeTrack || !activeSegment) return;
    const audio = audioRef.current;
    if (!audio) return;
    const play = () => {
      audio.currentTime = activeSegment.in;
      audio.volume = volume;
      audio.muted = muted;
      void startPlayback();
    };
    if (audio.src !== activeTrack.audioUrl) {
      audio.src = activeTrack.audioUrl;
      audio.load();
      audio.addEventListener('loadedmetadata', play, { once: true });
      return () => audio.removeEventListener('loadedmetadata', play);
    }
    play();
  }, [activeTrack, activeSegment]);

  function queueSegment(segment: SoundtrackSegment) {
    setActiveSegment(segment);
    switchedAtRef.current = performance.now();
  }

  async function startPlayback() {
    const audio = audioRef.current;
    if (!audio || muted) return;
    try {
      audio.volume = volume;
      audio.muted = false;
      await audio.play();
      setBlocked(false);
    } catch {
      setBlocked(true);
    }
  }

  function handleTimeUpdate() {
    if (!activeTrack || !activeSegment) return;
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.currentTime >= activeSegment.out - 0.18) {
      queueSegment(selectSoundtrackSegment(activeTrack, intensity, activeSegment.id));
    }
  }

  function toggleMuted() {
    setMuted((current) => !current);
  }

  function changeVolume(value: number) {
    setVolume(value);
    setMuted(value <= 0);
  }

  const disabled = tracks.length === 0 || Boolean(loadError);

  return (
    <div className={`game-soundtrack ${blocked ? 'blocked' : ''}`}>
      <audio ref={audioRef} preload="auto" onTimeUpdate={handleTimeUpdate} />
      <div className="soundtrack-shell" title={loadError || 'Gameplay soundtrack'}>
        <label className="soundtrack-volume">
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={muted ? 0 : volume}
            onChange={(event) => changeVolume(Number(event.target.value))}
            disabled={disabled}
            aria-label="Gameplay soundtrack volume"
          />
        </label>
        <button
          type="button"
          className="soundtrack-toggle"
          onClick={toggleMuted}
          disabled={disabled}
          aria-label={muted ? 'Enable gameplay soundtrack' : 'Mute gameplay soundtrack'}
          aria-pressed={!muted}
        >
          <span className="material-symbols-outlined" aria-hidden="true">{muted ? 'volume_off' : 'volume_up'}</span>
        </button>
      </div>
    </div>
  );
}

function CorePanel({
  combatant,
  classAccent,
  canAttack = false,
  onAttack,
  compact = false,
}: {
  combatant: CombatantState;
  classAccent: string;
  canAttack?: boolean;
  onAttack?: () => void;
  compact?: boolean;
}) {
  const classDef = classById[combatant.classId];
  const guarded = combatant.board.length > 0 && combatant.status.vulnerableTurns <= 0;
  const content = (
    <>
      <img src={classDef.portrait} alt="" />
      <span>
        <strong>{combatant.name}</strong>
        <small>{classDef.name}</small>
      </span>
      <span className="core-stat hp">HP {combatant.hp}</span>
      <span className="core-stat shield">Shield {combatant.shield}</span>
      <span className="core-stat refills">Refills {combatant.deckRefills}</span>
      {guarded ? <span className="core-stat guarded">Unit guard</span> : null}
      {combatant.status.vulnerableTurns > 0 ? <span className="core-stat exposed">Exposed +{combatant.status.vulnerableAmount}</span> : null}
    </>
  );

  if (onAttack) {
    return (
      <button
        className={`core-panel ${compact ? 'compact' : ''} targetable ${canAttack ? 'armed' : ''}`}
        type="button"
        style={{ '--accent': classAccent } as React.CSSProperties}
        onClick={onAttack}
        disabled={!canAttack}
        aria-label={guarded ? `${combatant.name} core guarded by units` : `Attack ${combatant.name} core`}
        title={guarded ? 'Defending units intercept core attacks.' : undefined}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={`core-panel ${compact ? 'compact' : ''}`} style={{ '--accent': classAccent } as React.CSSProperties}>
      {content}
    </div>
  );
}

function EmptyLane({ label }: { label: string }) {
  return <div className="empty-lane">{label}</div>;
}

function EnemyActionReveal({ steps, onHover }: { steps: EnemyActionStep[]; onHover: (cardId: string | null) => void }) {
  return (
    <section className="enemy-action-reveal" aria-live="polite" aria-label="Rival action sequence">
      <div className="enemy-reveal-heading">
        <p className="eyebrow">Rival sequence</p>
        <strong>{steps[steps.length - 1]?.mode === 'card' ? 'Card revealed' : steps[steps.length - 1]?.mode === 'attack' ? 'Combat resolving' : 'Returning initiative'}</strong>
      </div>
      <div className="enemy-reveal-grid">
        {steps.map((step) => {
          const card = step.cardId ? cardById[step.cardId] : null;
          return (
            <article
              className={`enemy-reveal-card ${step.state} ${step.tone} ${card?.kind ?? 'event'} ${card?.rarity ?? ''}`}
              key={step.id}
              onMouseEnter={() => onHover(card?.id ?? null)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover(card?.id ?? null)}
              onBlur={() => onHover(null)}
            >
                {card ? <img src={card.art} alt="" /> : <div className="enemy-reveal-symbol">{step.mode === 'attack' ? '!' : '>'}</div>}
                <div>
                  <small>{card ? `${card.kind === 'unit' ? 'Unit' : 'Ability'} / ${card.cost} charge` : step.mode === 'attack' ? 'Rival combat' : 'Rival turn'}</small>
                  <strong>{card?.name ?? (step.mode === 'attack' ? 'Enemy unit attacks' : 'Initiative returns')}</strong>
                  <span>{card ? card.role : step.mode === 'attack' ? 'Strike step' : 'Turn handoff'}</span>
                </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function UnitCard({
  unit,
  side,
  selected,
  replacing = false,
  canTarget,
  onClick,
  onHover,
}: {
  unit: UnitInstance;
  side: 'player' | 'enemy';
  selected: boolean;
  replacing?: boolean;
  canTarget: boolean;
  onClick: () => void;
  onHover: (cardId: string | null) => void;
}) {
  const card = cardForPreview(unit.cardId);
  return (
      <button
        type="button"
        className={`unit-card ${unit.rarity} ${side} ${selected ? 'selected' : ''} ${replacing ? 'replacement-target' : ''} ${canTarget ? 'targetable' : ''}`}
        onClick={() => {
          if (canTarget) onClick();
        }}
        onMouseEnter={() => onHover(card?.id ?? null)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(card?.id ?? null)}
        onBlur={() => onHover(null)}
        aria-disabled={!canTarget}
        aria-label={`${replacing ? 'Replace' : side === 'player' ? 'Select' : 'Attack'} ${unit.name}`}
      >
        <img src={unit.art} alt="" />
        <span className="unit-name">{unit.name}</span>
        <span className="unit-stats">
          <strong>{unitPower(unit)}</strong>
          <small>strike</small>
          <strong>{unit.guard}</strong>
          <small>guard</small>
        </span>
        <span className="unit-flags">
          {unit.canAttack ? <em>ready</em> : <em>spent</em>}
          {unit.jamTurns > 0 ? <em>jammed</em> : null}
        {unit.stunTurns > 0 ? <em>suspended</em> : null}
      </span>
      </button>
  );
}

function HandCardView({
  handCard,
  game,
  replacing,
  selected,
  onPlay,
  onHover,
}: {
  handCard: HandCard;
  game: GameState;
  replacing: boolean;
  selected: boolean;
  onPlay: (requiresConfirm: boolean) => void;
  onHover: (cardId: string | null) => void;
}) {
  const card = cardById[handCard.cardId];
  const boardFull = card.kind === 'unit' && game.player.board.length >= 5;
  const canPlay = game.turn === 'player' && !game.winner && game.player.charge >= card.cost;
  const handleClick = () => {
    if (!canPlay) return;
    onPlay(window.matchMedia('(pointer: coarse)').matches);
  };

  return (
      <button
        type="button"
        className={`hand-card ${card.kind} ${card.rarity} ${replacing ? 'selected-for-replace' : ''} ${selected ? 'selected-for-play' : ''} ${canPlay ? '' : 'disabled'}`}
        onClick={handleClick}
        onMouseEnter={() => onHover(card.id)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(card.id)}
        onBlur={() => onHover(null)}
        aria-disabled={!canPlay}
        aria-label={`${boardFull ? 'Choose replacement for' : 'Play'} ${card.kind === 'unit' ? 'unit' : 'ability'} ${card.name}`}
      >
        <span className={`card-kind ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</span>
        <span className={`card-rarity ${card.rarity}`}>{card.rarity === 'standard' ? 'common' : card.rarity}</span>
        <span className="card-cost">{card.cost}</span>
        <img src={card.art} alt="" />
        <span className="card-title">{card.name}</span>
        <span className="card-role">{card.role}</span>
        <span className="card-text">{card.text}</span>
        {boardFull ? <span className="card-replace-hint">Replace a unit</span> : null}
        {card.kind === 'unit' ? (
          <span className="card-stats">
            {card.attack} strike / {card.guard} guard
        </span>
      ) : null}
      </button>
  );
}
