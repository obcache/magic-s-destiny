import rewardCardData from '../../data/reward-cards.json';
import modifierData from '../../data/vector-modifiers.json';
import type { CardDefinition, CardEffect, ClassDefinition, ClassId, ModifierDefinition } from './types';

const assetUrl = (path: string) => {
  const relative = `${import.meta.env?.BASE_URL ?? './'}${path}`;
  return typeof document === 'undefined' ? relative : new URL(relative, document.baseURI).href;
};

const art = {
  arena: assetUrl('assets/art/cosmic-arena.png'),
  starforged: assetUrl('assets/art/starforged-arcanist.png'),
  broodmind: assetUrl('assets/art/nebula-broodmind.png'),
  corsair: assetUrl('assets/art/ion-corsair.png'),
  gravity: assetUrl('assets/art/gravity-lance.png'),
  aegis: assetUrl('assets/art/aegis-bloom.png'),
  spore: assetUrl('assets/art/spore-relay.png'),
  runner: assetUrl('assets/art/ion-runner.png'),
  redraw: assetUrl('assets/art/hand-redraw.svg'),
};

export const arenaArt = art.arena;
export const defaultGuestAvatar = art.corsair;

const standardCards: Array<Omit<CardDefinition, 'rarity'>> = [
  {
    id: 'nova-apprentice',
    classId: 'starforged',
    name: 'Nova Apprentice',
    kind: 'unit',
    cost: 2,
    attack: 2,
    guard: 3,
    art: art.starforged,
    role: 'stabilizer',
    tags: ['unit', 'shield'],
    text: 'Deploy: add 1 shield to your core.',
    effects: [{ type: 'shield', target: 'ownCore', amount: 1 }],
  },
  {
    id: 'gravity-lance',
    classId: 'starforged',
    name: 'Gravity Lance',
    kind: 'ability',
    cost: 3,
    art: art.gravity,
    role: 'removal',
    tags: ['ability', 'strike'],
    text: 'Deal 4 breach to the front enemy unit, or the core if no unit stands.',
    effects: [{ type: 'damage', target: 'enemyFront', amount: 4 }],
  },
  {
    id: 'aegis-bloom',
    classId: 'starforged',
    name: 'Aegis Bloom',
    kind: 'ability',
    cost: 2,
    art: art.aegis,
    role: 'defense',
    tags: ['ability', 'shield'],
    text: 'Add 5 shield to your core.',
    effects: [{ type: 'shield', target: 'ownCore', amount: 5 }],
  },
  {
    id: 'prism-regent',
    classId: 'starforged',
    name: 'Prism Regent',
    kind: 'unit',
    cost: 4,
    attack: 3,
    guard: 5,
    art: art.starforged,
    role: 'board buff',
    tags: ['unit', 'buff'],
    text: 'Deploy: your units gain +1 strike and +1 guard.',
    effects: [{ type: 'buffAllies', attack: 1, guard: 1 }],
  },
  {
    id: 'chrono-suture',
    classId: 'starforged',
    name: 'Chrono Suture',
    kind: 'ability',
    cost: 3,
    art: art.aegis,
    role: 'tempo heal',
    tags: ['ability', 'control'],
    text: 'Repair 3 core health and suspend the strongest enemy unit.',
    effects: [
      { type: 'heal', amount: 3 },
      { type: 'stunStrongest', turns: 1 },
    ],
  },
  {
    id: 'stellar-choir',
    classId: 'starforged',
    name: 'Stellar Choir',
    kind: 'ability',
    cost: 5,
    art: art.gravity,
    role: 'finisher',
    tags: ['ability', 'buff'],
    text: 'Your units gain +2 strike and +1 guard. Expose the enemy core so attacks bypass units.',
    effects: [
      { type: 'buffAllies', attack: 2, guard: 1 },
      { type: 'vulnerable', amount: 1, turns: 1 },
    ],
  },
  {
    id: 'lattice-prayer',
    classId: 'starforged',
    name: 'Lattice Prayer',
    kind: 'ability',
    cost: 3,
    art: art.aegis,
    role: 'song prayer',
    tags: ['ability', 'song', 'shield', 'buff'],
    text: 'Sing the Lattice: add 3 shield and allied units gain +1 strike and +2 guard.',
    effects: [
      { type: 'shield', target: 'ownCore', amount: 3 },
      { type: 'buffAllies', attack: 1, guard: 2 },
    ],
  },
  {
    id: 'starlit-reweave',
    classId: 'starforged',
    name: 'Starlit Reweave',
    kind: 'ability',
    cost: 2,
    art: art.redraw,
    role: 'hand reset',
    tags: ['ability', 'redraw'],
    text: 'Burn your hand and redraw seven cards from your active deck.',
    effects: [{ type: 'redrawHand' }],
  },
  {
    id: 'spore-relay',
    classId: 'broodmind',
    name: 'Spore Relay',
    kind: 'unit',
    cost: 1,
    attack: 1,
    guard: 2,
    art: art.spore,
    role: 'engine',
    tags: ['unit', 'charge'],
    text: 'Deploy: gain 1 charge this turn.',
    effects: [{ type: 'gainCharge', amount: 1 }],
  },
  {
    id: 'husk-vanguard',
    classId: 'broodmind',
    name: 'Husk Vanguard',
    kind: 'unit',
    cost: 2,
    attack: 3,
    guard: 1,
    art: art.broodmind,
    role: 'pressure',
    tags: ['unit', 'swarm'],
    text: 'A low-guard attacker built for early pressure.',
    effects: [],
  },
  {
    id: 'neural-fog',
    classId: 'broodmind',
    name: 'Neural Fog',
    kind: 'ability',
    cost: 2,
    art: art.spore,
    role: 'debuff',
    tags: ['ability', 'debuff'],
    text: 'Enemy units lose 2 strike on their next attack. Add 2 shield.',
    effects: [
      { type: 'debuffEnemies', attack: 2, turns: 1 },
      { type: 'shield', target: 'ownCore', amount: 2 },
    ],
  },
  {
    id: 'brood-bloom',
    classId: 'broodmind',
    name: 'Brood Bloom',
    kind: 'ability',
    cost: 3,
    art: art.spore,
    role: 'swarm',
    tags: ['ability', 'summon'],
    text: 'Create two 1 strike, 1 guard Spore Shards.',
    effects: [
      { type: 'summonShard', name: 'Spore Shard', attack: 1, guard: 1, art: art.spore },
      { type: 'summonShard', name: 'Spore Shard', attack: 1, guard: 1, art: art.spore },
    ],
  },
  {
    id: 'synapse-matriarch',
    classId: 'broodmind',
    name: 'Synapse Matriarch',
    kind: 'unit',
    cost: 4,
    attack: 2,
    guard: 6,
    art: art.broodmind,
    role: 'anchor',
    tags: ['unit', 'buff'],
    text: 'Deploy: allied units gain +1 strike and +1 guard.',
    effects: [{ type: 'buffAllies', attack: 1, guard: 1 }],
  },
  {
    id: 'void-parasite',
    classId: 'broodmind',
    name: 'Void Parasite',
    kind: 'ability',
    cost: 4,
    art: art.spore,
    role: 'drain',
    tags: ['ability', 'drain'],
    text: 'Deal 3 breach to the strongest enemy unit and repair 3 core health.',
    effects: [
      { type: 'damage', target: 'strongestEnemy', amount: 3 },
      { type: 'heal', amount: 3 },
    ],
  },
  {
    id: 'spore-prayer',
    classId: 'broodmind',
    name: 'Spore Prayer',
    kind: 'ability',
    cost: 3,
    art: art.spore,
    role: 'song prayer',
    tags: ['ability', 'song', 'swarm', 'shield', 'debuff'],
    text: 'Hum the brood hymn: create a Spore Shard, add 3 shield, and enemy units lose 1 strike next attack.',
    effects: [
      { type: 'summonShard', name: 'Spore Shard', attack: 1, guard: 1, art: art.spore },
      { type: 'shield', target: 'ownCore', amount: 3 },
      { type: 'debuffEnemies', attack: 1, turns: 1 },
    ],
  },
  {
    id: 'synaptic-molt',
    classId: 'broodmind',
    name: 'Synaptic Molt',
    kind: 'ability',
    cost: 2,
    art: art.redraw,
    role: 'hand reset',
    tags: ['ability', 'redraw'],
    text: 'Burn your hand and redraw seven cards from your active deck.',
    effects: [{ type: 'redrawHand' }],
  },
  {
    id: 'ion-runner',
    classId: 'corsair',
    name: 'Ion Runner',
    kind: 'unit',
    cost: 1,
    attack: 2,
    guard: 1,
    rush: true,
    art: art.runner,
    role: 'tempo',
    tags: ['unit', 'rush'],
    text: 'Can attack the turn it deploys.',
    effects: [],
  },
  {
    id: 'arc-saboteur',
    classId: 'corsair',
    name: 'Arc Saboteur',
    kind: 'unit',
    cost: 2,
    attack: 2,
    guard: 2,
    art: art.corsair,
    role: 'expose',
    tags: ['unit', 'expose'],
    text: 'Deploy: expose the enemy core; attacks bypass units and deal +1 breach this round.',
    effects: [{ type: 'vulnerable', amount: 1, turns: 1 }],
  },
  {
    id: 'slipstream-feint',
    classId: 'corsair',
    name: 'Slipstream Feint',
    kind: 'ability',
    cost: 2,
    art: art.runner,
    role: 'tempo defense',
    tags: ['ability', 'charge'],
    text: 'Gain 2 charge this turn and add 2 shield.',
    effects: [
      { type: 'gainCharge', amount: 2 },
      { type: 'shield', target: 'ownCore', amount: 2 },
    ],
  },
  {
    id: 'plasma-duel',
    classId: 'corsair',
    name: 'Plasma Duel',
    kind: 'ability',
    cost: 3,
    art: art.gravity,
    role: 'removal',
    tags: ['ability', 'strike'],
    text: 'Deal 5 breach to the strongest enemy unit.',
    effects: [{ type: 'damage', target: 'strongestEnemy', amount: 5 }],
  },
  {
    id: 'overclock-wing',
    classId: 'corsair',
    name: 'Overclock Wing',
    kind: 'ability',
    cost: 3,
    art: art.runner,
    role: 'burst',
    tags: ['ability', 'buff'],
    text: 'Your units gain +2 strike this round and +1 guard.',
    effects: [{ type: 'buffAllies', attack: 2, guard: 1 }],
  },
  {
    id: 'blackout-reroute',
    classId: 'corsair',
    name: 'Blackout Reroute',
    kind: 'ability',
    cost: 2,
    art: art.redraw,
    role: 'hand reset',
    tags: ['ability', 'redraw'],
    text: 'Burn your hand and redraw seven cards from your active deck.',
    effects: [{ type: 'redrawHand' }],
  },
  {
    id: 'blade-comet',
    classId: 'corsair',
    name: 'Blade Comet',
    kind: 'unit',
    cost: 5,
    attack: 5,
    guard: 3,
    rush: true,
    art: art.corsair,
    role: 'finisher',
    tags: ['unit', 'rush'],
    text: 'Can attack the turn it deploys.',
    effects: [],
  },
  {
    id: 'redline-prayer',
    classId: 'corsair',
    name: 'Redline Prayer',
    kind: 'ability',
    cost: 3,
    art: art.runner,
    role: 'song prayer',
    tags: ['ability', 'song', 'charge', 'expose'],
    text: 'Beat the redline: gain 2 charge this turn and expose the enemy core for +1 breach.',
    effects: [
      { type: 'gainCharge', amount: 2 },
      { type: 'vulnerable', amount: 1, turns: 1 },
    ],
  },
];

