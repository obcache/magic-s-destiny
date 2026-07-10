import { useEffect, useMemo, useRef, useState } from 'react';
import { AccountExperience } from './account/ProfilePanel';
import type { ProfileDestination } from './account/ProfilePanel';
import { apiRequest } from './account/api';
import { useAccount } from './account/useAccount';
import { arenaArt, cardById, classById, classes, defaultGuestAvatar } from './game/catalog';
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
import type { ClassId, CombatantState, GameState, HandCard, UnitInstance } from './game/types';

type QueueStatus = 'idle' | 'searching' | 'queued' | 'matched' | 'error';

interface QueuePlayer {
  playerId: string;
  playerName: string;
  classId: ClassId;
}

interface MatchmakingResult {
  status: 'queued' | 'matched';
  waitingPlayers?: number;
  match?: {
    matchId: string;
    players: QueuePlayer[];
  };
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
}

interface EnemyActionCue {
  mode: 'card' | 'attack' | 'end';
  cardId?: string;
}

type AppScreen = 'landing' | 'launch' | 'lore';
type AudioPreference = 'enabled' | 'muted';

const audioPreferenceKey = 'vector-parallax-audio-preference';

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

function randomEnemyClass(playerClass: ClassId): ClassId {
  const options = classes.map((classDef) => classDef.id).filter((classId) => classId !== playerClass);
  return options[Math.floor(Math.random() * options.length)];
}

