import { useCallback, useEffect, useState } from 'react';
import type { ClassId } from '../game/types';
import { apiRequest } from './api';
import type { AccountProfile, AdminUserResponse, AdminUsersResponse, LeaderboardResponse, MatchRewardResult, UserSettings } from './types';

type AccountStatus = 'loading' | 'guest' | 'authenticated' | 'unavailable';

interface ProfileResponse {
  profile: AccountProfile | null;
}

interface QuestClaimResponse {
  reward: {
    cards: Array<{ cardId: string; itemType?: 'card' | 'modifier'; quantity: number; rarity: 'rare' | 'legendary' | 'exotic' }>;
    rankPoints: number;
  };
  profile: AccountProfile;
}

export interface GoogleConfig {
  clientId: string;
  nonce: string;
}

export interface AccountController {
  status: AccountStatus;
  profile: AccountProfile | null;
  busy: string | null;
  error: string | null;
  googleEnabled: boolean;
  clearError: () => void;
  getGoogleConfig: () => Promise<GoogleConfig>;
  googleLogin: (credential: string) => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  register: (details: { username: string; email: string; displayName: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  updateDisplayName: (displayName: string) => Promise<void>;
  uploadAvatar: (file: File) => Promise<void>;
  updateSettings: (settings: Partial<UserSettings>) => Promise<void>;
  updateLastClass: (classId: ClassId) => Promise<void>;
  saveDeck: (classId: ClassId, name: string, cardIds: string[], deckId?: string, modifierIds?: string[]) => Promise<void>;
  equipDeck: (classId: ClassId, target: 'default' | string) => Promise<void>;
  claimQuest: (questId: string, classId: ClassId) => Promise<QuestClaimResponse['reward']>;
  fetchLeaderboard: (metric: 'xp' | 'pve' | 'pvp', classId?: ClassId | 'global') => Promise<LeaderboardResponse>;
  fetchAdminUsers: (search?: string, sort?: string, direction?: 'asc' | 'desc') => Promise<AdminUsersResponse>;
  fetchAdminUser: (userId: string) => Promise<AdminUserResponse>;
  updateAdminUser: (userId: string, updates: { displayName?: string; role?: string; status?: string }) => Promise<AdminUserResponse>;
  recordMatch: (details: {
    matchId: string;
    classId: ClassId;
    won: boolean;
    rounds: number;
    mode?: 'pve' | 'pvp';
    finalCoreHp?: number;
    finalShield?: number;
  }) => Promise<MatchRewardResult>;
}

export function useAccount(): AccountController {
  const [status, setStatus] = useState<AccountStatus>('loading');
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      apiRequest<ProfileResponse>('/auth/session'),
      apiRequest<{ enabled: boolean }>('/auth/google/status'),
    ])
      .then(([sessionResult, googleResult]) => {
        if (!active) return;
        const sessionResponse = sessionResult.status === 'fulfilled' ? sessionResult.value : null;
        const googleResponse = googleResult.status === 'fulfilled' ? googleResult.value : null;
        setProfile(sessionResponse?.profile ?? null);
        setGoogleEnabled(Boolean(googleResponse?.enabled));
        setStatus(sessionResult.status === 'rejected' && googleResult.status === 'rejected'
          ? 'unavailable'
          : sessionResponse?.profile
            ? 'authenticated'
            : 'guest');
      });
    return () => {
      active = false;
    };
  }, []);

  const run = useCallback(async <T,>(label: string, action: () => Promise<T>) => {
    setBusy(label);
    setError(null);
    try {
      return await action();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Account request failed.';
      setError(message);
      throw caught;
    } finally {
      setBusy(null);
    }
  }, []);

  const getGoogleConfig = useCallback(() => apiRequest<GoogleConfig>('/auth/google/config'), []);

  const googleLogin = useCallback(
    async (credential: string) => {
      await run('google', async () => {
        const response = await apiRequest<ProfileResponse>('/auth/google', {
          method: 'POST',
          body: JSON.stringify({ credential }),
        });
        setProfile(response.profile);
        setStatus('authenticated');
      });
    },
    [run],
  );

  const login = useCallback(
    async (identifier: string, password: string) => {
      await run('login', async () => {
        const response = await apiRequest<ProfileResponse>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier, password }),
        });
        setProfile(response.profile);
        setStatus('authenticated');
      });
    },
    [run],
  );

  const register = useCallback(
    async (details: { username: string; email: string; displayName: string; password: string }) => {
      await run('register', async () => {
        const response = await apiRequest<ProfileResponse>('/auth/register', {
          method: 'POST',
          body: JSON.stringify(details),
        });
        setProfile(response.profile);
        setStatus('authenticated');
      });
    },
    [run],
  );

  const logout = useCallback(async () => {
    await run('logout', async () => {
      await apiRequest<{ ok: true }>('/auth/logout', { method: 'POST' });
      setProfile(null);
      setStatus('guest');
    });
  }, [run]);

  const updateDisplayName = useCallback(
    async (displayName: string) => {
      await run('profile', async () => {
        const response = await apiRequest<ProfileResponse>('/profile', {
          method: 'PATCH',
          body: JSON.stringify({ displayName }),
        });
        setProfile(response.profile);
      });
    },
    [run],
  );

  const uploadAvatar = useCallback(
    async (file: File) => {
      await run('avatar', async () => {
        const response = await apiRequest<ProfileResponse>('/profile/avatar', {
          method: 'PUT',
          headers: { 'Content-Type': file.type },
          body: file,
        });
        setProfile(response.profile);
      });
    },
    [run],
  );

  const updateSettings = useCallback(
    async (settings: Partial<UserSettings>) => {
      await run('settings', async () => {
        const response = await apiRequest<ProfileResponse>('/profile/settings', {
          method: 'PATCH',
          body: JSON.stringify(settings),
        });
        setProfile(response.profile);
      });
    },
    [run],
  );

  const updateLastClass = useCallback(
    async (classId: ClassId) => {
      try {
        const response = await apiRequest<ProfileResponse>('/profile/last-class', {
          method: 'PATCH',
          body: JSON.stringify({ classId }),
        });
        setProfile(response.profile);
      } catch {
        // Last-class persistence should never interrupt match setup.
      }
    },
    [],
  );

  const saveDeck = useCallback(
    async (classId: ClassId, name: string, cardIds: string[], deckId?: string, modifierIds: string[] = []) => {
      await run('deck', async () => {
        const response = await apiRequest<ProfileResponse>(`/decks/${classId}`, {
          method: 'PUT',
          body: JSON.stringify({ name, cardIds, deckId, modifierIds }),
        });
        setProfile(response.profile);
      });
    },
    [run],
  );

  const equipDeck = useCallback(
    async (classId: ClassId, target: 'default' | string) => {
      await run('deck', async () => {
        const response = await apiRequest<ProfileResponse>(`/decks/${classId}/equip`, {
          method: 'POST',
          body: JSON.stringify({ target }),
        });
        setProfile(response.profile);
      });
    },
    [run],
  );

  const claimQuest = useCallback(
    async (questId: string, classId: ClassId) =>
      run('quest', async () => {
        const response = await apiRequest<QuestClaimResponse>(`/quests/${questId}/claim`, {
          method: 'POST',
          body: JSON.stringify({ classId }),
        });
        setProfile(response.profile);
        return response.reward;
      }),
    [run],
  );

  const fetchLeaderboard = useCallback(
    (metric: 'xp' | 'pve' | 'pvp', classId: ClassId | 'global' = 'global') =>
      apiRequest<LeaderboardResponse>(`/leaderboards?metric=${encodeURIComponent(metric)}&classId=${encodeURIComponent(classId)}`),
    [],
  );

  const fetchAdminUsers = useCallback(
    (search = '', sort = 'createdAt', direction: 'asc' | 'desc' = 'desc') =>
      apiRequest<AdminUsersResponse>(`/admin/users?search=${encodeURIComponent(search)}&sort=${encodeURIComponent(sort)}&direction=${encodeURIComponent(direction)}`),
    [],
  );

  const fetchAdminUser = useCallback(
    (userId: string) => apiRequest<AdminUserResponse>(`/admin/users/${encodeURIComponent(userId)}`),
    [],
  );

  const updateAdminUser = useCallback(
    (userId: string, updates: { displayName?: string; role?: string; status?: string }) =>
      run('admin', () => apiRequest<AdminUserResponse>(`/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      })),
    [run],
  );

  const recordMatch = useCallback(
    async (details: { matchId: string; classId: ClassId; won: boolean; rounds: number; mode?: 'pve' | 'pvp'; finalCoreHp?: number; finalShield?: number }) => {
      const response = await apiRequest<MatchRewardResult>('/progression/matches', {
        method: 'POST',
        body: JSON.stringify(details),
      });
      setProfile(response.profile);
      return response;
    },
    [],
  );

  return {
    status,
    profile,
    busy,
    error,
    googleEnabled,
    clearError: () => setError(null),
    getGoogleConfig,
    googleLogin,
    login,
    register,
    logout,
    updateDisplayName,
    uploadAvatar,
    updateSettings,
    updateLastClass,
    saveDeck,
    equipDeck,
    claimQuest,
    fetchLeaderboard,
    fetchAdminUsers,
    fetchAdminUser,
    updateAdminUser,
    recordMatch,
  };
}
