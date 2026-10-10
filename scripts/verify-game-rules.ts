import { cards, defaultDeckForClass } from '../src/game/catalog';
import {
  attackCore,
  coreIsAttackable,
  createGame,
  endPlayerTurn,
  playCard,
  playCardReplacingUnit,
  runEnemyTurn,
  summarizeState,
} from '../src/game/engine';
import type { GameState, UnitInstance } from '../src/game/types';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function unit(uid: string, attack: number, guard: number, canAttack: boolean): UnitInstance {
  return {
    uid,
    cardId: `test-${uid}`,
    name: uid,
    art: '',
    attack,
    guard,
    maxGuard: guard,
    canAttack,
    rush: false,
    jamTurns: 0,
    attackPenalty: 0,
    stunTurns: 0,
    tags: ['unit'],
    rarity: 'standard',
  };
}

function enemyAttackState(exposed: boolean): GameState {
  const state = createGame('starforged', 'broodmind', 'Player', 'Enemy');
  state.turn = 'enemy';
  state.enemy.hand = [];
  state.enemy.charge = 0;
  state.enemy.board = [unit('enemy-attacker', 3, 8, true)];
  state.player.board = [unit('player-blocker', 2, 10, false)];
  if (exposed) {
    state.player.status.vulnerableAmount = 1;
    state.player.status.vulnerableTurns = 1;
  }
  return state;
}

const guardedResult = runEnemyTurn(enemyAttackState(false));
assert(guardedResult.player.hp === 30, 'Enemy attacker bypassed a defending unit while the core was guarded.');
assert(guardedResult.player.board[0]?.guard === 7, 'Defending unit did not intercept enemy attack damage.');

const exposedResult = runEnemyTurn(enemyAttackState(true));
assert(exposedResult.player.hp === 26, 'Exposed core did not receive attack damage plus exposure breach.');
assert(exposedResult.player.board[0]?.guard === 10, 'Exposed-core attack incorrectly damaged the defending unit.');

const playerGuardState = createGame('corsair', 'broodmind', 'Player', 'Enemy');
playerGuardState.player.board = [unit('player-attacker', 3, 5, true)];
playerGuardState.enemy.board = [unit('enemy-blocker', 2, 6, false)];
playerGuardState.selectedAttackerId = 'player-attacker';
assert(!coreIsAttackable(playerGuardState.enemy), 'Core with defending units should be guarded.');
const blockedPlayerAttack = attackCore(playerGuardState);
assert(blockedPlayerAttack.enemy.hp === 30, 'Player bypassed an enemy unit guard without exposure.');
assert(blockedPlayerAttack.player.board[0].canAttack, 'Blocked core attack incorrectly spent the attacker.');

playerGuardState.enemy.status.vulnerableAmount = 1;
playerGuardState.enemy.status.vulnerableTurns = 1;
assert(coreIsAttackable(playerGuardState.enemy), 'Exposed core should be attackable through units.');
const exposedPlayerAttack = attackCore(playerGuardState);
assert(exposedPlayerAttack.enemy.hp === 26, 'Player attack did not bypass units against an exposed core.');
assert(exposedPlayerAttack.enemy.board[0].guard === 6, 'Bypass attack incorrectly damaged the enemy blocker.');

const refillState = createGame('starforged', 'broodmind', 'Player', 'Enemy');
const retainedCards = refillState.player.hand.slice(0, 4);
const retainedIds = new Set(retainedCards.map((card) => card.instanceId));
refillState.player.hand = retainedCards;
const afterEnemyTurn = runEnemyTurn(endPlayerTurn(refillState));
assert(afterEnemyTurn.player.hand.length === 7, 'Open hand slot was not refilled to seven cards.');
for (const instanceId of retainedIds) {
  assert(
    afterEnemyTurn.player.hand.some((card) => card.instanceId === instanceId),
    `Unused card ${instanceId} was replaced during turn refill.`,
  );
}
const secondPlayerRelief = endPlayerTurn(createGame('starforged', 'broodmind', 'Player', 'Enemy'));
assert(secondPlayerRelief.enemy.maxCharge === 3, 'Second player first turn should still advance max charge normally.');
assert(secondPlayerRelief.enemy.charge === 5, 'Second player did not receive +2 first-turn charge relief.');
assert(secondPlayerRelief.secondTurnBonusApplied === true, 'Second-player charge relief was not marked as applied.');

