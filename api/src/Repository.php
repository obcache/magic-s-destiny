<?php
declare(strict_types=1);

namespace AstralRift;

use PDO;
use PDOException;
use Throwable;

final class Repository
{
    private const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
    private const NONCE_MS = 10 * 60 * 1000;
    private const QUEUE_STALE_MS = 10 * 60 * 1000;

    public function __construct(
        private readonly PDO $db,
        private readonly GameData $gameData,
        private readonly string $apiScript,
    ) {
        $this->migrateDeckStorage();
        $this->seedQuests();
    }

    public function schemaVersion(): string
    {
        $row = $this->fetchOne("SELECT meta_value FROM schema_meta WHERE meta_key = 'schema_version'");
        return (string) ($row['meta_value'] ?? 'unknown');
    }

    public function enforceAuthRateLimit(string $address): void
    {
        $key = hash('sha256', $address);
        $now = self::nowMs();
        $window = 15 * 60 * 1000;
        $this->transaction(function () use ($key, $now, $window): void {
            $row = $this->fetchOne('SELECT attempt_count, window_started_at FROM auth_rate_limits WHERE ip_hash = ? FOR UPDATE', [$key]);
            if ($row === null || $now - (int) $row['window_started_at'] > $window) {
                $this->execute(
                    'INSERT INTO auth_rate_limits (ip_hash, attempt_count, window_started_at) VALUES (?, 1, ?) '
                    . 'ON DUPLICATE KEY UPDATE attempt_count = 1, window_started_at = VALUES(window_started_at)',
                    [$key, $now],
                );
                return;
            }
            if ((int) $row['attempt_count'] >= 20) {
                throw new AppException(429, 'Too many authentication attempts. Try again later.');
            }
            $this->execute('UPDATE auth_rate_limits SET attempt_count = attempt_count + 1 WHERE ip_hash = ?', [$key]);
        });
    }

    public function createUser(array $input): string
    {
        $username = $this->normalizeUsername($input['username'] ?? null);
        $email = $this->normalizeEmail($input['email'] ?? null);
        $displayName = $this->normalizeDisplayName($input['displayName'] ?? null, $username);
        $password = $this->validatePassword($input['password'] ?? null);
        if ($this->fetchOne('SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1', [$username, $email])) {
            throw new AppException(409, 'That username or email is already registered.');
        }
        $id = self::uuid();
        $timestamp = self::nowIso();
        $passwordHash = password_hash($password, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT);
        if (!is_string($passwordHash)) {
            throw new AppException(500, 'Password could not be secured.');
        }
        try {
            $this->transaction(function () use ($id, $username, $email, $displayName, $passwordHash, $timestamp): void {
                $this->execute(
                    'INSERT INTO users (id, username, email, display_name, password_hash, created_at, updated_at) '
                    . 'VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [$id, $username, $email, $displayName, $passwordHash, $timestamp, $timestamp],
                );
                $this->execute('INSERT INTO user_progress (user_id) VALUES (?)', [$id]);
            });
        } catch (PDOException $error) {
            if ($error->getCode() === '23000') {
                throw new AppException(409, 'That username or email is already registered.');
            }
            throw $error;
        }
        return $id;
    }

