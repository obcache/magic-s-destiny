import { useEffect, useMemo, useRef, useState } from 'react';
import { arenaArt, cardById, classById, classes } from './game/catalog';
import {
  attackCore,
  attackUnit,
  createGame,
  endPlayerTurn,
  playCard,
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

function getOrCreatePlayerId() {
  const key = 'astral-rift-player-id';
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
  const [playerName, setPlayerName] = useState('Rift Pilot');
  const [selectedClass, setSelectedClass] = useState<ClassId>('starforged');
  const [enemyClass, setEnemyClass] = useState<ClassId>('broodmind');
  const [queueStatus, setQueueStatus] = useState<QueueStatus>('idle');
  const [queueMessage, setQueueMessage] = useState('JSON matchmaking is ready when the API server is running.');
  const [game, setGame] = useState<GameState | null>(null);
  const latest = useRef<SnapshotRef>({
    phase: 'setup',
    queueStatus,
    selectedClass,
    game,
  });

  useEffect(() => {
    if (enemyClass === selectedClass) {
      setEnemyClass(randomEnemyClass(selectedClass));
    }
  }, [enemyClass, selectedClass]);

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
    if (!game || game.turn !== 'enemy' || game.winner) return;
    const timer = window.setTimeout(() => {
      setGame((current) => (current?.turn === 'enemy' ? runEnemyTurn(current) : current));
    }, 750);
    return () => window.clearTimeout(timer);
  }, [game?.turn, game?.round, game?.winner]);

  function startPractice(opponentClass = enemyClass, opponentName = 'Rift Echo') {
    setQueueStatus('idle');
    setQueueMessage('Practice skirmish running locally. Matchmaking remains available from setup.');
    setGame(createGame(selectedClass, opponentClass, playerName || 'Rift Pilot', opponentName));
  }

  async function joinQueue() {
    setQueueStatus('searching');
    setQueueMessage('Checking the JSON queue for a waiting pilot...');
    try {
      const response = await fetch('/api/matchmaking/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId, playerName, classId: selectedClass }),
      });
      if (!response.ok) throw new Error(`Matchmaking API returned ${response.status}`);
      const result = (await response.json()) as MatchmakingResult;
      if (result.status === 'matched' && result.match) {
        const opponent = result.match.players.find((player) => player.playerId !== playerId);
        const opponentClass = opponent?.classId ?? randomEnemyClass(selectedClass);
        setEnemyClass(opponentClass);
        setQueueStatus('matched');
        setQueueMessage(`Matched from JSON queue: ${opponent?.playerName ?? 'waiting pilot'}.`);
        setGame(createGame(selectedClass, opponentClass, playerName || 'Rift Pilot', opponent?.playerName ?? 'Matched Pilot'));
        return;
      }
      setQueueStatus('queued');
      setQueueMessage(`Queued in data/matchmaking-queue.json. Waiting pilots: ${result.waitingPlayers ?? 1}.`);
    } catch (error) {
      setQueueStatus('error');
      setQueueMessage(error instanceof Error ? error.message : 'Could not reach matchmaking API.');
    }
  }

  async function cancelQueue() {
    setQueueStatus('idle');
    setQueueMessage('Removed local player from the queue if present.');
    await fetch(`/api/matchmaking/${playerId}`, { method: 'DELETE' }).catch(() => undefined);
  }

  const activeClass = classById[selectedClass];

  return (
    <main className="app-shell" style={{ '--arena-art': `url(${arenaArt})` } as React.CSSProperties}>
      {!game ? (
        <section className="setup-screen" aria-label="Astral Rift setup">
          <header className="title-band">
            <div>
              <p className="eyebrow">Original cosmic card battler</p>
              <h1>Astral Rift</h1>
            </div>
            <p>
              Pick a class loadout, refill a fresh five-card hand every turn, and win by breaking the rival core.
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
                  Practice Skirmish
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
          onSelectUnit={(unitId) => setGame((current) => (current ? selectAttacker(current, unitId) : current))}
          onAttackUnit={(unitId) => setGame((current) => (current ? attackUnit(current, unitId) : current))}
          onAttackCore={() => setGame((current) => (current ? attackCore(current) : current))}
          onEndTurn={() => setGame((current) => (current ? endPlayerTurn(current) : current))}
          onExit={() => setGame(null)}
          onRestart={() => setGame(createGame(selectedClass, enemyClass, playerName || 'Rift Pilot', 'Rift Echo'))}
        />
      )}
    </main>
  );
}

