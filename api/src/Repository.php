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
    private const TURN_TIMEOUT_MS = 90 * 1000;
    private readonly GameRules $gameRules;

    public function __construct(
        private readonly PDO $db,
        private readonly GameData $gameData,
        private readonly string $apiScript,
    ) {
        $this->gameRules = new GameRules($gameData);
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
                $this->execute('INSERT INTO user_settings (user_id, updated_at) VALUES (?, ?)', [$id, $timestamp]);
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
            $this->execute('INSERT INTO user_settings (user_id, updated_at) VALUES (?, ?)', [$userId, $timestamp]);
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
        $settings = $this->fetchOne('SELECT help_mode, auto_end_turn, opponent_play_speed FROM user_settings WHERE user_id = ?', [$userId]) ?? [];
        $inventoryRows = $this->fetchAll(
            'SELECT card_id, quantity, source, acquired_at FROM inventory WHERE user_id = ? ORDER BY acquired_at DESC',
            [$userId],
        );
        $inventory = array_map(fn(array $row): array => [
            'cardId' => $row['card_id'],
            'itemType' => $this->gameData->itemType((string) $row['card_id']),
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
            'skill' => [
                'pve' => $this->skillRatingFromRow($progress, 'pve'),
                'pvp' => $this->skillRatingFromRow($progress, 'pvp'),
            ],
            'inventory' => $inventory,
            'decks' => $this->serializeDecks($userId),
            'quests' => $quests,
            'settings' => [
                'helpMode' => (bool) ($settings['help_mode'] ?? false),
                'autoEndTurn' => (bool) ($settings['auto_end_turn'] ?? false),
                'opponentPlaySpeed' => (float) ($settings['opponent_play_speed'] ?? 1.0),
            ],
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

    public function updateSettings(string $userId, array $input): array
    {
        $this->migrateUserSettings();
        $existing = $this->fetchOne('SELECT help_mode, auto_end_turn, opponent_play_speed FROM user_settings WHERE user_id = ?', [$userId]) ?? [
            'help_mode' => 0,
            'auto_end_turn' => 0,
            'opponent_play_speed' => 1.0,
        ];
        $helpMode = array_key_exists('helpMode', $input) ? filter_var($input['helpMode'], FILTER_VALIDATE_BOOLEAN) : (bool) $existing['help_mode'];
        $autoEndTurn = array_key_exists('autoEndTurn', $input) ? filter_var($input['autoEndTurn'], FILTER_VALIDATE_BOOLEAN) : (bool) $existing['auto_end_turn'];
        $opponentPlaySpeed = array_key_exists('opponentPlaySpeed', $input)
            ? max(0.5, min(2.0, (float) $input['opponentPlaySpeed']))
            : (float) $existing['opponent_play_speed'];
        $this->execute(
            'INSERT INTO user_settings (user_id, help_mode, auto_end_turn, opponent_play_speed, updated_at) VALUES (?, ?, ?, ?, ?) '
            . 'ON DUPLICATE KEY UPDATE help_mode = VALUES(help_mode), auto_end_turn = VALUES(auto_end_turn), opponent_play_speed = VALUES(opponent_play_speed), updated_at = VALUES(updated_at)',
            [$userId, $helpMode ? 1 : 0, $autoEndTurn ? 1 : 0, $opponentPlaySpeed, self::nowIso()],
        );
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

    public function saveDeck(string $userId, string $classId, mixed $nameValue, mixed $cardIdsValue, mixed $deckIdValue = null, mixed $modifierIdsValue = null): array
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
        $modifierIds = $this->normalizeModifierIds($userId, $classId, is_array($modifierIdsValue) ? $modifierIdsValue : []);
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
        $this->transaction(function () use ($userId, $classId, $name, $cardIds, $modifierIds, $timestamp, $deckId): void {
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
                    'UPDATE decks SET name = ?, card_ids_json = ?, modifier_ids_json = ?, is_equipped = 1, updated_at = ? WHERE id = ?',
                    [$name, self::encodeJson($cardIds), self::encodeJson($modifierIds), $timestamp, $existing['id']],
                );
                return;
            }
            $this->execute(
                'INSERT INTO decks (id, user_id, class_id, name, card_ids_json, modifier_ids_json, is_equipped, created_at, updated_at) '
                . 'VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)',
                [self::uuid(), $userId, $classId, $name, self::encodeJson($cardIds), self::encodeJson($modifierIds), $timestamp, $timestamp],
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
        $mode = ($input['mode'] ?? 'pve') === 'pvp' ? 'pvp' : 'pve';
        $result = $this->transaction(function () use ($userId, $matchId, $classId, $rounds, $won, $mode): array {
            $existing = $this->fetchOne(
                'SELECT reward_card_id, reward_quantity, rank_points FROM match_rewards WHERE user_id = ? AND match_id = ? FOR UPDATE',
                [$userId, $matchId],
            );
            if ($existing) {
                return [
                    'duplicate' => true,
                    'drop' => [
                        'cardId' => $existing['reward_card_id'], 'quantity' => (int) $existing['reward_quantity'],
                        'itemType' => $this->gameData->itemType((string) $existing['reward_card_id']),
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
            $this->updateLeaderboardStats($userId, $classId, $rankPoints, $won, $mode);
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

    public function leaderboard(string $metricValue, string $classValue): array
    {
        $metric = in_array($metricValue, ['xp', 'pve', 'pvp'], true) ? $metricValue : 'xp';
        $classId = in_array($classValue, GameData::CLASS_IDS, true) ? $classValue : 'global';
        $scope = $classId === 'global' ? 'global' : 'class';
        $order = match ($metric) {
            'pve' => 'pve_mmr DESC, pve_wins DESC, pve_matches ASC',
            'pvp' => 'pvp_mmr DESC, pvp_wins DESC, pvp_matches ASC',
            default => 'rank_points DESC, wins DESC, matches_played ASC',
        };
        $rows = $this->fetchAll(
            "SELECT * FROM leaderboard_entries WHERE scope = ? AND class_id = ? ORDER BY {$order}, updated_at ASC LIMIT 100",
            [$scope, $classId],
        );
        return [
            'metric' => $metric,
            'classId' => $classId,
            'rows' => array_map(fn(array $row, int $index): array => [
                'rank' => $index + 1,
                'displayName' => $row['display_name'],
                'scope' => $row['scope'],
                'classId' => $row['class_id'],
                'rankPoints' => (int) $row['rank_points'],
                'matchesPlayed' => (int) $row['matches_played'],
                'wins' => (int) $row['wins'],
                'losses' => (int) $row['losses'],
                'pve' => $this->skillRatingFromRow($row, 'pve'),
                'pvp' => $this->skillRatingFromRow($row, 'pvp'),
                'updatedAt' => $row['updated_at'],
            ], $rows, array_keys($rows)),
        ];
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
                $card['itemType'] = $this->gameData->itemType((string) $card['cardId']);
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
            $existingMatch = $this->recentMatchForPlayer($playerId);
            if ($existingMatch) {
                $this->execute('DELETE FROM matchmaking_queue WHERE player_id = ?', [$playerId]);
                return ['status' => 'matched', 'match' => $existingMatch];
            }
            $this->execute('DELETE FROM matchmaking_queue WHERE player_id = ?', [$playerId]);
            $opponent = $this->fetchOne(
                'SELECT player_id, player_name, class_id, joined_at FROM matchmaking_queue '
                . 'WHERE player_id <> ? ORDER BY joined_at_ms LIMIT 1 FOR UPDATE',
                [$playerId],
            );
            if ($opponent) {
                $this->execute('DELETE FROM matchmaking_queue WHERE player_id = ?', [$opponent['player_id']]);
                $players = [
                    ['playerId' => $opponent['player_id'], 'playerName' => $opponent['player_name'], 'classId' => $opponent['class_id'], 'joinedAt' => $opponent['joined_at'], 'side' => 'player'],
                    $incoming + ['side' => 'enemy'],
                ];
                $match = [
                    'matchId' => self::uuid(), 'createdAt' => self::nowIso(),
                    'players' => $players,
                ];
                $state = $this->gameRules->createMatchState($players);
                $state['id'] = $match['matchId'];
                $match['state'] = $state;
                $match['status'] = 'active';
                $currentPlayerId = $this->gameRules->currentPlayerId($players, $state);
                $deadline = $now + self::TURN_TIMEOUT_MS;
                $lastSeen = $this->initialLastSeen($players, $now);
                $this->execute(
                    'INSERT INTO matchmaking_matches (match_id, players_json, state_json, status, current_player_id, winner_player_id, ended_reason, turn_deadline_ms, last_seen_json, action_count, created_at, updated_at, created_at_ms) '
                    . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [
                        $match['matchId'], self::encodeJson($match['players']), self::encodeJson($state), 'active',
                        $currentPlayerId, null, null, $deadline, self::encodeJson($lastSeen), 0, $match['createdAt'], $match['createdAt'], $now,
                    ],
                );
                $this->recordMatchEvent($match['matchId'], null, 'match_created', ['currentPlayerId' => $currentPlayerId, 'turnDeadlineMs' => $deadline]);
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

    public function getMatch(string $matchId, string $playerId): array
    {
        $match = $this->transaction(function () use ($matchId, $playerId): array {
            $match = $this->loadMatchForPlayer($matchId, $playerId, true);
            $players = self::decodeJson($match['players_json']);
            $state = self::decodeJson($match['state_json']);
            $this->touchMatchPlayer($match, $players, $playerId);
            $this->enforceMatchDeadline($match, $players, $state);
            return $match;
        });
        return $this->serializeMatchForPlayer($match, $playerId);
    }

    public function applyMatchAction(string $matchId, string $playerId, array $action): array
    {
        $match = $this->transaction(function () use ($matchId, $playerId, $action): array {
            $match = $this->loadMatchForPlayer($matchId, $playerId, true);
            $players = self::decodeJson($match['players_json']);
            $state = self::decodeJson($match['state_json']);
            $side = $this->sideForPlayer($players, $playerId);
            $this->touchMatchPlayer($match, $players, $playerId);
            $this->enforceMatchDeadline($match, $players, $state);
            if (($match['status'] ?? 'active') !== 'active') {
                return $match;
            }
            if (($match['current_player_id'] ?? null) !== $playerId) {
                throw new AppException(409, 'Waiting for the rival pilot.');
            }
            $state = $this->gameRules->applyAction($state, $side, $action);
            $status = ($state['winner'] ?? null) === null ? 'active' : 'complete';
            $currentPlayerId = $status === 'active' ? $this->gameRules->currentPlayerId($players, $state) : null;
            $winnerPlayerId = $status === 'complete' ? $this->playerIdForSide($players, (string) ($state['winner'] ?? '')) : null;
            $turnDeadline = $status === 'active' ? self::nowMs() + self::TURN_TIMEOUT_MS : null;
            $timestamp = self::nowIso();
            $this->execute(
                'UPDATE matchmaking_matches SET state_json = ?, status = ?, current_player_id = ?, winner_player_id = ?, ended_reason = ?, turn_deadline_ms = ?, action_count = action_count + 1, updated_at = ? WHERE match_id = ?',
                [self::encodeJson($state), $status, $currentPlayerId, $winnerPlayerId, $status === 'complete' ? 'victory' : null, $turnDeadline, $timestamp, $matchId],
            );
            $this->recordMatchEvent($matchId, $playerId, 'action', ['type' => $action['type'] ?? 'unknown', 'nextPlayerId' => $currentPlayerId, 'status' => $status]);
            $match['state_json'] = self::encodeJson($state);
            $match['status'] = $status;
            $match['current_player_id'] = $currentPlayerId;
            $match['winner_player_id'] = $winnerPlayerId;
            $match['ended_reason'] = $status === 'complete' ? 'victory' : null;
            $match['turn_deadline_ms'] = $turnDeadline;
            $match['action_count'] = (int) ($match['action_count'] ?? 0) + 1;
            $match['updated_at'] = $timestamp;
            return $match;
        });
        return $this->serializeMatchForPlayer($match, $playerId);
    }

    public function leaveMatch(string $matchId, string $playerId): array
    {
        $match = $this->transaction(function () use ($matchId, $playerId): array {
            $match = $this->loadMatchForPlayer($matchId, $playerId, true);
            if (($match['status'] ?? 'active') !== 'active') {
                return $match;
            }
            $players = self::decodeJson($match['players_json']);
            $state = self::decodeJson($match['state_json']);
            $side = $this->sideForPlayer($players, $playerId);
            $winnerSide = $side === 'player' ? 'enemy' : 'player';
            $winnerPlayerId = $this->playerIdForSide($players, $winnerSide);
            $state['winner'] = $winnerSide;
            $this->prependLog($state, $this->playerNameForId($players, $playerId) . ' withdrew from the engagement.');
            $timestamp = self::nowIso();
            $this->execute(
                'UPDATE matchmaking_matches SET state_json = ?, status = ?, current_player_id = NULL, winner_player_id = ?, ended_reason = ?, turn_deadline_ms = NULL, updated_at = ? WHERE match_id = ?',
                [self::encodeJson($state), 'forfeit', $winnerPlayerId, 'forfeit', $timestamp, $matchId],
            );
            $this->recordMatchEvent($matchId, $playerId, 'forfeit', ['winnerPlayerId' => $winnerPlayerId]);
            $match['state_json'] = self::encodeJson($state);
            $match['status'] = 'forfeit';
            $match['current_player_id'] = null;
            $match['winner_player_id'] = $winnerPlayerId;
            $match['ended_reason'] = 'forfeit';
            $match['turn_deadline_ms'] = null;
            $match['updated_at'] = $timestamp;
            return $match;
        });
        return $this->serializeMatchForPlayer($match, $playerId);
    }

    private function recentMatchForPlayer(string $playerId): ?array
    {
        $rows = $this->fetchAll('SELECT * FROM matchmaking_matches ORDER BY created_at_ms DESC LIMIT 25');
        foreach ($rows as $row) {
            if (($row['status'] ?? 'reserved') !== 'active' || empty($row['state_json'])) {
                continue;
            }
            $players = self::decodeJson($row['players_json']);
            if (!is_array($players)) {
                continue;
            }
            foreach ($players as $player) {
                if (is_array($player) && ($player['playerId'] ?? null) === $playerId) {
                    return [
                        'matchId' => $row['match_id'], 'createdAt' => $row['created_at'], 'updatedAt' => $row['updated_at'] ?? $row['created_at'],
                        'players' => $players, 'status' => $row['status'] ?? 'active',
                        'currentPlayerId' => $row['current_player_id'] ?? null,
                        'winnerPlayerId' => $row['winner_player_id'] ?? null,
                        'endedReason' => $row['ended_reason'] ?? null,
                        'turnDeadlineMs' => isset($row['turn_deadline_ms']) ? (int) $row['turn_deadline_ms'] : null,
                        'serverTimeMs' => self::nowMs(),
                        'state' => isset($row['state_json']) ? self::decodeJson($row['state_json']) : null,
                    ];
                }
            }
        }
        return null;
    }

    private function loadMatchForPlayer(string $matchId, string $playerId, bool $forUpdate): array
    {
        if (!preg_match('/^[0-9a-f-]{36}$/i', $matchId)) {
            throw new AppException(400, 'Invalid match ID.');
        }
        $suffix = $forUpdate ? ' FOR UPDATE' : '';
        $match = $this->fetchOne("SELECT * FROM matchmaking_matches WHERE match_id = ?{$suffix}", [$matchId]);
        if (!$match) {
            throw new AppException(404, 'Match not found.');
        }
        $players = self::decodeJson($match['players_json']);
        if ($this->sideForPlayer($players, $playerId) === null) {
            throw new AppException(403, 'This player is not in the match.');
        }
        if (empty($match['state_json'])) {
            throw new AppException(409, 'Match state is not ready.');
        }
        return $match;
    }

    private function serializeMatchForPlayer(array $match, string $playerId): array
    {
        $players = self::decodeJson($match['players_json']);
        $state = self::decodeJson($match['state_json']);
        return [
            'matchId' => $match['match_id'],
            'status' => $match['status'] ?? 'active',
            'players' => $players,
            'youAre' => $this->sideForPlayer($players, $playerId),
            'currentPlayerId' => $match['current_player_id'] ?? $this->gameRules->currentPlayerId($players, $state),
            'winnerPlayerId' => $match['winner_player_id'] ?? null,
            'endedReason' => $match['ended_reason'] ?? null,
            'turnDeadlineMs' => isset($match['turn_deadline_ms']) ? (int) $match['turn_deadline_ms'] : null,
            'serverTimeMs' => self::nowMs(),
            'state' => $state,
            'createdAt' => $match['created_at'],
            'updatedAt' => $match['updated_at'] ?? $match['created_at'],
        ];
    }

    private function sideForPlayer(array $players, string $playerId): ?string
    {
        foreach ($players as $player) {
            if (is_array($player) && ($player['playerId'] ?? null) === $playerId) {
                return (string) ($player['side'] ?? '');
            }
        }
        return null;
    }

    private function initialLastSeen(array $players, int $timestamp): array
    {
        $lastSeen = [];
        foreach ($players as $player) {
            if (is_array($player) && is_string($player['playerId'] ?? null)) {
                $lastSeen[$player['playerId']] = $timestamp;
            }
        }
        return $lastSeen;
    }

    private function touchMatchPlayer(array &$match, array $players, string $playerId): void
    {
        if ($this->sideForPlayer($players, $playerId) === null) {
            return;
        }
        $lastSeen = self::decodeJson($match['last_seen_json'] ?? '{}');
        if (!is_array($lastSeen)) {
            $lastSeen = [];
        }
        $lastSeen[$playerId] = self::nowMs();
        $match['last_seen_json'] = self::encodeJson($lastSeen);
        $this->execute('UPDATE matchmaking_matches SET last_seen_json = ?, updated_at = ? WHERE match_id = ?', [$match['last_seen_json'], self::nowIso(), $match['match_id']]);
    }

    private function enforceMatchDeadline(array &$match, array $players, array &$state): void
    {
        if (($match['status'] ?? 'active') !== 'active') {
            return;
        }
        $deadline = isset($match['turn_deadline_ms']) ? (int) $match['turn_deadline_ms'] : 0;
        $currentPlayerId = (string) ($match['current_player_id'] ?? $this->gameRules->currentPlayerId($players, $state) ?? '');
        if ($deadline > 0 && self::nowMs() <= $deadline) {
            return;
        }
        if ($currentPlayerId === '') {
            $currentPlayerId = (string) ($this->gameRules->currentPlayerId($players, $state) ?? '');
        }
        $losingSide = $this->sideForPlayer($players, $currentPlayerId);
        if ($losingSide === null) {
            return;
        }
        $winnerSide = $losingSide === 'player' ? 'enemy' : 'player';
        $winnerPlayerId = $this->playerIdForSide($players, $winnerSide);
        $state['winner'] = $winnerSide;
        $this->prependLog($state, $this->playerNameForId($players, $currentPlayerId) . ' timed out on their action clock.');
        $timestamp = self::nowIso();
        $this->execute(
            'UPDATE matchmaking_matches SET state_json = ?, status = ?, current_player_id = NULL, winner_player_id = ?, ended_reason = ?, turn_deadline_ms = NULL, updated_at = ? WHERE match_id = ?',
            [self::encodeJson($state), 'timeout', $winnerPlayerId, 'timeout', $timestamp, $match['match_id']],
        );
        $this->recordMatchEvent($match['match_id'], $currentPlayerId, 'timeout', ['winnerPlayerId' => $winnerPlayerId, 'deadlineMs' => $deadline]);
        $match['state_json'] = self::encodeJson($state);
        $match['status'] = 'timeout';
        $match['current_player_id'] = null;
        $match['winner_player_id'] = $winnerPlayerId;
        $match['ended_reason'] = 'timeout';
        $match['turn_deadline_ms'] = null;
        $match['updated_at'] = $timestamp;
    }

    private function playerIdForSide(array $players, string $side): ?string
    {
        foreach ($players as $player) {
            if (is_array($player) && ($player['side'] ?? null) === $side) {
                return is_string($player['playerId'] ?? null) ? $player['playerId'] : null;
            }
        }
        return null;
    }

    private function playerNameForId(array $players, string $playerId): string
    {
        foreach ($players as $player) {
            if (is_array($player) && ($player['playerId'] ?? null) === $playerId) {
                return (string) ($player['playerName'] ?? 'A rival pilot');
            }
        }
        return 'A rival pilot';
    }

    private function prependLog(array &$state, string $entry): void
    {
        $log = is_array($state['log'] ?? null) ? $state['log'] : [];
        array_unshift($log, $entry);
        $state['log'] = array_slice($log, 0, 9);
    }

    private function recordMatchEvent(string $matchId, ?string $playerId, string $eventType, array $payload): void
    {
        $timestamp = self::nowIso();
        $this->execute(
            'INSERT INTO match_events (match_id, player_id, event_type, payload_json, created_at, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)',
            [$matchId, $playerId, $eventType, self::encodeJson($payload), $timestamp, self::nowMs()],
        );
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
            if (!$this->columnExists('decks', 'modifier_ids_json')) {
                $this->execute('ALTER TABLE decks ADD modifier_ids_json JSON NULL AFTER card_ids_json');
            }
        } catch (Throwable $error) {
            // Schema import errors are surfaced by the route that needed the table. This keeps health checks readable on partial installs.
            error_log('Astral Rift deck schema migration warning: ' . $error->getMessage());
        }
        try {
            $this->migrateMatchStateStorage();
        } catch (Throwable $error) {
            error_log('Astral Rift match schema migration warning: ' . $error->getMessage());
        }
        try {
            $this->migrateLeaderboardStorage();
        } catch (Throwable $error) {
            error_log('Astral Rift leaderboard schema migration warning: ' . $error->getMessage());
        }
        try {
            $this->migrateUserSettings();
        } catch (Throwable $error) {
            error_log('Astral Rift settings schema migration warning: ' . $error->getMessage());
        }
        try {
            $this->execute(
                "INSERT INTO schema_meta (meta_key, meta_value) VALUES ('schema_version', '7') "
                . 'ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)',
            );
        } catch (Throwable $error) {
            error_log('Astral Rift schema version migration warning: ' . $error->getMessage());
        }
    }

    private function indexExists(string $table, string $index): bool
    {
        return $this->fetchOne("SHOW INDEX FROM {$table} WHERE Key_name = ?", [$index]) !== null;
    }

    private function columnExists(string $table, string $column): bool
    {
        return $this->fetchOne("SHOW COLUMNS FROM {$table} LIKE ?", [$column]) !== null;
    }

    private function migrateUserSettings(): void
    {
        $this->execute(
            'CREATE TABLE IF NOT EXISTS user_settings ('
            . 'user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY, '
            . 'help_mode TINYINT(1) NOT NULL DEFAULT 0, auto_end_turn TINYINT(1) NOT NULL DEFAULT 0, '
            . 'opponent_play_speed DECIMAL(4,2) NOT NULL DEFAULT 1.00, '
            . 'updated_at VARCHAR(32) NOT NULL, '
            . 'CONSTRAINT user_settings_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE'
            . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
        );
        if (!$this->columnExists('user_settings', 'help_mode')) {
            $this->execute('ALTER TABLE user_settings ADD help_mode TINYINT(1) NOT NULL DEFAULT 0');
        }
        if (!$this->columnExists('user_settings', 'auto_end_turn')) {
            $this->execute('ALTER TABLE user_settings ADD auto_end_turn TINYINT(1) NOT NULL DEFAULT 0');
        }
        if (!$this->columnExists('user_settings', 'opponent_play_speed')) {
            $this->execute('ALTER TABLE user_settings ADD opponent_play_speed DECIMAL(4,2) NOT NULL DEFAULT 1.00 AFTER auto_end_turn');
        }
        if (!$this->columnExists('user_settings', 'updated_at')) {
            $this->execute('ALTER TABLE user_settings ADD updated_at VARCHAR(32) NOT NULL');
        }
        $this->execute(
            'INSERT INTO user_settings (user_id, updated_at) SELECT id, ? FROM users '
            . 'ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)',
            [self::nowIso()],
        );
    }

    private function migrateMatchStateStorage(): void
    {
        if (!$this->columnExists('matchmaking_matches', 'state_json')) {
            $this->execute('ALTER TABLE matchmaking_matches ADD state_json JSON NULL AFTER players_json');
        }
        if (!$this->columnExists('matchmaking_matches', 'status')) {
            $this->execute("ALTER TABLE matchmaking_matches ADD status VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'reserved' AFTER state_json");
        }
        if (!$this->columnExists('matchmaking_matches', 'current_player_id')) {
            $this->execute('ALTER TABLE matchmaking_matches ADD current_player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER status');
        }
        if (!$this->columnExists('matchmaking_matches', 'winner_player_id')) {
            $this->execute('ALTER TABLE matchmaking_matches ADD winner_player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER current_player_id');
        }
        if (!$this->columnExists('matchmaking_matches', 'ended_reason')) {
            $this->execute('ALTER TABLE matchmaking_matches ADD ended_reason VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER winner_player_id');
        }
        if (!$this->columnExists('matchmaking_matches', 'turn_deadline_ms')) {
            $this->execute('ALTER TABLE matchmaking_matches ADD turn_deadline_ms BIGINT UNSIGNED NULL AFTER ended_reason');
        }
        if (!$this->columnExists('matchmaking_matches', 'last_seen_json')) {
            $this->execute('ALTER TABLE matchmaking_matches ADD last_seen_json JSON NULL AFTER turn_deadline_ms');
        }
        if (!$this->columnExists('matchmaking_matches', 'action_count')) {
            $this->execute('ALTER TABLE matchmaking_matches ADD action_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER last_seen_json');
        }
        if (!$this->columnExists('matchmaking_matches', 'updated_at')) {
            $this->execute('ALTER TABLE matchmaking_matches ADD updated_at VARCHAR(32) NOT NULL DEFAULT \'\' AFTER created_at');
            $this->execute('UPDATE matchmaking_matches SET updated_at = created_at WHERE updated_at = \'\'');
        }
        $this->execute(
            'CREATE TABLE IF NOT EXISTS match_events ('
            . 'id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, '
            . 'match_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, '
            . 'player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL, '
            . 'event_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, '
            . 'payload_json JSON NULL, created_at VARCHAR(32) NOT NULL, created_at_ms BIGINT UNSIGNED NOT NULL, '
            . 'KEY match_events_match_idx (match_id, created_at_ms), '
            . 'CONSTRAINT match_events_match_fk FOREIGN KEY (match_id) REFERENCES matchmaking_matches(match_id) ON DELETE CASCADE'
            . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
        );
        $this->execute("UPDATE matchmaking_matches SET status = 'reserved' WHERE state_json IS NULL AND status = 'active'");
    }

    private function migrateLeaderboardStorage(): void
    {
        $skillColumns = [
            'pve_mmr' => 'INT UNSIGNED NOT NULL DEFAULT 1000',
            'pve_matches' => 'INT UNSIGNED NOT NULL DEFAULT 0',
            'pve_wins' => 'INT UNSIGNED NOT NULL DEFAULT 0',
            'pve_losses' => 'INT UNSIGNED NOT NULL DEFAULT 0',
            'pvp_mmr' => 'INT UNSIGNED NOT NULL DEFAULT 1000',
            'pvp_matches' => 'INT UNSIGNED NOT NULL DEFAULT 0',
            'pvp_wins' => 'INT UNSIGNED NOT NULL DEFAULT 0',
            'pvp_losses' => 'INT UNSIGNED NOT NULL DEFAULT 0',
        ];
        foreach ($skillColumns as $column => $definition) {
            if (!$this->columnExists('user_progress', $column)) {
                $this->execute("ALTER TABLE user_progress ADD {$column} {$definition}");
            }
        }
        $this->execute('UPDATE user_progress SET pve_mmr = LEAST(3000, 1000 + FLOOR(rank_points / 5)) WHERE pve_matches = 0');
        $this->execute('UPDATE user_progress SET pvp_mmr = LEAST(3000, 1000 + FLOOR(rank_points / 5)) WHERE pvp_matches = 0');
        $this->execute(
            'CREATE TABLE IF NOT EXISTS user_class_progress ('
            . 'user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, '
            . 'class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, '
            . 'rank_points INT UNSIGNED NOT NULL DEFAULT 0, matches_played INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'wins INT UNSIGNED NOT NULL DEFAULT 0, losses INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'pve_mmr INT UNSIGNED NOT NULL DEFAULT 1000, pve_matches INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'pve_wins INT UNSIGNED NOT NULL DEFAULT 0, pve_losses INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'pvp_mmr INT UNSIGNED NOT NULL DEFAULT 1000, pvp_matches INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'pvp_wins INT UNSIGNED NOT NULL DEFAULT 0, pvp_losses INT UNSIGNED NOT NULL DEFAULT 0, updated_at VARCHAR(32) NOT NULL, '
            . 'PRIMARY KEY (user_id, class_id), KEY user_class_progress_rank_idx (class_id, rank_points DESC, wins DESC), '
            . 'KEY user_class_progress_pve_idx (class_id, pve_mmr DESC, pve_wins DESC), '
            . 'KEY user_class_progress_pvp_idx (class_id, pvp_mmr DESC, pvp_wins DESC), '
            . 'CONSTRAINT user_class_progress_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE'
            . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
        );
        foreach ($skillColumns as $column => $definition) {
            if (!$this->columnExists('user_class_progress', $column)) {
                $this->execute("ALTER TABLE user_class_progress ADD {$column} {$definition}");
            }
        }
        $this->execute('UPDATE user_class_progress SET pve_mmr = LEAST(3000, 1000 + FLOOR(rank_points / 5)) WHERE pve_matches = 0');
        $this->execute('UPDATE user_class_progress SET pvp_mmr = LEAST(3000, 1000 + FLOOR(rank_points / 5)) WHERE pvp_matches = 0');
        if (!$this->indexExists('user_class_progress', 'user_class_progress_pve_idx')) {
            $this->execute('ALTER TABLE user_class_progress ADD KEY user_class_progress_pve_idx (class_id, pve_mmr DESC, pve_wins DESC)');
        }
        if (!$this->indexExists('user_class_progress', 'user_class_progress_pvp_idx')) {
            $this->execute('ALTER TABLE user_class_progress ADD KEY user_class_progress_pvp_idx (class_id, pvp_mmr DESC, pvp_wins DESC)');
        }
        $this->execute(
            'CREATE TABLE IF NOT EXISTS leaderboard_entries ('
            . 'scope VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, '
            . "class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'global', "
            . 'user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, display_name VARCHAR(32) NOT NULL, '
            . 'rank_points INT UNSIGNED NOT NULL DEFAULT 0, matches_played INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'wins INT UNSIGNED NOT NULL DEFAULT 0, losses INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'pve_mmr INT UNSIGNED NOT NULL DEFAULT 1000, pve_matches INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'pve_wins INT UNSIGNED NOT NULL DEFAULT 0, pve_losses INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'pvp_mmr INT UNSIGNED NOT NULL DEFAULT 1000, pvp_matches INT UNSIGNED NOT NULL DEFAULT 0, '
            . 'pvp_wins INT UNSIGNED NOT NULL DEFAULT 0, pvp_losses INT UNSIGNED NOT NULL DEFAULT 0, updated_at VARCHAR(32) NOT NULL, '
            . 'PRIMARY KEY (scope, user_id, class_id), KEY leaderboard_rank_idx (scope, class_id, rank_points DESC, wins DESC, matches_played ASC), '
            . 'KEY leaderboard_pve_idx (scope, class_id, pve_mmr DESC, pve_wins DESC, pve_matches ASC), '
            . 'KEY leaderboard_pvp_idx (scope, class_id, pvp_mmr DESC, pvp_wins DESC, pvp_matches ASC), '
            . 'CONSTRAINT leaderboard_entries_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE'
            . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
        );
        foreach ($skillColumns as $column => $definition) {
            if (!$this->columnExists('leaderboard_entries', $column)) {
                $this->execute("ALTER TABLE leaderboard_entries ADD {$column} {$definition}");
            }
        }
        if (!$this->indexExists('leaderboard_entries', 'leaderboard_pve_idx')) {
            $this->execute('ALTER TABLE leaderboard_entries ADD KEY leaderboard_pve_idx (scope, class_id, pve_mmr DESC, pve_wins DESC, pve_matches ASC)');
        }
        if (!$this->indexExists('leaderboard_entries', 'leaderboard_pvp_idx')) {
            $this->execute('ALTER TABLE leaderboard_entries ADD KEY leaderboard_pvp_idx (scope, class_id, pvp_mmr DESC, pvp_wins DESC, pvp_matches ASC)');
        }
        $this->seedLeaderboardEntries();
    }

    private function seedLeaderboardEntries(): void
    {
        $timestamp = self::nowIso();
        $this->execute(
            'INSERT INTO leaderboard_entries (scope, class_id, user_id, display_name, rank_points, matches_played, wins, losses, '
            . 'pve_mmr, pve_matches, pve_wins, pve_losses, pvp_mmr, pvp_matches, pvp_wins, pvp_losses, updated_at) '
            . "SELECT 'global', 'global', users.id, users.display_name, user_progress.rank_points, user_progress.matches_played, "
            . 'user_progress.wins, user_progress.losses, user_progress.pve_mmr, user_progress.pve_matches, user_progress.pve_wins, user_progress.pve_losses, '
            . 'user_progress.pvp_mmr, user_progress.pvp_matches, user_progress.pvp_wins, user_progress.pvp_losses, ? '
            . 'FROM users JOIN user_progress ON user_progress.user_id = users.id '
            . 'ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), rank_points = VALUES(rank_points), matches_played = VALUES(matches_played), '
            . 'wins = VALUES(wins), losses = VALUES(losses), pve_mmr = VALUES(pve_mmr), pve_matches = VALUES(pve_matches), '
            . 'pve_wins = VALUES(pve_wins), pve_losses = VALUES(pve_losses), pvp_mmr = VALUES(pvp_mmr), pvp_matches = VALUES(pvp_matches), '
            . 'pvp_wins = VALUES(pvp_wins), pvp_losses = VALUES(pvp_losses), updated_at = VALUES(updated_at)',
            [$timestamp],
        );
        $this->execute(
            'INSERT INTO leaderboard_entries (scope, class_id, user_id, display_name, rank_points, matches_played, wins, losses, '
            . 'pve_mmr, pve_matches, pve_wins, pve_losses, pvp_mmr, pvp_matches, pvp_wins, pvp_losses, updated_at) '
            . "SELECT 'class', user_class_progress.class_id, users.id, users.display_name, user_class_progress.rank_points, "
            . 'user_class_progress.matches_played, user_class_progress.wins, user_class_progress.losses, user_class_progress.pve_mmr, '
            . 'user_class_progress.pve_matches, user_class_progress.pve_wins, user_class_progress.pve_losses, user_class_progress.pvp_mmr, '
            . 'user_class_progress.pvp_matches, user_class_progress.pvp_wins, user_class_progress.pvp_losses, ? '
            . 'FROM users JOIN user_class_progress ON user_class_progress.user_id = users.id '
            . 'ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), rank_points = VALUES(rank_points), matches_played = VALUES(matches_played), '
            . 'wins = VALUES(wins), losses = VALUES(losses), pve_mmr = VALUES(pve_mmr), pve_matches = VALUES(pve_matches), '
            . 'pve_wins = VALUES(pve_wins), pve_losses = VALUES(pve_losses), pvp_mmr = VALUES(pvp_mmr), pvp_matches = VALUES(pvp_matches), '
            . 'pvp_wins = VALUES(pvp_wins), pvp_losses = VALUES(pvp_losses), updated_at = VALUES(updated_at)',
            [$timestamp],
        );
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
                    'cardIds' => $this->normalizeDeckCardIds($classId, self::decodeJson($row['card_ids_json'])),
                    'modifierIds' => array_values(array_filter(
                        self::decodeJson($row['modifier_ids_json'] ?? '[]'),
                        fn(mixed $modifierId): bool => is_string($modifierId) && $this->gameData->itemType($modifierId) === 'modifier' && $this->gameData->itemClass($modifierId) === $classId,
                    )),
                    'updatedAt' => $row['updated_at'],
                ];
                $customDecks[] = $deck;
                if ((bool) $row['is_equipped']) {
                    $equipped = $deck;
                }
            }
            $defaultId = "default-{$classId}";
            $custom = $equipped ?? ($customDecks[0] ?? null);
            $result[$classId] = [
                'default' => ['id' => $defaultId, 'name' => 'Standard Issue', 'classId' => $classId, 'cardIds' => GameData::DEFAULT_DECKS[$classId], 'modifierIds' => []],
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

    private function normalizeModifierIds(string $userId, string $classId, array $modifierIds): array
    {
        $owned = [];
        foreach ($this->fetchAll('SELECT card_id, quantity FROM inventory WHERE user_id = ?', [$userId]) as $row) {
            $itemId = (string) $row['card_id'];
            if ((int) $row['quantity'] > 0 && $this->gameData->itemType($itemId) === 'modifier' && $this->gameData->itemClass($itemId) === $classId) {
                $owned[$itemId] = true;
            }
        }
        $valid = [];
        foreach ($modifierIds as $modifierId) {
            if (!is_string($modifierId) || isset($valid[$modifierId])) {
                continue;
            }
            if (!isset($owned[$modifierId])) {
                throw new AppException(400, "Modifier {$modifierId} is not available.");
            }
            $valid[$modifierId] = true;
            if (count($valid) >= 3) {
                break;
            }
        }
        return array_keys($valid);
    }

    private function addInventory(string $userId, string $cardId, int $quantity, string $source): void
    {
        $this->execute(
            'INSERT INTO inventory (user_id, card_id, quantity, source, acquired_at) VALUES (?, ?, ?, ?, ?) '
            . 'ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity), source = VALUES(source), acquired_at = VALUES(acquired_at)',
            [$userId, $cardId, $quantity, $source, self::nowIso()],
        );
    }

    private function updateLeaderboardStats(string $userId, string $classId, int $rankPoints, bool $won, string $mode): void
    {
        $timestamp = self::nowIso();
        $progress = $this->fetchOne('SELECT * FROM user_progress WHERE user_id = ? FOR UPDATE', [$userId]) ?? [];
        $classProgress = $this->fetchOne(
            'SELECT * FROM user_class_progress WHERE user_id = ? AND class_id = ? FOR UPDATE',
            [$userId, $classId],
        ) ?? [];
        $globalRating = $this->nextSkillRating($progress, $mode, $won, (int) ($progress['rank_points'] ?? 0));
        $classRating = $this->nextSkillRating($classProgress, $mode, $won, (int) ($classProgress['rank_points'] ?? 0) + $rankPoints);
        $modeMatches = "{$mode}_matches";
        $modeWins = "{$mode}_wins";
        $modeLosses = "{$mode}_losses";
        $modeMmr = "{$mode}_mmr";
        $this->execute(
            "UPDATE user_progress SET {$modeMmr} = ?, {$modeMatches} = {$modeMatches} + 1, {$modeWins} = {$modeWins} + ?, {$modeLosses} = {$modeLosses} + ? WHERE user_id = ?",
            [$globalRating, $won ? 1 : 0, $won ? 0 : 1, $userId],
        );
        $classSkill = [
            'pve_mmr' => (int) ($classProgress['pve_mmr'] ?? 1000),
            'pve_matches' => 0,
            'pve_wins' => 0,
            'pve_losses' => 0,
            'pvp_mmr' => (int) ($classProgress['pvp_mmr'] ?? 1000),
            'pvp_matches' => 0,
            'pvp_wins' => 0,
            'pvp_losses' => 0,
        ];
        $classSkill[$modeMmr] = $classRating;
        $classSkill[$modeMatches] = 1;
        $classSkill[$modeWins] = $won ? 1 : 0;
        $classSkill[$modeLosses] = $won ? 0 : 1;
        $this->execute(
            'INSERT INTO user_class_progress (user_id, class_id, rank_points, matches_played, wins, losses, '
            . 'pve_mmr, pve_matches, pve_wins, pve_losses, pvp_mmr, pvp_matches, pvp_wins, pvp_losses, updated_at) '
            . 'VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE rank_points = rank_points + VALUES(rank_points), '
            . 'matches_played = matches_played + 1, wins = wins + VALUES(wins), losses = losses + VALUES(losses), '
            . "{$modeMmr} = VALUES({$modeMmr}), {$modeMatches} = {$modeMatches} + VALUES({$modeMatches}), "
            . "{$modeWins} = {$modeWins} + VALUES({$modeWins}), {$modeLosses} = {$modeLosses} + VALUES({$modeLosses}), updated_at = VALUES(updated_at)",
            [
                $userId, $classId, $rankPoints, $won ? 1 : 0, $won ? 0 : 1,
                $classSkill['pve_mmr'], $classSkill['pve_matches'], $classSkill['pve_wins'], $classSkill['pve_losses'],
                $classSkill['pvp_mmr'], $classSkill['pvp_matches'], $classSkill['pvp_wins'], $classSkill['pvp_losses'],
                $timestamp,
            ],
        );
        $user = $this->fetchOne('SELECT display_name FROM users WHERE id = ?', [$userId]);
        $displayName = (string) ($user['display_name'] ?? 'Vector Pilot');
        $progress = $this->fetchOne('SELECT * FROM user_progress WHERE user_id = ?', [$userId]);
        if ($progress) {
            $this->upsertLeaderboardEntry('global', 'global', $userId, $displayName, $progress, $timestamp);
        }
        $classProgress = $this->fetchOne(
            'SELECT * FROM user_class_progress WHERE user_id = ? AND class_id = ?',
            [$userId, $classId],
        );
        if ($classProgress) {
            $this->upsertLeaderboardEntry('class', $classId, $userId, $displayName, $classProgress, $timestamp);
        }
    }

    private function upsertLeaderboardEntry(string $scope, ?string $classId, string $userId, string $displayName, array $stats, string $timestamp): void
    {
        $this->execute(
            'INSERT INTO leaderboard_entries (scope, class_id, user_id, display_name, rank_points, matches_played, wins, losses, '
            . 'pve_mmr, pve_matches, pve_wins, pve_losses, pvp_mmr, pvp_matches, pvp_wins, pvp_losses, updated_at) '
            . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), '
            . 'rank_points = VALUES(rank_points), matches_played = VALUES(matches_played), wins = VALUES(wins), '
            . 'losses = VALUES(losses), pve_mmr = VALUES(pve_mmr), pve_matches = VALUES(pve_matches), '
            . 'pve_wins = VALUES(pve_wins), pve_losses = VALUES(pve_losses), pvp_mmr = VALUES(pvp_mmr), '
            . 'pvp_matches = VALUES(pvp_matches), pvp_wins = VALUES(pvp_wins), pvp_losses = VALUES(pvp_losses), updated_at = VALUES(updated_at)',
            [
                $scope, $classId, $userId, $displayName, (int) $stats['rank_points'], (int) $stats['matches_played'],
                (int) $stats['wins'], (int) $stats['losses'],
                (int) ($stats['pve_mmr'] ?? 1000), (int) ($stats['pve_matches'] ?? 0), (int) ($stats['pve_wins'] ?? 0), (int) ($stats['pve_losses'] ?? 0),
                (int) ($stats['pvp_mmr'] ?? 1000), (int) ($stats['pvp_matches'] ?? 0), (int) ($stats['pvp_wins'] ?? 0), (int) ($stats['pvp_losses'] ?? 0),
                $timestamp,
            ],
        );
    }

    private function nextSkillRating(array $stats, string $mode, bool $won, int $rankPoints): int
    {
        $matches = (int) ($stats["{$mode}_matches"] ?? 0);
        $current = $matches > 0 ? (int) ($stats["{$mode}_mmr"] ?? 1000) : 1000 + min(900, intdiv(max(0, $rankPoints), 5));
        $step = max(10, 32 - min(18, intdiv($matches, 8)));
        return max(100, min(3000, $current + ($won ? $step : -$step)));
    }

    private function skillRatingFromRow(array $row, string $mode): array
    {
        return [
            'rating' => (int) ($row["{$mode}_mmr"] ?? 1000),
            'matches' => (int) ($row["{$mode}_matches"] ?? 0),
            'wins' => (int) ($row["{$mode}_wins"] ?? 0),
            'losses' => (int) ($row["{$mode}_losses"] ?? 0),
        ];
    }

    private function chooseMatchDrop(string $classId): array
    {
        $roll = random_int(0, 999);
        $rarity = $roll < 700 ? 'rare' : ($roll < 950 ? 'legendary' : 'exotic');
        $all = random_int(0, 99) < 22
            ? $this->gameData->modifiersForClass($classId)
            : $this->gameData->rewardCardsForClass($classId);
        $pool = array_values(array_filter($all, static fn(array $card): bool => $card['rarity'] === $rarity));
        if (!$pool) {
            $pool = $all;
        }
        if (!$pool) {
            throw new AppException(500, 'No reward cards are configured for this class.');
        }
        $card = $pool[random_int(0, count($pool) - 1)];
        return [
            'cardId' => $card['id'], 'itemType' => $this->gameData->itemType((string) $card['id']), 'rarity' => $card['rarity'],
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