    public function authenticateUser(mixed $identifierValue, mixed $passwordValue): string
    {
        $identifier = is_string($identifierValue) ? trim($identifierValue) : '';
        $password = is_string($passwordValue) ? $passwordValue : '';
        $row = $this->fetchOne('SELECT * FROM users WHERE username = ? OR email = ? LIMIT 1', [$identifier, $identifier]);
        if (!$row || !(bool) $row['password_enabled'] || !password_verify($password, (string) $row['password_hash'])) {
            throw new AppException(401, 'Invalid username/email or password.');
        }
        if ($row['status'] !== 'active') {
            throw new AppException(403, 'This account is not active.');
        }
        if (password_needs_rehash((string) $row['password_hash'], defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT)) {
            $hash = password_hash($password, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT);
            if (is_string($hash)) {
                $this->execute('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [$hash, self::nowIso(), $row['id']]);
            }
        }
        return (string) $row['id'];
    }

    public function createSession(string $userId): array
    {
        $token = self::base64Url(random_bytes(32));
        $expiresAt = self::nowMs() + self::SESSION_MS;
        $this->execute('DELETE FROM sessions WHERE expires_at <= ?', [self::nowMs()]);
        $this->execute(
            'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
            [hash('sha256', $token), $userId, $expiresAt, self::nowIso()],
        );
        return ['token' => $token, 'expiresAt' => $expiresAt];
    }

    public function userIdForSession(?string $token): ?string
    {
        if (!$token) {
            return null;
        }
        $row = $this->fetchOne(
            'SELECT sessions.user_id, users.status FROM sessions '
            . 'JOIN users ON users.id = sessions.user_id '
            . 'WHERE sessions.token_hash = ? AND sessions.expires_at > ?',
            [hash('sha256', $token), self::nowMs()],
        );
        return $row && $row['status'] === 'active' ? (string) $row['user_id'] : null;
    }

    public function deleteSession(?string $token): void
    {
        if ($token) {
            $this->execute('DELETE FROM sessions WHERE token_hash = ?', [hash('sha256', $token)]);
        }
    }

    public function createGoogleNonce(): string
    {
        $nonce = self::base64Url(random_bytes(32));
        $this->execute('DELETE FROM oauth_nonces WHERE expires_at <= ?', [self::nowMs()]);
        $this->execute(
            'INSERT INTO oauth_nonces (nonce_hash, expires_at, created_at) VALUES (?, ?, ?)',
            [hash('sha256', $nonce), self::nowMs() + self::NONCE_MS, self::nowIso()],
        );
        return $nonce;
    }

    public function consumeGoogleNonce(mixed $nonce): bool
    {
        if (!is_string($nonce) || strlen($nonce) < 20 || strlen($nonce) > 256) {
            return false;
        }
        $statement = $this->execute(
            'DELETE FROM oauth_nonces WHERE nonce_hash = ? AND expires_at > ?',
            [hash('sha256', $nonce), self::nowMs()],
        );
        return $statement->rowCount() === 1;
    }

    public function authenticateGoogleIdentity(array $identity, ?string $currentUserId): string
    {
        $subject = is_string($identity['subject'] ?? null) ? $identity['subject'] : '';
        if (!preg_match('/^[A-Za-z0-9_-]{6,255}$/', $subject)) {
            throw new AppException(400, 'Google identity is missing a valid subject.');
        }
        $email = $this->normalizeEmail($identity['email'] ?? null);
        $linked = $this->fetchOne(
            'SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_subject = ?',
            ['google', $subject],
        );
        if ($linked) {
            if ($currentUserId && $currentUserId !== $linked['user_id']) {
                throw new AppException(409, 'This Google account is linked to another pilot.');
            }
            return (string) $linked['user_id'];
        }
        $emailUser = $this->fetchOne('SELECT id, email FROM users WHERE email = ?', [$email]);
        if ($currentUserId) {
            $current = $this->fetchOne('SELECT id, email FROM users WHERE id = ?', [$currentUserId]);
            if (!$current) {
                throw new AppException(404, 'User not found.');
            }
            if (strtolower((string) $current['email']) !== $email) {
                throw new AppException(409, 'Google email must match the signed-in account email before linking.');
            }
            if ($emailUser && $emailUser['id'] !== $currentUserId) {
                throw new AppException(409, 'That Google email belongs to another pilot.');
            }
            $timestamp = self::nowIso();
            $this->execute(
                'INSERT INTO oauth_accounts (provider, provider_subject, user_id, provider_email, created_at, updated_at) '
                . 'VALUES (?, ?, ?, ?, ?, ?)',
                ['google', $subject, $currentUserId, $email, $timestamp, $timestamp],
            );
            return $currentUserId;
        }
        if ($emailUser) {
            throw new AppException(409, 'An account already uses this email. Sign in with its password, then link Google from the profile.');
        }
        $userId = self::uuid();
        $username = $this->uniqueGoogleUsername($email);
        $displayName = $this->normalizeDisplayName($identity['displayName'] ?? null, $username);
        $timestamp = self::nowIso();
        $disabledHash = password_hash(self::base64Url(random_bytes(48)), PASSWORD_DEFAULT);
        if (!is_string($disabledHash)) {
            throw new AppException(500, 'Account could not be secured.');
        }
        $this->transaction(function () use ($userId, $username, $email, $displayName, $disabledHash, $timestamp, $subject): void {
            $this->execute(
                'INSERT INTO users (id, username, email, display_name, password_hash, password_enabled, created_at, updated_at) '
                . 'VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
                [$userId, $username, $email, $displayName, $disabledHash, $timestamp, $timestamp],
            );
            $this->execute('INSERT INTO user_progress (user_id) VALUES (?)', [$userId]);
            $this->execute(
                'INSERT INTO oauth_accounts (provider, provider_subject, user_id, provider_email, created_at, updated_at) '
                . 'VALUES (?, ?, ?, ?, ?, ?)',
                ['google', $subject, $userId, $email, $timestamp, $timestamp],
            );
        });
        return $userId;
    }

    public function buildProfile(string $userId): array
    {
        $user = $this->fetchOne('SELECT * FROM users WHERE id = ?', [$userId]);
        if (!$user) {
            throw new AppException(404, 'User not found.');
        }
        $progress = $this->fetchOne('SELECT * FROM user_progress WHERE user_id = ?', [$userId]) ?? [];
        $inventoryRows = $this->fetchAll(
            'SELECT card_id, quantity, source, acquired_at FROM inventory WHERE user_id = ? ORDER BY acquired_at DESC',
            [$userId],
        );
        $inventory = array_map(static fn(array $row): array => [
            'cardId' => $row['card_id'],
            'quantity' => (int) $row['quantity'],
            'source' => $row['source'],
            'acquiredAt' => $row['acquired_at'],
        ], $inventoryRows);
        $questRows = $this->fetchAll('SELECT * FROM quests ORDER BY goal, name');
        $stateRows = $this->fetchAll('SELECT * FROM user_class_quests WHERE user_id = ?', [$userId]);
        $states = [];
        foreach ($stateRows as $row) {
            $states[$row['quest_id'] . ':' . $row['class_id']] = $row;
        }
        $quests = [];
        foreach (GameData::CLASS_IDS as $classId) {
            $chainUnlocked = true;
            foreach ($questRows as $row) {
                $state = $states[$row['id'] . ':' . $classId] ?? null;
                $questProgress = (int) ($state['progress'] ?? 0);
                if (!$chainUnlocked) {
                    continue;
                }
                $rewardConfig = self::decodeJson($row['reward_config_json']);
                $rewards = [];
                foreach ($rewardConfig[$classId] ?? [] as $reward) {
                    $reward['rarity'] = $this->gameData->rewardRarity((string) $reward['cardId']);
                    $rewards[] = $reward;
                }
                $quests[] = [
                    'id' => $row['id'], 'classId' => $classId, 'name' => $row['name'],
                    'description' => $row['description'], 'difficulty' => $row['difficulty'],
                    'metric' => $row['metric'], 'goal' => (int) $row['goal'],
                    'progress' => min($questProgress, (int) $row['goal']),
                    'claimed' => (bool) ($state['claimed'] ?? false),
                    'complete' => $questProgress >= (int) $row['goal'],
                    'rewards' => $rewards, 'rewardRankPoints' => (int) $row['reward_rank_points'],
                ];
                $chainUnlocked = $questProgress >= (int) $row['goal'];
            }
        }
        $providerRows = $this->fetchAll('SELECT provider FROM oauth_accounts WHERE user_id = ? ORDER BY provider', [$userId]);
        $providers = (bool) $user['password_enabled'] ? ['password'] : [];
        foreach ($providerRows as $row) {
            $providers[] = $row['provider'];
        }
        return [
            'user' => [
                'id' => $user['id'], 'username' => $user['username'], 'email' => $user['email'],
                'displayName' => $user['display_name'], 'role' => $user['role'], 'status' => $user['status'],
                'avatarUrl' => $user['avatar_mime'] ? $this->avatarUrl((string) $user['id'], (string) ($user['avatar_updated_at'] ?? '')) : null,
                'authProviders' => $providers, 'createdAt' => $user['created_at'],
            ],
            'rank' => $this->rankFromPoints((int) ($progress['rank_points'] ?? 0)),
            'stats' => [
                'matchesPlayed' => (int) ($progress['matches_played'] ?? 0),
                'wins' => (int) ($progress['wins'] ?? 0),
                'losses' => (int) ($progress['losses'] ?? 0),
            ],
            'inventory' => $inventory,
            'decks' => $this->serializeDecks($userId),
            'quests' => $quests,
        ];
    }

    public function updateProfile(string $userId, mixed $displayNameValue): array
    {
        $current = $this->fetchOne('SELECT username FROM users WHERE id = ?', [$userId]);
        if (!$current) {
            throw new AppException(404, 'User not found.');
        }
        $displayName = $this->normalizeDisplayName($displayNameValue, (string) $current['username']);
        $this->execute('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?', [$displayName, self::nowIso(), $userId]);
        return $this->buildProfile($userId);
    }

    public function setAvatar(string $userId, string $mime, string $data): array
    {
        $timestamp = self::nowIso();
        $statement = $this->db->prepare(
            'UPDATE users SET avatar_mime = ?, avatar_data = ?, avatar_updated_at = ?, updated_at = ? WHERE id = ?'
        );
        $statement->bindValue(1, $mime);
        $statement->bindValue(2, $data, PDO::PARAM_LOB);
        $statement->bindValue(3, $timestamp);
        $statement->bindValue(4, $timestamp);
        $statement->bindValue(5, $userId);
        $statement->execute();
        return $this->buildProfile($userId);
    }

    public function getAvatar(string $userId): ?array
    {
        return $this->fetchOne('SELECT avatar_mime AS mime, avatar_data AS data FROM users WHERE id = ?', [$userId]);
    }

    public function saveDeck(string $userId, string $classId, mixed $nameValue, mixed $cardIdsValue, mixed $deckIdValue = null): array
    {
        if (!in_array($classId, GameData::CLASS_IDS, true)) {
            throw new AppException(400, 'Unknown class.');
        }
        $cardIds = is_array($cardIdsValue) ? $cardIdsValue : [];
        foreach ($cardIds as $cardId) {
            if (!is_string($cardId) || $this->gameData->cardClass($cardId) !== $classId) {
                throw new AppException(400, 'Every card in a custom deck must belong to its class.');
            }
        }
        $cardIds = $this->normalizeDeckCardIds($classId, $cardIds);
        if (count($cardIds) !== count(GameData::DEFAULT_DECKS[$classId])) {
            throw new AppException(400, 'This class requires exactly ' . count(GameData::DEFAULT_DECKS[$classId]) . ' cards.');
        }
        $available = array_count_values(GameData::DEFAULT_DECKS[$classId]);
        foreach ($this->fetchAll('SELECT card_id, quantity FROM inventory WHERE user_id = ?', [$userId]) as $row) {
            if ($this->gameData->cardClass((string) $row['card_id']) === $classId) {
                $available[$row['card_id']] = ($available[$row['card_id']] ?? 0) + (int) $row['quantity'];
            }
        }
        foreach (array_count_values($cardIds) as $cardId => $count) {
            if ($count > ($available[$cardId] ?? 0)) {
                throw new AppException(400, "Not enough copies of {$cardId} are available.");
            }
        }
        $timestamp = self::nowIso();
        $name = $this->normalizeDisplayName($nameValue, 'Custom Loadout');
        $deckId = is_string($deckIdValue) && preg_match('/^[0-9a-f-]{36}$/i', $deckIdValue) ? $deckIdValue : null;
        $this->transaction(function () use ($userId, $classId, $name, $cardIds, $timestamp, $deckId): void {
            $existing = null;
            if ($deckId) {
                $existing = $this->fetchOne(
                    'SELECT id FROM decks WHERE id = ? AND user_id = ? AND class_id = ? FOR UPDATE',
                    [$deckId, $userId, $classId],
                );
            }
            if (!$existing) {
                $existing = $this->fetchOne(
                    'SELECT id FROM decks WHERE user_id = ? AND class_id = ? AND name = ? FOR UPDATE',
                    [$userId, $classId, $name],
                );
            }
            $this->execute(
                'UPDATE decks SET is_equipped = 0, updated_at = ? WHERE user_id = ? AND class_id = ?',
                [$timestamp, $userId, $classId],
            );
            if ($existing) {
                $this->execute(
                    'UPDATE decks SET name = ?, card_ids_json = ?, is_equipped = 1, updated_at = ? WHERE id = ?',
                    [$name, self::encodeJson($cardIds), $timestamp, $existing['id']],
                );
                return;
            }
            $this->execute(
                'INSERT INTO decks (id, user_id, class_id, name, card_ids_json, is_equipped, created_at, updated_at) '
                . 'VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
                [self::uuid(), $userId, $classId, $name, self::encodeJson($cardIds), $timestamp, $timestamp],
            );
        });
        return $this->buildProfile($userId);
    }

    public function equipDeck(string $userId, string $classId, mixed $target): array
    {
        if (!in_array($classId, GameData::CLASS_IDS, true)) {
            throw new AppException(400, 'Unknown class.');
        }
        $timestamp = self::nowIso();
        if ($target === 'default') {
            $this->execute('UPDATE decks SET is_equipped = 0, updated_at = ? WHERE user_id = ? AND class_id = ?', [$timestamp, $userId, $classId]);
        } else {
            $targetDeck = null;
            if (is_string($target) && preg_match('/^[0-9a-f-]{36}$/i', $target)) {
                $targetDeck = $this->fetchOne('SELECT id FROM decks WHERE id = ? AND user_id = ? AND class_id = ?', [$target, $userId, $classId]);
            } elseif ($target === 'custom') {
                $targetDeck = $this->fetchOne(
                    'SELECT id FROM decks WHERE user_id = ? AND class_id = ? ORDER BY is_equipped DESC, updated_at DESC LIMIT 1',
                    [$userId, $classId],
                );
            }
            if (!$targetDeck) {
                throw new AppException(404, 'Choose an existing custom deck or the default deck.');
            }
            $this->transaction(function () use ($userId, $classId, $targetDeck, $timestamp): void {
                $this->execute(
                    'UPDATE decks SET is_equipped = 0, updated_at = ? WHERE user_id = ? AND class_id = ?',
                    [$timestamp, $userId, $classId],
                );
                $this->execute('UPDATE decks SET is_equipped = 1, updated_at = ? WHERE id = ?', [$timestamp, $targetDeck['id']]);
            });
        }
        return $this->buildProfile($userId);
    }

    public function recordMatch(string $userId, array $input): array
    {
        $matchId = is_string($input['matchId'] ?? null) ? $input['matchId'] : '';
        $classId = is_string($input['classId'] ?? null) ? $input['classId'] : '';
        if (!preg_match('/^[\w-]{6,80}$/', $matchId)) {
            throw new AppException(400, 'Invalid match ID.');
        }
        if (!in_array($classId, GameData::CLASS_IDS, true)) {
            throw new AppException(400, 'Unknown class.');
        }
        $rounds = max(1, min(99, (int) ($input['rounds'] ?? 1)));
        $won = ($input['won'] ?? false) === true;
        $result = $this->transaction(function () use ($userId, $matchId, $classId, $rounds, $won): array {
            $existing = $this->fetchOne(
                'SELECT reward_card_id, reward_quantity, rank_points FROM match_rewards WHERE user_id = ? AND match_id = ? FOR UPDATE',
                [$userId, $matchId],
            );
            if ($existing) {
                return [
                    'duplicate' => true,
                    'drop' => [
                        'cardId' => $existing['reward_card_id'], 'quantity' => (int) $existing['reward_quantity'],
                        'rarity' => $this->gameData->rewardRarity((string) $existing['reward_card_id']),
                    ],
                    'rankPoints' => (int) $existing['rank_points'], 'completedQuestIds' => [],
                ];
            }
            $drop = $this->chooseMatchDrop($classId);
            $rankPoints = $won ? 30 : 12;
            $timestamp = self::nowIso();
            $this->execute(
                'INSERT INTO match_rewards '
                . '(id, user_id, match_id, class_id, won, rounds, reward_card_id, reward_quantity, rank_points, created_at) '
                . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [self::uuid(), $userId, $matchId, $classId, $won ? 1 : 0, $rounds, $drop['cardId'], $drop['quantity'], $rankPoints, $timestamp],
            );
            $this->execute(
                'UPDATE user_progress SET rank_points = rank_points + ?, matches_played = matches_played + 1, '
                . 'wins = wins + ?, losses = losses + ? WHERE user_id = ?',
                [$rankPoints, $won ? 1 : 0, $won ? 0 : 1, $userId],
            );
            $this->addInventory($userId, $drop['cardId'], $drop['quantity'], "match-drop:{$classId}:{$drop['rarity']}");
            $completedQuestIds = [];
            $previousQuestWasComplete = true;
            foreach ($this->fetchAll('SELECT id, metric, goal FROM quests ORDER BY goal, name') as $quest) {
                if (!$previousQuestWasComplete) {
                    continue;
                }
                $increment = $quest['metric'] === 'matches' ? 1 : ($quest['metric'] === 'wins' && $won ? 1 : 0);
                $state = $this->fetchOne(
                    'SELECT progress, claimed FROM user_class_quests WHERE user_id = ? AND quest_id = ? AND class_id = ? FOR UPDATE',
                    [$userId, $quest['id'], $classId],
                );
                $previous = (int) ($state['progress'] ?? 0);
                $previousQuestWasComplete = $previous >= (int) $quest['goal'];
                if ($increment === 0) {
                    continue;
                }
                $next = min((int) $quest['goal'], $previous + $increment);
                $this->execute(
                    'INSERT INTO user_class_quests (user_id, quest_id, class_id, progress, claimed, updated_at) '
                    . 'VALUES (?, ?, ?, ?, 0, ?) ON DUPLICATE KEY UPDATE progress = VALUES(progress), updated_at = VALUES(updated_at)',
                    [$userId, $quest['id'], $classId, $next, $timestamp],
                );
                if (!(bool) ($state['claimed'] ?? false) && $previous < (int) $quest['goal'] && $next >= (int) $quest['goal']) {
                    $completedQuestIds[] = $quest['id'];
                }
            }
            return ['duplicate' => false, 'drop' => $drop, 'rankPoints' => $rankPoints, 'completedQuestIds' => $completedQuestIds];
        });
        $result['profile'] = $this->buildProfile($userId);
        return $result;
    }

    public function claimQuest(string $userId, string $questId, mixed $classValue): array
    {
        $classId = is_string($classValue) ? $classValue : '';
        if (!in_array($classId, GameData::CLASS_IDS, true)) {
            throw new AppException(400, 'Choose a class for this quest.');
        }
        $reward = $this->transaction(function () use ($userId, $questId, $classId): array {
            $quest = $this->fetchOne(
                'SELECT quests.*, user_class_quests.progress, user_class_quests.claimed FROM quests '
                . 'JOIN user_class_quests ON user_class_quests.quest_id = quests.id '
                . 'WHERE quests.id = ? AND user_class_quests.user_id = ? AND user_class_quests.class_id = ? FOR UPDATE',
                [$questId, $userId, $classId],
            );
            if (!$quest) {
                throw new AppException(404, 'Quest not found.');
            }
            if ((int) $quest['progress'] < (int) $quest['goal']) {
                throw new AppException(409, 'Quest is not complete.');
            }
            if ((bool) $quest['claimed']) {
                throw new AppException(409, 'Quest reward was already claimed.');
            }
            $this->execute(
                'UPDATE user_class_quests SET claimed = 1, updated_at = ? WHERE user_id = ? AND quest_id = ? AND class_id = ?',
                [self::nowIso(), $userId, $questId, $classId],
            );
            $rankPoints = (int) $quest['reward_rank_points'];
            $this->execute('UPDATE user_progress SET rank_points = rank_points + ? WHERE user_id = ?', [$rankPoints, $userId]);
            $config = self::decodeJson($quest['reward_config_json']);
            $cards = $config[$classId] ?? [];
            foreach ($cards as &$card) {
                $this->addInventory($userId, (string) $card['cardId'], (int) $card['quantity'], "quest:{$questId}:{$classId}");
                $card['rarity'] = $this->gameData->rewardRarity((string) $card['cardId']);
            }
            unset($card);
            return ['cards' => $cards, 'rankPoints' => $rankPoints];
        });
        return ['reward' => $reward, 'profile' => $this->buildProfile($userId)];
    }

    public function queueStatus(): array
    {
        $this->removeStalePlayers();
        $players = $this->fetchAll('SELECT player_id, player_name, class_id, joined_at FROM matchmaking_queue ORDER BY joined_at_ms');
        return [
            'waitingPlayers' => count($players),
            'players' => array_map(static fn(array $row): array => [
                'playerId' => $row['player_id'], 'playerName' => $row['player_name'],
                'classId' => $row['class_id'], 'joinedAt' => $row['joined_at'],
            ], $players),
        ];
    }

    public function joinQueue(array $input): array
    {
        $playerId = $this->cleanText($input['playerId'] ?? null, 'pilot-' . self::uuid(), 64);
        $playerName = $this->cleanText($input['playerName'] ?? null, 'Unnamed Pilot', 32);
        $classId = in_array($input['classId'] ?? null, GameData::CLASS_IDS, true) ? $input['classId'] : 'starforged';
        $now = self::nowMs();
        $incoming = ['playerId' => $playerId, 'playerName' => $playerName, 'classId' => $classId, 'joinedAt' => self::nowIso()];
        return $this->transaction(function () use ($playerId, $playerName, $classId, $now, $incoming): array {
            $this->removeStalePlayers();
            $this->execute('DELETE FROM matchmaking_queue WHERE player_id = ?', [$playerId]);
            $opponent = $this->fetchOne(
                'SELECT player_id, player_name, class_id, joined_at FROM matchmaking_queue '
                . 'WHERE player_id <> ? ORDER BY joined_at_ms LIMIT 1 FOR UPDATE',
                [$playerId],
            );
            if ($opponent) {
                $this->execute('DELETE FROM matchmaking_queue WHERE player_id = ?', [$opponent['player_id']]);
                $match = [
                    'matchId' => self::uuid(), 'createdAt' => self::nowIso(),
                    'players' => [
                        ['playerId' => $opponent['player_id'], 'playerName' => $opponent['player_name'], 'classId' => $opponent['class_id'], 'joinedAt' => $opponent['joined_at']],
                        $incoming,
                    ],
                ];
                $this->execute(
                    'INSERT INTO matchmaking_matches (match_id, players_json, created_at, created_at_ms) VALUES (?, ?, ?, ?)',
                    [$match['matchId'], self::encodeJson($match['players']), $match['createdAt'], $now],
                );
                $old = $this->fetchAll('SELECT match_id FROM matchmaking_matches ORDER BY created_at_ms DESC LIMIT 18446744073709551615 OFFSET 25');
                foreach ($old as $row) {
                    $this->execute('DELETE FROM matchmaking_matches WHERE match_id = ?', [$row['match_id']]);
                }
                return ['status' => 'matched', 'match' => $match];
            }
            $this->execute(
                'INSERT INTO matchmaking_queue (player_id, player_name, class_id, joined_at, joined_at_ms) VALUES (?, ?, ?, ?, ?) '
                . 'ON DUPLICATE KEY UPDATE player_name = VALUES(player_name), class_id = VALUES(class_id), '
                . 'joined_at = VALUES(joined_at), joined_at_ms = VALUES(joined_at_ms)',
                [$playerId, $playerName, $classId, $incoming['joinedAt'], $now],
            );
            $count = $this->fetchOne('SELECT COUNT(*) AS total FROM matchmaking_queue');
            return ['status' => 'queued', 'player' => $incoming, 'waitingPlayers' => (int) ($count['total'] ?? 1)];
        });
    }

    public function leaveQueue(string $playerId): array
    {
        $statement = $this->execute('DELETE FROM matchmaking_queue WHERE player_id = ?', [$playerId]);
        $count = $this->fetchOne('SELECT COUNT(*) AS total FROM matchmaking_queue');
        return ['removed' => $statement->rowCount(), 'waitingPlayers' => (int) ($count['total'] ?? 0)];
    }

    private function seedQuests(): void
    {
        foreach (GameData::QUESTS as $quest) {
            $this->execute(
                'INSERT INTO quests (id, name, description, metric, goal, reward_rank_points, difficulty, reward_config_json) '
                . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), '
                . 'description = VALUES(description), metric = VALUES(metric), goal = VALUES(goal), '
                . 'reward_rank_points = VALUES(reward_rank_points), difficulty = VALUES(difficulty), '
                . 'reward_config_json = VALUES(reward_config_json)',
                [$quest['id'], $quest['name'], $quest['description'], $quest['metric'], $quest['goal'],
                    $quest['rewardRankPoints'], $quest['difficulty'], self::encodeJson($quest['rewardsByClass'])],
            );
        }
        $ids = array_column(GameData::QUESTS, 'id');
        $placeholders = implode(', ', array_fill(0, count($ids), '?'));
        $this->execute("DELETE FROM quests WHERE id NOT IN ({$placeholders})", $ids);
    }

