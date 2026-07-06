import fs from 'node:fs';

export const classIds = ['starforged', 'broodmind', 'corsair'];

export const rewardCards = JSON.parse(
  fs.readFileSync(new URL('../data/reward-cards.json', import.meta.url), 'utf8'),
);

export const rewardCardById = Object.fromEntries(rewardCards.map((card) => [card.id, card]));

export const rewardCardsByClass = Object.fromEntries(
  classIds.map((classId) => [classId, rewardCards.filter((card) => card.classId === classId)]),
);

export const defaultDecks = {
  starforged: [
    'nova-apprentice',
    'nova-apprentice',
    'nova-apprentice',
    'gravity-lance',
    'gravity-lance',
    'gravity-lance',
    'aegis-bloom',
    'aegis-bloom',
    'aegis-bloom',
    'prism-regent',
    'prism-regent',
    'chrono-suture',
    'chrono-suture',
    'stellar-choir',
  ],
  broodmind: [
    'spore-relay',
    'spore-relay',
    'spore-relay',
    'spore-relay',
    'husk-vanguard',
    'husk-vanguard',
    'husk-vanguard',
    'neural-fog',
    'neural-fog',
    'neural-fog',
    'brood-bloom',
    'brood-bloom',
    'synapse-matriarch',
    'synapse-matriarch',
    'void-parasite',
  ],
  corsair: [
    'ion-runner',
    'ion-runner',
    'ion-runner',
    'ion-runner',
    'arc-saboteur',
    'arc-saboteur',
    'arc-saboteur',
    'slipstream-feint',
    'slipstream-feint',
    'slipstream-feint',
    'plasma-duel',
    'plasma-duel',
    'overclock-wing',
    'overclock-wing',
    'blade-comet',
  ],
};

export const cardClassById = Object.fromEntries(
  [
    ...Object.entries(defaultDecks).flatMap(([classId, cardIds]) =>
      [...new Set(cardIds)].map((cardId) => [cardId, classId]),
    ),
    ...rewardCards.map((card) => [card.id, card.classId]),
  ],
);

export const questDefinitions = [
  {
    id: 'field-calibration',
    name: 'Field Calibration',
    description: 'Complete one match with this class.',
    difficulty: 'easy',
    metric: 'matches',
    goal: 1,
    rewardRankPoints: 30,
    rewardsByClass: {
      starforged: [{ cardId: 'solar-warden', quantity: 1 }],
      broodmind: [{ cardId: 'mycelial-scout', quantity: 1 }],
      corsair: [{ cardId: 'flux-skirmisher', quantity: 1 }],
    },
  },
  {
    id: 'tactical-chain',
    name: 'Tactical Chain',
    description: 'Win two matches with this class.',
    difficulty: 'medium',
    metric: 'wins',
    goal: 2,
    rewardRankPoints: 55,
    rewardsByClass: {
      starforged: [
        { cardId: 'halo-interdict', quantity: 1 },
        { cardId: 'prism-bastion', quantity: 1 },
      ],
      broodmind: [
        { cardId: 'mutagen-mist', quantity: 1 },
        { cardId: 'spore-surge', quantity: 1 },
      ],
      corsair: [
        { cardId: 'capacitor-gambit', quantity: 1 },
        { cardId: 'vector-ambush', quantity: 1 },
      ],
    },
  },
  {
    id: 'rift-dominance',
    name: 'Rift Dominance',
    description: 'Win four matches with this class.',
    difficulty: 'hard',
    metric: 'wins',
    goal: 4,
    rewardRankPoints: 90,
    rewardsByClass: {
      starforged: [{ cardId: 'sunvault-archon', quantity: 1 }],
      broodmind: [{ cardId: 'worldseed-matron', quantity: 1 }],
      corsair: [{ cardId: 'voidwake-captain', quantity: 1 }],
    },
  },
  {
    id: 'apex-signal',
    name: 'Apex Signal',
    description: 'Win eight matches with this class.',
    difficulty: 'apex',
    metric: 'wins',
    goal: 8,
    rewardRankPoints: 150,
    rewardsByClass: {
      starforged: [
        { cardId: 'meridian-collapse', quantity: 1 },
        { cardId: 'helios-paragon', quantity: 1 },
      ],
      broodmind: [
        { cardId: 'extinction-chorus', quantity: 1 },
        { cardId: 'progenitor-nexus', quantity: 1 },
      ],
      corsair: [
        { cardId: 'dead-reckoning', quantity: 1 },
        { cardId: 'starbreaker-ace', quantity: 1 },
      ],
    },
  },
];
