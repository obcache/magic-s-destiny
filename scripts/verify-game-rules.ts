import { cards } from '../src/game/catalog';
import {
  attackCore,
  coreIsAttackable,
  createGame,
  endPlayerTurn,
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
assert(afterEnemyTurn.player.hand.length === 5, 'Open hand slot was not refilled to five cards.');
for (const instanceId of retainedIds) {
  assert(
    afterEnemyTurn.player.hand.some((card) => card.instanceId === instanceId),
    `Unused card ${instanceId} was replaced during turn refill.`,
  );
}

assert(cards.every((card) => card.kind === 'unit' || card.kind === 'ability'), 'Catalog has an unclear card kind.');
for (const classId of ['starforged', 'broodmind', 'corsair'] as const) {
  const classRewards = cards.filter((card) => card.classId === classId && card.rarity !== 'standard');
  assert(classRewards.filter((card) => card.rarity === 'rare').length === 8, `${classId} does not have eight Rare cards.`);
  assert(classRewards.filter((card) => card.rarity === 'legendary').length === 6, `${classId} does not have six Legendary cards.`);
  assert(classRewards.filter((card) => card.rarity === 'exotic').length === 4, `${classId} does not have four Exotic cards.`);
}
const summary = summarizeState(afterEnemyTurn);
assert(summary.player.handCards.every((card) => card.kind === 'unit' || card.kind === 'ability'), 'Text state omits card kinds.');

console.log(
  JSON.stringify(
    {
      ok: true,
      guardedCoreHp: guardedResult.player.hp,
      blockerGuardAfterIntercept: guardedResult.player.board[0]?.guard,
      exposedCoreHp: exposedResult.player.hp,
      retainedCards: retainedIds.size,
      refilledHandSize: afterEnemyTurn.player.hand.length,
      cardKinds: [...new Set(cards.map((card) => card.kind))],
    },
    null,
    2,
  ),
);