    private function migrateDeckStorage(): void
    {
        try {
            if ($this->indexExists('decks', 'decks_user_class_unique')) {
                $this->execute('ALTER TABLE decks DROP INDEX decks_user_class_unique');
            }
            if (!$this->indexExists('decks', 'decks_user_class_name_unique')) {
                $this->execute('ALTER TABLE decks ADD UNIQUE KEY decks_user_class_name_unique (user_id, class_id, name)');
            }
            if (!$this->indexExists('decks', 'decks_user_class_idx')) {
                $this->execute('ALTER TABLE decks ADD KEY decks_user_class_idx (user_id, class_id)');
            }
            $this->execute(
                "INSERT INTO schema_meta (meta_key, meta_value) VALUES ('schema_version', '2') "
                . 'ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)',
            );
        } catch (Throwable) {
            // Schema import errors are surfaced by the route that needed the table. This keeps health checks readable on partial installs.
        }
    }

    private function indexExists(string $table, string $index): bool
    {
        return $this->fetchOne("SHOW INDEX FROM {$table} WHERE Key_name = ?", [$index]) !== null;
    }

    private function serializeDecks(string $userId): array
    {
        $rows = $this->fetchAll('SELECT * FROM decks WHERE user_id = ? ORDER BY updated_at DESC, name', [$userId]);
        $byClass = [];
        foreach ($rows as $row) {
            $byClass[$row['class_id']][] = $row;
        }
        $result = [];
        foreach (GameData::CLASS_IDS as $classId) {
            $classRows = $byClass[$classId] ?? [];
            $equipped = null;
            $customDecks = [];
            foreach ($classRows as $row) {
                $deck = [
                    'id' => $row['id'], 'name' => $row['name'], 'classId' => $classId,
                    'cardIds' => $this->normalizeDeckCardIds($classId, self::decodeJson($row['card_ids_json'])), 'updatedAt' => $row['updated_at'],
                ];
                $customDecks[] = $deck;
                if ((bool) $row['is_equipped']) {
                    $equipped = $deck;
                }
            }
            $defaultId = "default-{$classId}";
            $custom = $equipped ?? ($customDecks[0] ?? null);
            $result[$classId] = [
                'default' => ['id' => $defaultId, 'name' => 'Standard Issue', 'classId' => $classId, 'cardIds' => GameData::DEFAULT_DECKS[$classId]],
                'custom' => $custom,
                'customDecks' => $customDecks,
                'equippedDeckId' => $equipped ? $equipped['id'] : $defaultId,
            ];
        }
        return $result;
    }