export default function App() {
  const playerId = useMemo(getOrCreatePlayerId, []);
  const account = useAccount();
  const [screen, setScreenState] = useState<AppScreen>(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('screen');
    return requested === 'launch' || requested === 'lore' ? requested : 'landing';
  });
  const [playerName, setPlayerName] = useState('Vector Pilot');
  const [selectedClass, setSelectedClass] = useState<ClassId>('starforged');
  const [enemyClass, setEnemyClass] = useState<ClassId>('broodmind');
  const [queueStatus, setQueueStatus] = useState<QueueStatus>('idle');
  const [queueMessage, setQueueMessage] = useState('MySQL matchmaking is ready when the PHP API is configured.');
  const [game, setGame] = useState<GameState | null>(null);
  const [rewardNotice, setRewardNotice] = useState<RewardNotice | null>(null);
  const [enemyActionCue, setEnemyActionCue] = useState<EnemyActionCue | null>(null);
  const [profileDestination, setProfileDestination] = useState<ProfileDestination | null>(null);
  const reportedMatches = useRef(new Set<string>());
  const latest = useRef<SnapshotRef>({
    phase: 'setup',
    queueStatus,
    selectedClass,
    game,
  });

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

  function openStaticLoreBook() {
    window.location.href = assetUrl('lore/vector-parallax-lore-book.html');
  }

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const requested = params.get('screen');
      setScreenState(requested === 'launch' || requested === 'lore' ? requested : 'landing');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (enemyClass === selectedClass) {
      setEnemyClass(randomEnemyClass(selectedClass));
    }
  }, [enemyClass, selectedClass]);

  useEffect(() => {
    if (account.profile?.user.displayName) setPlayerName(account.profile.user.displayName);
  }, [account.profile?.user.displayName]);

  useEffect(() => {
    latest.current = {
      phase: game ? 'playing' : 'setup',
      queueStatus,
      selectedClass,
      game,
    };
  }, [game, queueStatus, selectedClass]);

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
      setEnemyActionCue(null);
      return;
    }
    const nextCard = chooseEnemyHandCard(game);
    if (nextCard) {
      setEnemyActionCue({ mode: 'card', cardId: nextCard.cardId });
      const timer = window.setTimeout(() => {
        setGame((current) => {
          if (!current || current.turn !== 'enemy') return current;
          const currentCard = chooseEnemyHandCard(current);
          return currentCard ? playEnemyCard(current, currentCard.instanceId) : current;
        });
        setEnemyActionCue(null);
      }, 850);
      return () => window.clearTimeout(timer);
    }
    if (enemyHasReadyAttacker(game)) {
      setEnemyActionCue({ mode: 'attack' });
      const timer = window.setTimeout(() => {
        setGame((current) => (current?.turn === 'enemy' ? runEnemyAttackStep(current) : current));
        setEnemyActionCue(null);
      }, 700);
      return () => window.clearTimeout(timer);
    }
    setEnemyActionCue({ mode: 'end' });
    const timer = window.setTimeout(() => {
      setGame((current) => (current?.turn === 'enemy' ? finishEnemyTurn(current) : current));
      setEnemyActionCue(null);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [game]);

  useEffect(() => {
    if (!game?.winner || account.status === 'loading' || reportedMatches.current.has(game.id)) return;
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
      })
      .then((reward) => {
        const cardName = cardById[reward.drop.cardId]?.name ?? reward.drop.cardId;
        const questDetail = reward.completedQuestIds.length > 0 ? ` ${reward.completedQuestIds.length} quest ready to claim.` : '';
        setRewardNotice({
          title: `${reward.drop.rarity} drop: ${cardName} x${reward.drop.quantity}`,
          detail: `+${reward.rankPoints} rank points.${questDetail}`,
          questClassId: reward.completedQuestIds.length > 0 ? game.player.classId : undefined,
        });
      })
      .catch((error) => {
        setRewardNotice({
          title: 'Reward uplink failed',
          detail: error instanceof Error ? error.message : 'The match result could not be stored.',
        });
      });
  }, [account.profile?.user.id, account.recordMatch, account.status, game?.id, game?.round, game?.winner, game?.player.classId]);

  function equippedDeckForClass(classId: ClassId) {
    const decks = account.profile?.decks[classId];
    if (!decks || decks.equippedDeckId === decks.default.id) return decks?.default.cardIds;
    return decks.customDecks?.find((deck) => deck.id === decks.equippedDeckId)?.cardIds ?? decks.custom?.cardIds ?? decks.default.cardIds;
  }

  function startPractice(opponentClass = enemyClass, opponentName = 'Parallax Echo') {
    setQueueStatus('idle');
    setQueueMessage('Practice skirmish running locally. Matchmaking remains available from setup.');
    setRewardNotice(null);
    setScreenState('launch');
    setGame(createGame(selectedClass, opponentClass, playerName || 'Vector Pilot', opponentName, equippedDeckForClass(selectedClass)));
  }

  async function joinQueue() {
    setQueueStatus('searching');
    setQueueMessage('Checking the MySQL queue for a waiting pilot...');
    try {
      const result = await apiRequest<MatchmakingResult>('/matchmaking/join', {
        method: 'POST',
        body: JSON.stringify({ playerId: account.profile?.user.id ?? playerId, playerName, classId: selectedClass }),
      });
      if (result.status === 'matched' && result.match) {
        const activePlayerId = account.profile?.user.id ?? playerId;
        const opponent = result.match.players.find((player) => player.playerId !== activePlayerId);
        const opponentClass = opponent?.classId ?? randomEnemyClass(selectedClass);
        setEnemyClass(opponentClass);
        setQueueStatus('matched');
        setQueueMessage(`Matched from MySQL queue: ${opponent?.playerName ?? 'waiting pilot'}.`);
        setRewardNotice(null);
        setGame(
          createGame(
            selectedClass,
            opponentClass,
            playerName || 'Vector Pilot',
            opponent?.playerName ?? 'Matched Pilot',
            equippedDeckForClass(selectedClass),
          ),
        );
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
    setQueueStatus('idle');
    setQueueMessage('Removed local player from the queue if present.');
    await apiRequest(`/matchmaking/${account.profile?.user.id ?? playerId}`, { method: 'DELETE' }).catch(() => undefined);
  }

  const activeClass = classById[selectedClass];

  if (screen === 'landing' && !game) {
    return <LandingExperience onLaunch={() => setScreen('launch')} />;
  }

  if (screen === 'lore' && !game) {
    return <LoreBookScreen onLaunch={() => setScreen('launch')} onLanding={() => setScreen('landing')} />;
  }

  return (
    <main className="app-shell" style={{ '--arena-art': `url(${arenaArt})` } as React.CSSProperties}>
      <AccountExperience account={account} guestAvatar={defaultGuestAvatar} destination={profileDestination} />
      {!game ? (
        <section
          className="setup-screen launch-screen"
          aria-label="Vector Parallax launch"
          style={{ '--launch-art': `url(${brandAssets.launch})` } as React.CSSProperties}
        >
          <nav className="launch-nav" aria-label="Launch navigation">
            <button type="button" className="link-action" onClick={() => setScreen('landing')}>
              Intro
            </button>
            <button type="button" className="link-action" onClick={openStaticLoreBook}>
              Lore Book
            </button>
          </nav>
          <header className="title-band">
            <div>
              <img className="brand-logo" src={brandAssets.logo} alt="" />
              <p className="eyebrow">A tactical Core battler</p>
              <h1>Vector Parallax</h1>
              <strong className="brand-subtitle">Convergence of the Vast</strong>
            </div>
            <p>
              Same origin. Different trajectory. Pick a Doctrine, refill open hand slots each turn, and break the rival Core through its unit guard.
            </p>
          </header>

          <section className="setup-grid">
            <div className="class-grid" aria-label="Choose a class">
              {classes.map((classDef) => (
                <button
                  className={`class-tile ${selectedClass === classDef.id ? 'selected' : ''}`}
                  key={classDef.id}
                  onClick={() => setSelectedClass(classDef.id)}
                  style={{ '--accent': classDef.accent } as React.CSSProperties}
                  type="button"
                >
                  <img src={classDef.portrait} alt="" />
                  <span className="class-copy">
                    <strong>{classDef.name}</strong>
                    <small>{classDef.subtitle}</small>
                  </span>
                </button>
              ))}
            </div>

            <aside className="loadout-panel" style={{ '--accent': activeClass.accent } as React.CSSProperties}>
              <img className="loadout-portrait" src={activeClass.portrait} alt="" />
              <div>
                <p className="eyebrow">Selected class</p>
                <h2>{activeClass.name}</h2>
                <p>{activeClass.strategy}</p>
                <div className="pill-row">
                  {activeClass.strengths.map((strength) => (
                    <span className="pill" key={strength}>
                      {strength}
                    </span>
                  ))}
                </div>
              </div>
            </aside>

            <section className="match-panel">
              <label>
                Pilot name
                <input value={playerName} maxLength={32} onChange={(event) => setPlayerName(event.target.value)} />
              </label>
              <label>
                Practice opponent
                <select value={enemyClass} onChange={(event) => setEnemyClass(event.target.value as ClassId)}>
                  {classes
                    .filter((classDef) => classDef.id !== selectedClass)
                    .map((classDef) => (
                      <option value={classDef.id} key={classDef.id}>
                        {classDef.name}
                      </option>
                    ))}
                </select>
              </label>
              <div className="action-row">
                <button className="primary-action" type="button" onClick={() => startPractice()}>
                  Begin Engagement
                </button>
                <button className="secondary-action" type="button" onClick={joinQueue} disabled={queueStatus === 'searching'}>
                  {queueStatus === 'queued' ? 'Check Queue' : 'Find Match'}
                </button>
              </div>
              {queueStatus === 'queued' ? (
                <button className="link-action" type="button" onClick={cancelQueue}>
                  Leave Queue
                </button>
              ) : null}
              <p className={`queue-message ${queueStatus}`}>{queueMessage}</p>
            </section>
          </section>
        </section>
      ) : (
        <GameBoard
          game={game}
          onPlayCard={(instanceId) => setGame((current) => (current ? playCard(current, instanceId) : current))}
          onPlayCardReplacingUnit={(instanceId, unitId) =>
            setGame((current) => (current ? playCardReplacingUnit(current, instanceId, unitId) : current))
          }
          onSelectUnit={(unitId) => setGame((current) => (current ? selectAttacker(current, unitId) : current))}
          onAttackUnit={(unitId) => setGame((current) => (current ? attackUnit(current, unitId) : current))}
          onAttackCore={() => setGame((current) => (current ? attackCore(current) : current))}
          onEndTurn={() => setGame((current) => (current ? endPlayerTurn(current) : current))}
          onExit={() => {
            setGame(null);
            setRewardNotice(null);
            setEnemyActionCue(null);
          }}
          onRestart={() => {
            setRewardNotice(null);
            setEnemyActionCue(null);
            setGame(
              createGame(
                selectedClass,
                enemyClass,
                playerName || 'Vector Pilot',
                'Parallax Echo',
                equippedDeckForClass(selectedClass),
              ),
            );
          }}
          rewardNotice={rewardNotice}
          onOpenQuests={(classId) => setProfileDestination({ key: Date.now(), tab: 'quests', classId })}
          enemyActionCue={enemyActionCue}
        />
      )}
    </main>
  );
}

function LandingExperience({ onLaunch }: { onLaunch: () => void }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(() => localStorage.getItem(audioPreferenceKey) === 'muted');
  const [volume, setVolume] = useState(0.72);
  const [showSoundPrompt, setShowSoundPrompt] = useState(false);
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
      <button type="button" className="skip-launch-button" onClick={onLaunch}>
        Skip to Launch
      </button>
    </main>
  );
}

