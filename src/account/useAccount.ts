import { useCallback, useEffect, useState } from 'react';
import type { ClassId } from '../game/types';
import { apiRequest } from './api';
import type { AccountProfile, LeaderboardResponse, MatchRewardResult, UserSettings } from './types';

type AccountStatus = 'loading' | 'guest' | 'authenticated' | 'unavailable';

interface ProfileResponse {
  profile: AccountProfile | null;
}

interface QuestClaimResponse {
  reward: {
    cards: Array<{ cardId: string; quantity: number; rarity: 'rare' | 'legendary' | 'exotic' }>;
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
  saveDeck: (classId: ClassId, name: string, cardIds: string[], deckId?: string, modifierIds?: string[]) => Promise<void>;
  equipDeck: (classId: ClassId, target: 'default' | string) => Promise<void>;
  claimQuest: (questId: string, classId: ClassId) => Promise<QuestClaimResponse['reward']>;
  fetchLeaderboard: (metric: 'xp' | 'pve' | 'pvp', classId?: ClassId | 'global') => Promise<LeaderboardResponse>;
  recordMatch: (details: {
    matchId: string;
    classId: ClassId;
    won: boolean;
    rounds: number;
    mode?: 'pve' | 'pvp';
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
    Promise.all([
      apiRequest<ProfileResponse>('/auth/session'),
      apiRequest<{ enabled: boolean }>('/auth/google/status'),
    ])
      .then(([sessionResponse, googleResponse]) => {
        if (!active) return;
        setProfile(sessionResponse.profile);
        setGoogleEnabled(googleResponse.enabled);
        setStatus(sessionResponse.profile ? 'authenticated' : 'guest');
      })
      .catch(() => {
        if (active) setStatus('unavailable');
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

  const recordMatch = useCallback(
    async (details: { matchId: string; classId: ClassId; won: boolean; rounds: number; mode?: 'pve' | 'pvp' }) => {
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
    saveDeck,
    equipDeck,
    claimQuest,
    fetchLeaderboard,
    recordMatch,
  };
}