    private function normalizeDeckCardIds(string $classId, array $cardIds): array
    {
        $defaultDeck = GameData::DEFAULT_DECKS[$classId];
        $required = count($defaultDeck);
        $valid = [];
        foreach ($cardIds as $cardId) {
            if (is_string($cardId) && $this->gameData->cardClass($cardId) === $classId) {
                $valid[] = $cardId;
            }
        }
        if (count($valid) >= $required) {
            return array_slice($valid, 0, $required);
        }
        $defaultLimits = array_count_values($defaultDeck);
        $current = array_count_values($valid);
        foreach ($defaultDeck as $cardId) {
            if (count($valid) >= $required) {
                break;
            }
            if (($current[$cardId] ?? 0) >= ($defaultLimits[$cardId] ?? 0)) {
                continue;
            }
            $valid[] = $cardId;
            $current[$cardId] = ($current[$cardId] ?? 0) + 1;
        }
        return $valid;
    }

    private function addInventory(string $userId, string $cardId, int $quantity, string $source): void
    {
        $this->execute(
            'INSERT INTO inventory (user_id, card_id, quantity, source, acquired_at) VALUES (?, ?, ?, ?, ?) '
            . 'ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity), source = VALUES(source), acquired_at = VALUES(acquired_at)',
            [$userId, $cardId, $quantity, $source, self::nowIso()],
        );
    }