function LoreBookScreen({ onLaunch, onLanding }: { onLaunch: () => void; onLanding: () => void }) {
  return (
    <main className="lore-page">
      <nav className="lore-page-actions" aria-label="Lore navigation">
        <button type="button" className="secondary-action" onClick={onLanding}>
          Intro
        </button>
        <button type="button" className="primary-action" onClick={onLaunch}>
          Launch
        </button>
      </nav>
      <header className="lore-hero">
        <img className="brand-logo" src={brandAssets.logo} alt="" />
        <p className="eyebrow">Lore Book</p>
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
  rewardNotice: RewardNotice | null;
  onOpenQuests: (classId: ClassId) => void;
  enemyActionCue: EnemyActionCue | null;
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
  rewardNotice,
  onOpenQuests,
  enemyActionCue,
}: GameBoardProps) {
  const [replacementCardId, setReplacementCardId] = useState<string | null>(null);
  const playerClass = classById[game.player.classId];
  const enemyClass = classById[game.enemy.classId];
  const selectedUnit = game.player.board.find((unit) => unit.uid === game.selectedAttackerId);
  const isPlayerTurn = game.turn === 'player' && !game.winner;
  const enemyCoreOpen = coreIsAttackable(game.enemy);
  const replacementCard = replacementCardId ? game.player.hand.find((card) => card.instanceId === replacementCardId) : null;
  const replacementName = replacementCard ? cardById[replacementCard.cardId]?.name : null;

  useEffect(() => {
    if (!replacementCardId) return;
    const stillAvailable = game.turn === 'player' && !game.winner && game.player.hand.some((card) => card.instanceId === replacementCardId);
    if (!stillAvailable) setReplacementCardId(null);
  }, [game, replacementCardId]);

  function handlePlayCard(handCard: HandCard) {
    const card = cardById[handCard.cardId];
    if (card.kind === 'unit' && game.player.board.length >= 5) {
      setReplacementCardId((current) => (current === handCard.instanceId ? null : handCard.instanceId));
      return;
    }
    setReplacementCardId(null);
    onPlayCard(handCard.instanceId);
  }

  function handlePlayerUnitClick(unitId: string) {
    if (replacementCardId) {
      onPlayCardReplacingUnit(replacementCardId, unitId);
      setReplacementCardId(null);
      return;
    }
    onSelectUnit(unitId);
  }

  return (
    <section className="game-screen" aria-label="Vector Parallax battlefield">
      <header className="game-topbar">
        <div>
          <p className="eyebrow">Round {game.round}</p>
          <h1>{game.winner ? `${game.winner === 'player' ? game.player.name : game.enemy.name} wins` : 'Core engagement'}</h1>
        </div>
        <div className="topbar-actions">
          <button type="button" className="secondary-action" onClick={onRestart}>
            Restart
          </button>
          <button type="button" className="secondary-action" onClick={onExit}>
            Setup
          </button>
        </div>
      </header>

      <div className="battle-layout">
        <section className="arena-panel">
          <CorePanel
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
              />
            ))}
          </div>

          <div className="turn-ribbon">
            <span className={isPlayerTurn ? 'ready-dot' : 'busy-dot'} />
            {replacementName
              ? `Choose a unit to burn for ${replacementName}`
              : game.winner
              ? 'Match complete'
              : isPlayerTurn
                ? selectedUnit
                  ? `${selectedUnit.name} is targeting`
                  : 'Your action phase'
                : 'Rival action phase'}
          </div>

          {enemyActionCue ? <EnemyActionReveal cue={enemyActionCue} /> : null}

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
              />
            ))}
          </div>

          <CorePanel combatant={game.player} classAccent={playerClass.accent} />
        </section>

        <aside className="side-console" aria-label="Match log">
          <section className="rule-card">
            <p className="eyebrow">Hand refill</p>
            <strong>Open hand slots refill to five each turn.</strong>
            <span>Unused cards remain in hand. Only spaces left by played cards draw replacements from the active deck.</span>
          </section>
          <section className="rule-card guard-rule">
            <p className="eyebrow">Core guard</p>
            <strong>Units intercept attacks against their core.</strong>
            <span>When a core is exposed, attacks bypass its units and each hit gains the listed bonus breach.</span>
          </section>
          <section className="log-card">
            <p className="eyebrow">Combat log</p>
            <ol>
              {game.log.map((entry, index) => (
                <li key={`${entry}-${index}`}>{entry}</li>
              ))}
            </ol>
          </section>
          {rewardNotice?.questClassId ? (
            <button
              type="button"
              className="match-reward-card actionable"
              aria-live="polite"
              onClick={() => onOpenQuests(rewardNotice.questClassId!)}
            >
              <p className="eyebrow">Quest complete / open quests</p>
              <strong>{rewardNotice.title}</strong>
              <span>{rewardNotice.detail}</span>
            </button>
          ) : rewardNotice ? (
            <section className="match-reward-card" aria-live="polite">
              <p className="eyebrow">Match recovery</p>
              <strong>{rewardNotice.title}</strong>
              <span>{rewardNotice.detail}</span>
            </section>
          ) : null}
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
        <div className="hand-rail">
          {game.player.hand.map((handCard) => (
            <HandCardView
              key={handCard.instanceId}
              handCard={handCard}
              game={game}
              replacing={replacementCardId === handCard.instanceId}
              onPlay={() => handlePlayCard(handCard)}
            />
          ))}
        </div>
      </footer>
      {game.winner ? (
        <div className="play-again-popover" role="status" aria-live="polite">
          <p className="eyebrow">Match complete</p>
          <strong>{game.winner === 'player' ? 'Victory secured' : 'Parallax echo prevailed'}</strong>
          <span>Run the same class matchup again with your current deck.</span>
          <button type="button" className="primary-action" onClick={onRestart}>
            Play again
          </button>
        </div>
      ) : null}
    </section>
  );
}

