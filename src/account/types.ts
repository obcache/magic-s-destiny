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
}

export interface RankProgress {
  tier: string;
  points: number;
  level: number;
  nextTierAt: number | null;
}

export interface InventoryItem {
  cardId: string;
  quantity: number;
  source: string;
  acquiredAt: string;
}

export interface PlayerDeck {
  id: string;
  name: string;
  classId: ClassId;
  cardIds: string[];
  updatedAt?: string;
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
  inventory: InventoryItem[];
  decks: Record<ClassId, ClassDecks>;
  quests: PlayerQuest[];
}

export interface MatchRewardResult {
  duplicate: boolean;
  drop: { cardId: string; quantity: number; rarity: 'rare' | 'legendary' | 'exotic' };
  rankPoints: number;
  completedQuestIds: string[];
  profile: AccountProfile;
}