    private function chooseMatchDrop(string $classId): array
    {
        $roll = random_int(0, 999);
        $rarity = $roll < 700 ? 'rare' : ($roll < 950 ? 'legendary' : 'exotic');
        $all = $this->gameData->rewardCardsForClass($classId);
        $pool = array_values(array_filter($all, static fn(array $card): bool => $card['rarity'] === $rarity));
        if (!$pool) {
            $pool = $all;
        }
        if (!$pool) {
            throw new AppException(500, 'No reward cards are configured for this class.');
        }
        $card = $pool[random_int(0, count($pool) - 1)];
        return [
            'cardId' => $card['id'], 'rarity' => $card['rarity'],
            'quantity' => $card['rarity'] === 'rare' && random_int(0, 99) < 15 ? 2 : 1,
        ];
    }

    private function uniqueGoogleUsername(string $email): string
    {
        $base = preg_replace('/[^A-Za-z0-9_]/', '_', explode('@', $email)[0]) ?? 'pilot';
        $base = substr(trim($base, '_'), 0, 18);
        if (strlen($base) < 3) {
            $base = substr('pilot_' . $base, 0, 18);
        }
        $candidate = $base;
        for ($attempt = 0; $attempt < 100; $attempt++) {
            if (!$this->fetchOne('SELECT id FROM users WHERE username = ?', [$candidate])) {
                return $candidate;
            }
            $candidate = substr($base, 0, 17) . '_' . random_int(1000, 9999);
            $candidate = substr($candidate, 0, 24);
        }
        return 'pilot_' . substr(str_replace('-', '', self::uuid()), 0, 12);
    }

