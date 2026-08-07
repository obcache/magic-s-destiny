import { cardById, classById, defaultDeckForClass, modifierById } from './catalog';
import type { CardDefinition, ClassId, CombatantState, GameState, HandCard, Side, UnitInstance } from './types';

const handSize = 7;
const maxBoard = 5;
const maxCharge = 8;
const startingHp = 30;

function token(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function unitPower(unit: UnitInstance) {
  return Math.max(0, unit.attack - (unit.jamTurns > 0 ? unit.attackPenalty : 0));
}

export function drawClassHand(
  classId: ClassId,
  deckCardIds = defaultDeckForClass(classId),
  count = handSize,
): HandCard[] {
  const validDeck = deckCardIds.filter((cardId) => cardById[cardId]?.classId === classId);
  const pool = validDeck.length > 0 ? validDeck : defaultDeckForClass(classId);
  return Array.from({ length: Math.max(0, count) }, () => {
    const cardId = pool[Math.floor(Math.random() * pool.length)];
    return { instanceId: token(cardId), cardId };
  });
}

function activeModifiers(classId: ClassId, modifierIds?: string[]) {
  return (modifierIds ?? []).map((modifierId) => modifierById[modifierId]).filter((modifier) => modifier?.classId === classId).slice(0, 3);
}

function createCombatant(side: Side, name: string, classId: ClassId, deckCardIds?: string[], initialHandSize = handSize, modifierIds?: string[]): CombatantState {
  const validDeck = deckCardIds?.filter((cardId) => cardById[cardId]?.classId === classId);
  const activeDeck = validDeck?.length ? validDeck : defaultDeckForClass(classId);
  const modifiers = activeModifiers(classId, modifierIds);
  const startShield = modifiers.flatMap((modifier) => modifier.effects).filter((effect) => effect.type === 'startShield').reduce((sum, effect) => sum + effect.amount, 0);
  const startCharge = modifiers.flatMap((modifier) => modifier.effects).filter((effect) => effect.type === 'startCharge').reduce((sum, effect) => sum + effect.amount, 0);
  return {
    side,
    name,
    classId,
    hp: startingHp,
    shield: startShield,
    charge: Math.min(maxCharge, 2 + startCharge),
    maxCharge: Math.min(maxCharge, 2 + startCharge),
    deckCardIds: activeDeck,
    modifierIds: modifiers.map((modifier) => modifier.id),
    hand: drawClassHand(classId, activeDeck, initialHandSize),
    board: [],
    deckRefills: 1,
    status: {
      vulnerableAmount: 0,
      vulnerableTurns: 0,
    },
  };
}

export function createGame(
  playerClassId: ClassId,
  enemyClassId: ClassId,
  playerName = 'You',
  enemyName = 'Parallax Echo',
  playerDeckCardIds?: string[],
  enemyDeckCardIds?: string[],
  playerInitialHandSize = handSize,
  playerModifierIds?: string[],
  enemyModifierIds?: string[],
): GameState {
  return {
    id: token('match'),
    turn: 'player',
    round: 1,
    player: createCombatant('player', playerName, playerClassId, playerDeckCardIds, playerInitialHandSize, playerModifierIds),
    enemy: createCombatant('enemy', enemyName, enemyClassId, enemyDeckCardIds, handSize, enemyModifierIds),
    selectedAttackerId: null,
    winner: null,
    secondTurnBonusApplied: false,
    log: [
      `${playerName} enters as ${classById[playerClassId].name}.`,
      `${enemyName} answers as ${classById[enemyClassId].name}.`,
      'Rule shift: each turn refills open hand slots to seven; unused cards remain in hand.',
    ],
  };
}

function actor(state: GameState, side: Side) {
  return side === 'player' ? state.player : state.enemy;
}

function foe(state: GameState, side: Side) {
  return side === 'player' ? state.enemy : state.player;
}

function addLog(state: GameState, entry: string) {
  state.log = [entry, ...state.log].slice(0, 9);
}

function modifierEffects(combatant: CombatantState) {
  return combatant.modifierIds.flatMap((modifierId) => modifierById[modifierId]?.effects ?? []);
}

function makeUnit(card: CardDefinition): UnitInstance {
  return {
    uid: token(card.id),
    cardId: card.id,
    name: card.name,
    art: card.art,
    attack: card.attack ?? 0,
    guard: card.guard ?? 1,
    maxGuard: card.guard ?? 1,
    canAttack: Boolean(card.rush),
    rush: Boolean(card.rush),
    jamTurns: 0,
    attackPenalty: 0,
    stunTurns: 0,
    tags: card.tags,
    rarity: card.rarity,
  };
}

function makeShard(name: string, attack: number, guard: number, art: string): UnitInstance {
  return {
    uid: token('shard'),
    cardId: 'created-shard',
    name,
    art,
    attack,
    guard,
    maxGuard: guard,
    canAttack: false,
    rush: false,
    jamTurns: 0,
    attackPenalty: 0,
    stunTurns: 0,
    tags: ['unit', 'created'],
    rarity: 'standard',
  };
}

function damageCore(state: GameState, target: CombatantState, amount: number, source: string) {
  const amplified = amount + (target.status.vulnerableTurns > 0 ? target.status.vulnerableAmount : 0);
  const blocked = Math.min(target.shield, amplified);
  target.shield -= blocked;
  const hpLoss = amplified - blocked;
  target.hp = Math.max(0, target.hp - hpLoss);
  const detail = blocked > 0 ? ` (${blocked} shield absorbed)` : '';
  addLog(state, `${source} hits ${target.name}'s core for ${hpLoss}${detail}.`);
  checkWinner(state);
}

function damageUnit(state: GameState, owner: CombatantState, unit: UnitInstance, amount: number, source: string) {
  unit.guard -= amount;
  addLog(state, `${source} deals ${amount} breach to ${unit.name}.`);
  if (unit.guard <= 0) {
    owner.board = owner.board.filter((candidate) => candidate.uid !== unit.uid);
    addLog(state, `${unit.name} collapses.`);
  }
}

function strongestUnit(combatant: CombatantState) {
  return [...combatant.board].sort((a, b) => unitPower(b) + b.guard - (unitPower(a) + a.guard))[0];
}

function frontUnit(combatant: CombatantState) {
  return combatant.board[0];
}

export function coreIsExposed(combatant: CombatantState) {
  return combatant.status.vulnerableTurns > 0;
}

export function coreIsAttackable(combatant: CombatantState) {
  return combatant.board.length === 0 || coreIsExposed(combatant);
}

function applyEffects(state: GameState, side: Side, card: CardDefinition, newestUnit?: UnitInstance) {
  const current = actor(state, side);
  const opponent = foe(state, side);

  for (const effect of card.effects) {
    if (state.winner) return;

    if (effect.type === 'damage') {
      const targetUnit =
        effect.target === 'enemyCore'
          ? undefined
          : effect.target === 'enemyFront'
            ? frontUnit(opponent)
            : strongestUnit(opponent);
      if (targetUnit) {
        damageUnit(state, opponent, targetUnit, effect.amount, card.name);
      } else {
        damageCore(state, opponent, effect.amount, card.name);
      }
    }

    if (effect.type === 'shield') {
      if (effect.target === 'ownCore') {
        current.shield += effect.amount;
        addLog(state, `${card.name} adds ${effect.amount} shield to ${current.name}.`);
      } else {
        current.board.forEach((unit) => {
          unit.guard += effect.amount;
          unit.maxGuard += effect.amount;
        });
        addLog(state, `${card.name} reinforces allied units by ${effect.amount} guard.`);
      }
    }

    if (effect.type === 'heal') {
      const before = current.hp;
      current.hp = Math.min(startingHp, current.hp + effect.amount);
      addLog(state, `${card.name} repairs ${current.name} for ${current.hp - before}.`);
    }

    if (effect.type === 'buffAllies') {
      current.board.forEach((unit) => {
        unit.attack += effect.attack;
        unit.guard += effect.guard;
        unit.maxGuard += effect.guard;
      });
      addLog(state, `${card.name} tunes allied units: +${effect.attack} strike, +${effect.guard} guard.`);
    }

    if (effect.type === 'buffNewest' && newestUnit) {
      newestUnit.attack += effect.attack;
      newestUnit.guard += effect.guard;
      newestUnit.maxGuard += effect.guard;
      addLog(state, `${card.name} empowers ${newestUnit.name}.`);
    }

    if (effect.type === 'debuffEnemies') {
      opponent.board.forEach((unit) => {
        unit.jamTurns = Math.max(unit.jamTurns, effect.turns);
        unit.attackPenalty = Math.max(unit.attackPenalty, effect.attack);
      });
      addLog(state, `${card.name} jams enemy units for -${effect.attack} strike.`);
    }

    if (effect.type === 'stunStrongest') {
      const target = strongestUnit(opponent);
      if (target) {
        target.stunTurns = Math.max(target.stunTurns, effect.turns);
        target.canAttack = false;
        addLog(state, `${card.name} suspends ${target.name}.`);
      }
    }

    if (effect.type === 'gainCharge') {
      current.charge = Math.min(maxCharge, current.charge + effect.amount);
      addLog(state, `${card.name} restores ${effect.amount} charge this turn.`);
    }

    if (effect.type === 'redrawHand') {
      redrawHand(state, current, card, effect.count ?? handSize);
    }

    if (effect.type === 'summonShard') {
      if (current.board.length < maxBoard) {
        const shard = makeShard(effect.name, effect.attack, effect.guard, effect.art);
        current.board.push(shard);
        addLog(state, `${card.name} creates ${effect.name}.`);
      } else {
        addLog(state, `${card.name} fizzles because the board is full.`);
      }
    }

    if (effect.type === 'vulnerable') {
      opponent.status.vulnerableAmount = Math.max(opponent.status.vulnerableAmount, effect.amount);
      opponent.status.vulnerableTurns = Math.max(opponent.status.vulnerableTurns, effect.turns);
      addLog(state, `${card.name} exposes ${opponent.name}'s core; units can no longer intercept attacks.`);
    }
  }
}

function checkWinner(state: GameState) {
  if (state.player.hp <= 0) state.winner = 'enemy';
  if (state.enemy.hp <= 0) state.winner = 'player';
}

function redrawHand(state: GameState, combatant: CombatantState, card: CardDefinition, count = handSize) {
  const discarded = combatant.hand.length;
  combatant.hand = drawClassHand(combatant.classId, combatant.deckCardIds, count);
  combatant.deckRefills += 1;
  addLog(
    state,
    `${card.name} burns ${discarded} card${discarded === 1 ? '' : 's'} and redraws ${combatant.hand.length}.`,
  );
}

function playCardForSide(state: GameState, side: Side, instanceId: string, replaceUnitId?: string) {
  const current = actor(state, side);
  const handCard = current.hand.find((card) => card.instanceId === instanceId);
  if (!handCard || state.winner) return;

  const card = cardById[handCard.cardId];
  if (card.cost > current.charge) return;
  const replacingUnit =
    card.kind === 'unit' && replaceUnitId
      ? current.board.find((unit) => unit.uid === replaceUnitId)
      : undefined;
  if (card.kind === 'unit' && current.board.length >= maxBoard && !replacingUnit) return;

  current.hand = current.hand.filter((candidate) => candidate.instanceId !== instanceId);
  current.charge -= card.cost;
  state.selectedAttackerId = null;

  let newestUnit: UnitInstance | undefined;
  if (card.kind === 'unit') {
    if (replacingUnit) {
      current.board = current.board.filter((unit) => unit.uid !== replacingUnit.uid);
      addLog(state, `${current.name} burns ${replacingUnit.name} to open a lane slot.`);
    }
    newestUnit = makeUnit(card);
    current.board.push(newestUnit);
    for (const effect of modifierEffects(current)) {
      if (effect.type === 'unitDeployBuff') {
        newestUnit.attack += effect.attack;
        newestUnit.guard += effect.guard;
        newestUnit.maxGuard += effect.guard;
      }
      if (effect.type === 'rushUnitShield' && newestUnit.rush) {
        current.shield += effect.amount;
        addLog(state, `${current.name}'s modifier converts velocity into ${effect.amount} shield.`);
      }
    }
    addLog(state, `${current.name} deploys ${card.name}.`);
  } else {
    addLog(state, `${current.name} triggers ${card.name}.`);
    for (const effect of modifierEffects(current)) {
      if (effect.type === 'abilityShield') {
        current.shield += effect.amount;
        addLog(state, `${current.name}'s modifier adds ${effect.amount} shield.`);
      }
    }
  }

  applyEffects(state, side, card, newestUnit);
}

export function playCard(state: GameState, instanceId: string): GameState {
  if (state.turn !== 'player' || state.winner) return state;
  const next = clone(state);
  playCardForSide(next, 'player', instanceId);
  return next;
}

export function playCardReplacingUnit(state: GameState, instanceId: string, replaceUnitId: string): GameState {
  if (state.turn !== 'player' || state.winner) return state;
  const next = clone(state);
  playCardForSide(next, 'player', instanceId, replaceUnitId);
  return next;
}

export function selectAttacker(state: GameState, unitId: string): GameState {
  if (state.turn !== 'player' || state.winner) return state;
  const unit = state.player.board.find((candidate) => candidate.uid === unitId);
  if (!unit || !unit.canAttack || unit.stunTurns > 0 || unitPower(unit) <= 0) return state;
  const next = clone(state);
  next.selectedAttackerId = state.selectedAttackerId === unitId ? null : unitId;
  return next;
}

function cleanupUnitStatuses(combatant: CombatantState) {
  combatant.board.forEach((unit) => {
    if (unit.jamTurns > 0) unit.jamTurns -= 1;
    if (unit.jamTurns <= 0) unit.attackPenalty = 0;
  });
  if (combatant.status.vulnerableTurns > 0) combatant.status.vulnerableTurns -= 1;
  if (combatant.status.vulnerableTurns <= 0) combatant.status.vulnerableAmount = 0;
}

function beginTurn(state: GameState, side: Side) {
  const current = actor(state, side);
  current.maxCharge = Math.min(maxCharge, current.maxCharge + 1);
  current.charge = current.maxCharge;
  for (const effect of modifierEffects(current)) {
    if (effect.type === 'beginTurnShield') {
      current.shield += effect.amount;
      addLog(state, `${current.name}'s modifier adds ${effect.amount} shield.`);
    }
    if (effect.type === 'beginTurnCharge') {
      current.charge = Math.min(maxCharge, current.charge + effect.amount);
      addLog(state, `${current.name}'s modifier restores ${effect.amount} charge this turn.`);
    }
    if (effect.type === 'beginTurnHeal' && current.hp < startingHp) {
      const before = current.hp;
      current.hp = Math.min(startingHp, current.hp + effect.amount);
      addLog(state, `${current.name}'s modifier regenerates ${current.hp - before} core health.`);
    }
  }
  if (side === 'enemy' && state.round === 1 && !state.secondTurnBonusApplied) {
    current.charge += 2;
    state.secondTurnBonusApplied = true;
    addLog(state, `${current.name} receives +2 charge for taking the second vector.`);
  }
  const openSlots = Math.max(0, handSize - current.hand.length);
  if (openSlots > 0) {
    current.hand = [...current.hand, ...drawClassHand(current.classId, current.deckCardIds, openSlots)];
    current.deckRefills += 1;
  }
  current.board.forEach((unit) => {
    if (unit.stunTurns > 0) {
      unit.canAttack = false;
      unit.stunTurns -= 1;
    } else {
      unit.canAttack = true;
    }
  });
  addLog(
    state,
    openSlots > 0
      ? `${current.name} refills ${openSlots} open hand slot${openSlots === 1 ? '' : 's'}.`
      : `${current.name} keeps a full hand.`,
  );
}

export function attackCore(state: GameState): GameState {
  if (state.turn !== 'player' || state.winner || !state.selectedAttackerId) return state;
  const next = clone(state);
  const attacker = next.player.board.find((unit) => unit.uid === next.selectedAttackerId);
  if (!attacker || !attacker.canAttack || !coreIsAttackable(next.enemy)) return state;
  attacker.canAttack = false;
  damageCore(next, next.enemy, unitPower(attacker), attacker.name);
  next.selectedAttackerId = null;
  return next;
}

export function attackUnit(state: GameState, targetId: string): GameState {
  if (state.turn !== 'player' || state.winner || !state.selectedAttackerId) return state;
  const next = clone(state);
  const attacker = next.player.board.find((unit) => unit.uid === next.selectedAttackerId);
  const defender = next.enemy.board.find((unit) => unit.uid === targetId);
  if (!attacker || !defender || !attacker.canAttack) return state;

  attacker.canAttack = false;
  const attackDamage = unitPower(attacker);
  const counterDamage = unitPower(defender);
  damageUnit(next, next.enemy, defender, attackDamage, attacker.name);
  const defenderSurvived = next.enemy.board.some((unit) => unit.uid === targetId);
  if (defenderSurvived && counterDamage > 0) {
    const refreshedAttacker = next.player.board.find((unit) => unit.uid === attacker.uid);
    if (refreshedAttacker) {
      damageUnit(next, next.player, refreshedAttacker, counterDamage, defender.name);
    }
  }
  next.selectedAttackerId = null;
  checkWinner(next);
  return next;
}

export function endPlayerTurn(state: GameState): GameState {
  if (state.turn !== 'player' || state.winner) return state;
  const next = clone(state);
  cleanupUnitStatuses(next.player);
  next.selectedAttackerId = null;
  next.turn = 'enemy';
  beginTurn(next, 'enemy');
  return next;
}

export function chooseEnemyCard(state: GameState) {
  const enemy = state.enemy;
  const playable = enemy.hand
    .map((handCard) => ({ handCard, def: cardById[handCard.cardId] }))
    .filter(({ def }) => def.cost <= enemy.charge)
    .filter(({ def }) => def.kind !== 'unit' || enemy.board.length < maxBoard);

  if (playable.length === 0) return undefined;

  const unitNeed = enemy.board.length < 3;
  const sorted = playable.sort((a, b) => {
    const unitBiasA = unitNeed && a.def.kind === 'unit' ? 4 : 0;
    const unitBiasB = unitNeed && b.def.kind === 'unit' ? 4 : 0;
    return b.def.cost + unitBiasB - (a.def.cost + unitBiasA);
  });
  return sorted[0].handCard.instanceId;
}

export function chooseEnemyHandCard(state: GameState): HandCard | null {
  if (state.turn !== 'enemy' || state.winner) return null;
  const instanceId = chooseEnemyCard(state);
  return instanceId ? state.enemy.hand.find((handCard) => handCard.instanceId === instanceId) ?? null : null;
}

export function playEnemyCard(state: GameState, instanceId: string): GameState {
  if (state.turn !== 'enemy' || state.winner) return state;
  const next = clone(state);
  playCardForSide(next, 'enemy', instanceId);
  return next;
}

export function enemyHasReadyAttacker(state: GameState) {
  return state.turn === 'enemy' && !state.winner && state.enemy.board.some(
    (unit) => unit.canAttack && unit.stunTurns <= 0 && unitPower(unit) > 0,
  );
}

function resolveEnemyAttack(next: GameState) {
  const active = next.enemy.board.find((unit) => unit.canAttack && unit.stunTurns <= 0 && unitPower(unit) > 0);
  if (!active) return false;
  active.canAttack = false;
  const target = coreIsAttackable(next.player) ? undefined : frontUnit(next.player);
  if (target) {
    const attackDamage = unitPower(active);
    const counterDamage = unitPower(target);
    damageUnit(next, next.player, target, attackDamage, active.name);
    const targetSurvived = next.player.board.some((unit) => unit.uid === target.uid);
    if (targetSurvived && counterDamage > 0) {
      const refreshedAttacker = next.enemy.board.find((unit) => unit.uid === active.uid);
      if (refreshedAttacker) damageUnit(next, next.enemy, refreshedAttacker, counterDamage, target.name);
    }
  } else {
    damageCore(next, next.player, unitPower(active), active.name);
  }
  return true;
}

export function runEnemyAttackStep(state: GameState): GameState {
  if (state.turn !== 'enemy' || state.winner) return state;
  const next = clone(state);
  resolveEnemyAttack(next);
  return next;
}

export function finishEnemyTurn(state: GameState): GameState {
  if (state.turn !== 'enemy' || state.winner) return state;
  const next = clone(state);
  cleanupUnitStatuses(next.enemy);
  next.turn = 'player';
  next.round += 1;
  beginTurn(next, 'player');
  return next;
}

export function runEnemyTurn(state: GameState): GameState {
  if (state.turn !== 'enemy' || state.winner) return state;
  const next = clone(state);

  for (let i = 0; i < 6; i += 1) {
    const cardId = chooseEnemyCard(next);
    if (!cardId) break;
    playCardForSide(next, 'enemy', cardId);
  }

  for (const attacker of [...next.enemy.board]) {
    if (next.winner) break;
    const active = next.enemy.board.find((unit) => unit.uid === attacker.uid);
    if (!active || !active.canAttack || active.stunTurns > 0 || unitPower(active) <= 0) continue;
    resolveEnemyAttack(next);
  }

  return next.winner ? next : finishEnemyTurn(next);
}

export function summarizeState(state: GameState) {
  return {
    id: state.id,
    round: state.round,
    turn: state.turn,
    winner: state.winner,
    selectedAttackerId: state.selectedAttackerId,
    player: summarizeCombatant(state.player),
    enemy: summarizeCombatant(state.enemy),
    latestLog: state.log.slice(0, 5),
  };
}

function summarizeCombatant(combatant: CombatantState) {
  return {
    name: combatant.name,
    classId: combatant.classId,
    hp: combatant.hp,
    shield: combatant.shield,
    charge: combatant.charge,
    maxCharge: combatant.maxCharge,
    deckSize: combatant.deckCardIds.length,
    modifiers: combatant.modifierIds,
    deckRefills: combatant.deckRefills,
    vulnerable: combatant.status,
    hand: combatant.hand.map((handCard) => cardById[handCard.cardId].name),
    handCards: combatant.hand.map((handCard) => ({
      instanceId: handCard.instanceId,
      name: cardById[handCard.cardId].name,
      kind: cardById[handCard.cardId].kind,
    })),
    coreAttackable: coreIsAttackable(combatant),
    board: combatant.board.map((unit) => ({
      uid: unit.uid,
      name: unit.name,
      strike: unitPower(unit),
      baseStrike: unit.attack,
      guard: unit.guard,
      canAttack: unit.canAttack,
      jamTurns: unit.jamTurns,
      stunTurns: unit.stunTurns,
      rarity: unit.rarity,
    })),
  };
}