interface GameBoardProps {
  game: GameState;
  onPlayCard: (instanceId: string) => void;
  onSelectUnit: (unitId: string) => void;
  onAttackUnit: (unitId: string) => void;
  onAttackCore: () => void;
  onEndTurn: () => void;
  onExit: () => void;
  onRestart: () => void;
}

function GameBoard({
  game,
  onPlayCard,
  onSelectUnit,
  onAttackUnit,
  onAttackCore,
  onEndTurn,
  onExit,
  onRestart,
}: GameBoardProps) {
  const playerClass = classById[game.player.classId];
  const enemyClass = classById[game.enemy.classId];
  const selectedUnit = game.player.board.find((unit) => unit.uid === game.selectedAttackerId);
  const isPlayerTurn = game.turn === 'player' && !game.winner;

  return (
    <section className="game-screen" aria-label="Astral Rift battlefield">
      <header className="game-topbar">
        <div>
          <p className="eyebrow">Round {game.round}</p>
          <h1>{game.winner ? `${game.winner === 'player' ? game.player.name : game.enemy.name} wins` : 'Rift engagement'}</h1>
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
          <CorePanel combatant={game.enemy} classAccent={enemyClass.accent} canAttack={Boolean(selectedUnit)} onAttack={onAttackCore} />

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
            {game.winner
              ? 'Match complete'
              : isPlayerTurn
                ? selectedUnit
                  ? `${selectedUnit.name} is targeting`
                  : 'Your action phase'
                : 'Rival action phase'}
          </div>

          <div className={`lane player-lane ${game.player.board.length === 0 ? 'empty' : ''}`} aria-label="Player units">
            {game.player.board.length === 0 ? <EmptyLane label="Deploy a unit to claim the lane" /> : null}
            {game.player.board.map((unit) => (
              <UnitCard
                key={unit.uid}
                unit={unit}
                side="player"
                selected={game.selectedAttackerId === unit.uid}
                canTarget={isPlayerTurn && unit.canAttack && unitPower(unit) > 0}
                onClick={() => onSelectUnit(unit.uid)}
              />
            ))}
          </div>

          <CorePanel combatant={game.player} classAccent={playerClass.accent} />
        </section>

        <aside className="side-console" aria-label="Match log">
          <section className="rule-card">
            <p className="eyebrow">Class refill</p>
            <strong>Every turn starts with a fresh five-card hand.</strong>
            <span>Played and unplayed hand cards are swept away at turn end, then redrawn from the full class pool.</span>
          </section>
          <section className="log-card">
            <p className="eyebrow">Combat log</p>
            <ol>
              {game.log.map((entry, index) => (
                <li key={`${entry}-${index}`}>{entry}</li>
              ))}
            </ol>
          </section>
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
              onPlay={() => onPlayCard(handCard.instanceId)}
            />
          ))}
        </div>
      </footer>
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

function UnitCard({
  unit,
  side,
  selected,
  canTarget,
  onClick,
}: {
  unit: UnitInstance;
  side: 'player' | 'enemy';
  selected: boolean;
  canTarget: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`unit-card ${side} ${selected ? 'selected' : ''} ${canTarget ? 'targetable' : ''}`}
      onClick={onClick}
      disabled={!canTarget}
      aria-label={`${side === 'player' ? 'Select' : 'Attack'} ${unit.name}`}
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

function HandCardView({ handCard, game, onPlay }: { handCard: HandCard; game: GameState; onPlay: () => void }) {
  const card = cardById[handCard.cardId];
  const boardFull = card.kind === 'unit' && game.player.board.length >= 5;
  const canPlay = game.turn === 'player' && !game.winner && game.player.charge >= card.cost && !boardFull;

  return (
    <button
      type="button"
      className={`hand-card ${canPlay ? '' : 'disabled'}`}
      onClick={onPlay}
      disabled={!canPlay}
      aria-label={`Play ${card.name}`}
    >
      <span className="card-cost">{card.cost}</span>
      <img src={card.art} alt="" />
      <span className="card-title">{card.name}</span>
      <span className="card-role">{card.role}</span>
      <span className="card-text">{card.text}</span>
      {card.kind === 'unit' ? (
        <span className="card-stats">
          {card.attack} strike / {card.guard} guard
        </span>
      ) : null}
    </button>
  );
}
