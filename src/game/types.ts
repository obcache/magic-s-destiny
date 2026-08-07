export type ClassId = 'starforged' | 'broodmind' | 'corsair';
export type Side = 'player' | 'enemy';
export type CardKind = 'unit' | 'ability';
export type CardRarity = 'standard' | 'rare' | 'legendary' | 'exotic';
export type ModifierKind = 'study' | 'gene-mod' | 'artifact';

export interface PoolEntry {
  cardId: string;
  count: number;
}

export interface ClassDefinition {
  id: ClassId;
  name: string;
  subtitle: string;
  portrait: string;
  accent: string;
  strategy: string;
  strengths: string[];
  pool: PoolEntry[];
}

export interface CardDefinition {
  id: string;
  classId: ClassId;
  name: string;
  kind: CardKind;
  rarity: CardRarity;
  cost: number;
  art: string;
  role: string;
  tags: string[];
  text: string;
  attack?: number;
  guard?: number;
  rush?: boolean;
  effects: CardEffect[];
}

export interface ModifierDefinition {
  id: string;
  classId: ClassId;
  kind: ModifierKind;
  name: string;
  rarity: Exclude<CardRarity, 'standard'>;
  art: string;
  role: string;
  tags: string[];
  text: string;
  effects: ModifierEffect[];
}

export type CardEffect =
  | { type: 'damage'; amount: number; target: 'enemyCore' | 'enemyFront' | 'strongestEnemy' }
  | { type: 'shield'; amount: number; target: 'ownCore' | 'alliedBoard' }
  | { type: 'heal'; amount: number }
  | { type: 'buffAllies'; attack: number; guard: number }
  | { type: 'buffNewest'; attack: number; guard: number }
  | { type: 'debuffEnemies'; attack: number; turns: number }
  | { type: 'stunStrongest'; turns: number }
  | { type: 'gainCharge'; amount: number }
  | { type: 'redrawHand'; count?: number }
  | { type: 'summonShard'; name: string; attack: number; guard: number; art: string }
  | { type: 'vulnerable'; amount: number; turns: number };

export type ModifierEffect =
  | { type: 'startShield'; amount: number }
  | { type: 'startCharge'; amount: number }
  | { type: 'beginTurnShield'; amount: number }
  | { type: 'beginTurnCharge'; amount: number }
  | { type: 'beginTurnHeal'; amount: number }
  | { type: 'unitDeployBuff'; attack: number; guard: number }
  | { type: 'abilityShield'; amount: number }
  | { type: 'rushUnitShield'; amount: number };

export interface HandCard {
  instanceId: string;
  cardId: string;
}

export interface UnitInstance {
  uid: string;
  cardId: string;
  name: string;
  art: string;
  attack: number;
  guard: number;
  maxGuard: number;
  canAttack: boolean;
  rush: boolean;
  jamTurns: number;
  attackPenalty: number;
  stunTurns: number;
  tags: string[];
  rarity: CardRarity;
}

export interface CombatantState {
  side: Side;
  name: string;
  classId: ClassId;
  hp: number;
  shield: number;
  charge: number;
  maxCharge: number;
  deckCardIds: string[];
  modifierIds: string[];
  hand: HandCard[];
  board: UnitInstance[];
  deckRefills: number;
  status: {
    vulnerableAmount: number;
    vulnerableTurns: number;
  };
}

export interface GameState {
  id: string;
  turn: Side;
  round: number;
  player: CombatantState;
  enemy: CombatantState;
  selectedAttackerId: string | null;
  winner: Side | null;
  log: string[];
  secondTurnBonusApplied?: boolean;
}