const regenerationState = createGame('broodmind', 'starforged', 'Player', 'Enemy', undefined, undefined, 7, ['mitochondrial-starbloom']);
regenerationState.player.hp = 24;
regenerationState.enemy.hand = [];
regenerationState.enemy.board = [];
const regenerated = runEnemyTurn(endPlayerTurn(regenerationState));
assert(regenerated.player.hp === 25, 'Mitochondrial Starbloom did not regenerate one core health at turn start.');

assert(cards.every((card) => card.kind === 'unit' || card.kind === 'ability'), 'Catalog has an unclear card kind.');
for (const classId of ['starforged', 'broodmind', 'corsair'] as const) {
  assert(defaultDeckForClass(classId).length === 24, `${classId} default deck is not 24 cards.`);
  const classRewards = cards.filter((card) => card.classId === classId && card.rarity !== 'standard');
  assert(classRewards.filter((card) => card.rarity === 'rare').length === 17, `${classId} does not have seventeen Rare cards.`);
  assert(classRewards.filter((card) => card.rarity === 'legendary').length === 13, `${classId} does not have thirteen Legendary cards.`);
  assert(classRewards.filter((card) => card.rarity === 'exotic').length === 7, `${classId} does not have seven Exotic cards.`);
}
const summary = summarizeState(afterEnemyTurn);
assert(summary.player.handCards.every((card) => card.kind === 'unit' || card.kind === 'ability'), 'Text state omits card kinds.');

const redrawState = createGame('starforged', 'broodmind', 'Player', 'Enemy', [
  'starlit-reweave',
  'nova-apprentice',
  'gravity-lance',
]);
redrawState.player.charge = 8;
redrawState.player.hand = [
  { instanceId: 'redraw-card', cardId: 'starlit-reweave' },
  { instanceId: 'burn-1', cardId: 'nova-apprentice' },
  { instanceId: 'burn-2', cardId: 'gravity-lance' },
];
const redrawn = playCard(redrawState, 'redraw-card');
assert(redrawn.player.hand.length === 7, 'Redraw card did not refill the hand to seven cards.');
assert(!redrawn.player.hand.some((card) => card.instanceId === 'burn-1' || card.instanceId === 'burn-2'), 'Redraw card retained burned hand cards.');
assert(redrawn.player.charge === 6, 'Redraw card did not spend its charge cost.');

const overchargeState = createGame('corsair', 'broodmind', 'Player', 'Enemy', ['slipstream-feint']);
overchargeState.player.maxCharge = 8;
overchargeState.player.charge = 9;
overchargeState.player.hand = [{ instanceId: 'slipstream', cardId: 'slipstream-feint' }];
const overcharged = playCard(overchargeState, 'slipstream');
assert(overcharged.player.charge === 9, 'Charge-gain effects should not clamp temporary overcharge to max charge.');

const replacementState = createGame('corsair', 'broodmind', 'Player', 'Enemy', ['blade-comet']);
replacementState.player.charge = 8;
replacementState.player.hand = [{ instanceId: 'blade', cardId: 'blade-comet' }];
replacementState.player.board = [
  unit('slot-1', 1, 1, false),
  unit('slot-2', 1, 1, false),
  unit('slot-3', 1, 1, false),
  unit('slot-4', 1, 1, false),
  unit('slot-5', 1, 1, false),
];
const blockedReplacement = playCard(replacementState, 'blade');
assert(blockedReplacement.player.board.every((boardUnit) => boardUnit.cardId !== 'blade-comet'), 'Full lane deployment worked without selecting a replacement.');
const replaced = playCardReplacingUnit(replacementState, 'blade', 'slot-3');
assert(replaced.player.board.length === 5, 'Full lane replacement changed the lane size.');
assert(!replaced.player.board.some((boardUnit) => boardUnit.uid === 'slot-3'), 'Selected replacement unit was not removed.');
assert(replaced.player.board.some((boardUnit) => boardUnit.cardId === 'blade-comet'), 'Replacement unit was not deployed.');

console.log(
  JSON.stringify(
    {
      ok: true,
      guardedCoreHp: guardedResult.player.hp,
      blockerGuardAfterIntercept: guardedResult.player.board[0]?.guard,
      exposedCoreHp: exposedResult.player.hp,
      retainedCards: retainedIds.size,
      refilledHandSize: afterEnemyTurn.player.hand.length,
      secondPlayerCharge: secondPlayerRelief.enemy.charge,
      starbloomHpAfterRegen: regenerated.player.hp,
      cardKinds: [...new Set(cards.map((card) => card.kind))],
      redrawnHandSize: redrawn.player.hand.length,
      overchargedCharge: overcharged.player.charge,
      replacementBoardSize: replaced.player.board.length,
    },
    null,
    2,
  ),
);