    private function rankFromPoints(int $points): array
    {
        $tiers = [
            ['name' => 'Cadet', 'floor' => 0, 'next' => 100],
            ['name' => 'Pathfinder', 'floor' => 100, 'next' => 250],
            ['name' => 'Vanguard', 'floor' => 250, 'next' => 500],
            ['name' => 'Luminary', 'floor' => 500, 'next' => 900],
            ['name' => 'Riftbound', 'floor' => 900, 'next' => 1400],
            ['name' => 'Vector Adept', 'floor' => 1400, 'next' => 2100],
            ['name' => 'Parallax Prime', 'floor' => 2100, 'next' => 3000],
            ['name' => 'Vastborne', 'floor' => 3000, 'next' => 4200],
            ['name' => 'Convergence Ascendant', 'floor' => 4200, 'next' => null],
        ];
        $tier = $tiers[0];
        foreach ($tiers as $candidate) {
            if ($points >= $candidate['floor']) {
                $tier = $candidate;
            }
        }
        return ['tier' => $tier['name'], 'points' => $points, 'level' => intdiv($points, 100) + 1, 'nextTierAt' => $tier['next']];
    }

    private function normalizeUsername(mixed $value): string
    {
        $username = is_string($value) ? trim($value) : '';
        if (!preg_match('/^[A-Za-z0-9_]{3,24}$/', $username)) {
            throw new AppException(400, 'Username must be 3-24 characters using letters, numbers, or underscores.');
        }
        return $username;
    }