type SummonEffect = Extract<CardEffect, { type: 'summonShard' }>;
type RewardEffect = Exclude<CardEffect, SummonEffect> | (Omit<SummonEffect, 'art'> & { artKey: keyof typeof art });
type RewardCardRecord = Omit<CardDefinition, 'art' | 'effects'> & {
  artKey: keyof typeof art;
  art?: string;
  effects: RewardEffect[];
};

export const rewardCards: CardDefinition[] = (rewardCardData as RewardCardRecord[]).map(
  ({ artKey, effects, ...card }) => ({
    ...card,
    art: assetUrl(card.art ?? `assets/art/rewards/${card.id}.webp`),
    effects: effects.map((effect) => {
      if (effect.type !== 'summonShard') return effect;
      const { artKey: summonArtKey, ...summonEffect } = effect;
      return { ...summonEffect, art: art[summonArtKey] };
    }) as CardEffect[],
  }),
);

type ModifierRecord = Omit<ModifierDefinition, 'art'> & { art: string };

export const modifiers: ModifierDefinition[] = (modifierData as ModifierRecord[]).map((modifier) => ({
  ...modifier,
  art: assetUrl(modifier.art),
}));

export const modifierById = Object.fromEntries(modifiers.map((modifier) => [modifier.id, modifier])) as Record<string, ModifierDefinition>;

