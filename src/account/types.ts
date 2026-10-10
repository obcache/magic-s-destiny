import type { ClassId } from '../game/types';

export interface AccountUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: string;
  status: string;
  avatarUrl: string | null;
  authProviders: string[];
  createdAt: string;
  lastClassId: ClassId | null;
}

export interface RankProgress {
  tier: string;
  points: number;
  level: number;
  nextTierAt: number | null;
}

export interface InventoryItem {
  cardId: string;
  itemType?: 'card' | 'modifier';
  quantity: number;
  source: string;
  acquiredAt: string;
}

export interface PlayerDeck {
  id: string;
  name: string;
  classId: ClassId;
  cardIds: string[];
  modifierIds: string[];
  updatedAt?: string;
}

export interface OwnedAsset {
  assetId: string;
  assetType: 'emblem' | 'deck' | 'background' | 'graphic_fragment' | 'subscription' | 'cosmetic' | string;
  slug: string;
  name: string;
  classId: ClassId | null;
  sourceRef: string | null;
  source: string;
  grantedAt: string;
  expiresAt: string | null;
  metadata: Record<string, unknown>;
}

export interface ClassDecks {
  default: PlayerDeck;
  custom: PlayerDeck | null;
  customDecks: PlayerDeck[];
  equippedDeckId: string;
}

export interface PlayerQuest {
  id: string;
  classId: ClassId;
  name: string;
  description: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'apex';
  metric: string;
  goal: number;
  progress: number;
  claimed: boolean;
  complete: boolean;
  rewards: Array<{
    cardId: string;
    itemType?: 'card' | 'modifier';
    quantity: number;
    rarity: 'rare' | 'legendary' | 'exotic';
  }>;
  rewardRankPoints: number;
}

export interface AccountProfile {
  user: AccountUser;
  rank: RankProgress;
  stats: {
    matchesPlayed: number;
    wins: number;
    losses: number;
  };
  skill: {
    pve: SkillRating;
    pvp: SkillRating;
  };
  inventory: InventoryItem[];
  entitlements: OwnedAsset[];
  decks: Record<ClassId, ClassDecks>;
  quests: PlayerQuest[];
  settings: UserSettings;
}

export interface UserSettings {
  helpMode: boolean;
  autoEndTurn: boolean;
  opponentPlaySpeed: number;
}

export interface SkillRating {
  rating: number;
  matches: number;
  wins: number;
  losses: number;
}

export interface LeaderboardRow {
  rank: number;
  displayName: string;
  scope: string;
  classId: ClassId | 'global';
  rankPoints: number;
  matchesPlayed: number;
  wins: number;
  losses: number;
  pve: SkillRating;
  pvp: SkillRating;
  updatedAt: string;
}

export interface LeaderboardResponse {
  metric: 'xp' | 'pve' | 'pvp';
  classId: ClassId | 'global';
  rows: LeaderboardRow[];
}

export interface AdminRole {
  id: string;
  name: string;
  canAdmin: boolean;
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  rankPoints: number;
  matchesPlayed: number;
  wins: number;
  losses: number;
  skill: {
    pve: SkillRating;
    pvp: SkillRating;
  };
  inventoryCount: number;
  deckCount: number;
}

export interface AdminUsersResponse {
  roles: AdminRole[];
  users: AdminUser[];
}

export interface AdminUserResponse {
  roles: AdminRole[];
  user: AdminUser;
}

export interface MatchRewardResult {
  duplicate: boolean;
  dropAwarded: boolean;
  dropReason: string;
  drop: { cardId: string; itemType?: 'card' | 'modifier'; quantity: number; rarity: 'rare' | 'legendary' | 'exotic' } | null;
  rankPoints: number;
  completedQuestIds: string[];
  profile: AccountProfile;
}