    private function normalizeEmail(mixed $value): string
    {
        $email = is_string($value) ? strtolower(trim($value)) : '';
        if (strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new AppException(400, 'Enter a valid email address.');
        }
        return $email;
    }

    private function normalizeDisplayName(mixed $value, string $fallback): string
    {
        $name = is_string($value) ? $value : '';
        $name = preg_replace("/[^A-Za-z0-9_ .'-]/", '', $name) ?? '';
        $name = substr(trim($name), 0, 32);
        return $name !== '' ? $name : $fallback;
    }

    private function validatePassword(mixed $value): string
    {
        if (!is_string($value) || strlen($value) < 10 || strlen($value) > 128) {
            throw new AppException(400, 'Password must be 10-128 characters.');
        }
        return $value;
    }

    private function cleanText(mixed $value, string $fallback, int $maxLength): string
    {
        $text = is_string($value) ? $value : '';
        $text = preg_replace("/[^A-Za-z0-9_ .'-]/", '', $text) ?? '';
        $text = substr(trim($text), 0, $maxLength);
        return $text !== '' ? $text : $fallback;
    }

    private function avatarUrl(string $userId, string $version): string
    {
        return $this->apiScript . '?' . http_build_query(['route' => "/users/{$userId}/avatar", 'v' => $version]);
    }