export const cards: CardDefinition[] = [
  ...standardCards.map((card) => ({ ...card, rarity: 'standard' as const })),
  ...rewardCards,
];

export const cardById = Object.fromEntries(cards.map((card) => [card.id, card])) as Record<string, CardDefinition>;

export const classes: ClassDefinition[] = [
  {
    id: 'starforged',
    name: 'Starforged Arcanist',
    subtitle: 'Midrange shieldcraft',
    portrait: art.starforged,
    accent: '#6ee7ff',
    strategy:
      'Build a resilient board, shield the core, then convert a stable position into buffed unit attacks.',
    strengths: ['Core shields', 'board buffs', 'tempo repair'],
    pool: [
      { cardId: 'nova-apprentice', count: 4 },
      { cardId: 'gravity-lance', count: 4 },
      { cardId: 'aegis-bloom', count: 4 },
      { cardId: 'prism-regent', count: 3 },
      { cardId: 'chrono-suture', count: 3 },
      { cardId: 'stellar-choir', count: 2 },
      { cardId: 'lattice-prayer', count: 3 },
      { cardId: 'starlit-reweave', count: 1 },
    ],
  },
  {
    id: 'broodmind',
    name: 'Nebula Broodmind',
    subtitle: 'Swarm control',
    portrait: art.broodmind,
    accent: '#9aff83',
    strategy:
      'Flood the board with small bodies, weaken incoming attacks, and win through layered value.',
    strengths: ['Swarm units', 'enemy debuffs', 'core repair'],
    pool: [
      { cardId: 'spore-relay', count: 4 },
      { cardId: 'husk-vanguard', count: 4 },
      { cardId: 'neural-fog', count: 4 },
      { cardId: 'brood-bloom', count: 3 },
      { cardId: 'synapse-matriarch', count: 3 },
      { cardId: 'void-parasite', count: 2 },
      { cardId: 'spore-prayer', count: 3 },
      { cardId: 'synaptic-molt', count: 1 },
    ],
  },
  {
    id: 'corsair',
    name: 'Ion Corsair',
    subtitle: 'Tempo burst',
    portrait: art.corsair,
    accent: '#ff9a4d',
    strategy:
      'Spend charge efficiently, attack early with rush units, and expose the enemy core for burst turns.',
    strengths: ['Fast attackers', 'charge spikes', 'single-target removal'],
    pool: [
      { cardId: 'ion-runner', count: 4 },
      { cardId: 'arc-saboteur', count: 4 },
      { cardId: 'slipstream-feint', count: 4 },
      { cardId: 'plasma-duel', count: 3 },
      { cardId: 'overclock-wing', count: 3 },
      { cardId: 'blade-comet', count: 2 },
      { cardId: 'redline-prayer', count: 3 },
      { cardId: 'blackout-reroute', count: 1 },
    ],
  },
];

export const classById = Object.fromEntries(classes.map((classDef) => [classDef.id, classDef])) as Record<
  ClassId,
  ClassDefinition
>;

export function defaultDeckForClass(classId: ClassId) {
  return classById[classId].pool.flatMap((entry) => Array.from({ length: entry.count }, () => entry.cardId));
}