function CorePanel({
  combatant,
  classAccent,
  canAttack = false,
  onAttack,
}: {
  combatant: CombatantState;
  classAccent: string;
  canAttack?: boolean;
  onAttack?: () => void;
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
      <span className="core-stat">HP {combatant.hp}</span>
      <span className="core-stat shield">Shield {combatant.shield}</span>
      <span className="core-stat">Refills {combatant.deckRefills}</span>
      {guarded ? <span className="core-stat guarded">Unit guard</span> : null}
      {combatant.status.vulnerableTurns > 0 ? <span className="core-stat exposed">Exposed +{combatant.status.vulnerableAmount}</span> : null}
    </>
  );

  if (onAttack) {
    return (
      <button
        className={`core-panel targetable ${canAttack ? 'armed' : ''}`}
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
    <div className="core-panel" style={{ '--accent': classAccent } as React.CSSProperties}>
      {content}
    </div>
  );
}

function EmptyLane({ label }: { label: string }) {
  return <div className="empty-lane">{label}</div>;
}

function EnemyActionReveal({ cue }: { cue: EnemyActionCue }) {
  const card = cue.cardId ? cardById[cue.cardId] : null;
  if (card) {
    return (
      <section className={`enemy-action-reveal ${card.kind} ${card.rarity}`} aria-live="polite">
        <img src={card.art} alt="" />
        <div>
          <p className="eyebrow">Rival selects {card.kind === 'unit' ? 'unit' : 'ability'}</p>
          <strong>{card.name}</strong>
          <span>{card.cost} charge / {card.role}</span>
          <small>{card.text}</small>
        </div>
      </section>
    );
  }
  return (
    <section className="enemy-action-reveal compact" aria-live="polite">
      <div>
        <p className="eyebrow">{cue.mode === 'attack' ? 'Rival combat' : 'Rival turn'}</p>
        <strong>{cue.mode === 'attack' ? 'Enemy unit attacks' : 'Returning initiative'}</strong>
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
}: {
  unit: UnitInstance;
  side: 'player' | 'enemy';
  selected: boolean;
  replacing?: boolean;
  canTarget: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`unit-card ${unit.rarity} ${side} ${selected ? 'selected' : ''} ${replacing ? 'replacement-target' : ''} ${canTarget ? 'targetable' : ''}`}
      onClick={onClick}
      disabled={!canTarget}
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
  onPlay,
}: {
  handCard: HandCard;
  game: GameState;
  replacing: boolean;
  onPlay: () => void;
}) {
  const card = cardById[handCard.cardId];
  const boardFull = card.kind === 'unit' && game.player.board.length >= 5;
  const canPlay = game.turn === 'player' && !game.winner && game.player.charge >= card.cost;

  return (
    <button
      type="button"
      className={`hand-card ${card.kind} ${card.rarity} ${replacing ? 'selected-for-replace' : ''} ${canPlay ? '' : 'disabled'}`}
      onClick={onPlay}
      disabled={!canPlay}
      aria-label={`${boardFull ? 'Choose replacement for' : 'Play'} ${card.kind === 'unit' ? 'unit' : 'ability'} ${card.name}`}
    >
      <span className={`card-kind ${card.kind}`}>{card.kind === 'unit' ? 'Unit' : 'Ability'}</span>
      {card.rarity !== 'standard' ? <span className={`card-rarity ${card.rarity}`}>{card.rarity}</span> : null}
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