    private function removeStalePlayers(): void
    {
        $this->execute('DELETE FROM matchmaking_queue WHERE joined_at_ms < ?', [self::nowMs() - self::QUEUE_STALE_MS]);
    }

    private function fetchOne(string $sql, array $parameters = []): ?array
    {
        $statement = $this->execute($sql, $parameters);
        $row = $statement->fetch();
        return is_array($row) ? $row : null;
    }

    private function fetchAll(string $sql, array $parameters = []): array
    {
        return $this->execute($sql, $parameters)->fetchAll();
    }

    private function execute(string $sql, array $parameters = []): \PDOStatement
    {
        $statement = $this->db->prepare($sql);
        $statement->execute($parameters);
        return $statement;
    }

    private function transaction(callable $callback): mixed
    {
        $this->db->beginTransaction();
        try {
            $result = $callback();
            $this->db->commit();
            return $result;
        } catch (Throwable $error) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            throw $error;
        }
    }

    private static function decodeJson(mixed $value): array
    {
        if (is_array($value)) {
            return $value;
        }
        $decoded = json_decode((string) $value, true);
        return is_array($decoded) ? $decoded : [];
    }

    private static function encodeJson(mixed $value): string
    {
        return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    }

    private static function nowIso(): string
    {
        return gmdate('Y-m-d\TH:i:s.v\Z');
    }

    private static function nowMs(): int
    {
        return (int) floor(microtime(true) * 1000);
    }

    private static function base64Url(string $value): string
    {
        return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
    }

    private static function uuid(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        $hex = bin2hex($bytes);
        return substr($hex, 0, 8) . '-' . substr($hex, 8, 4) . '-' . substr($hex, 12, 4)
            . '-' . substr($hex, 16, 4) . '-' . substr($hex, 20);
    }
}
