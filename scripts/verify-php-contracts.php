<?php
declare(strict_types=1);

use AstralRift\GameData;
use AstralRift\GoogleVerifier;

require_once __DIR__ . '/../api/src/AppException.php';
require_once __DIR__ . '/../api/src/GameData.php';
require_once __DIR__ . '/../api/src/GoogleVerifier.php';

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

$gameData = new GameData(__DIR__ . '/../data/reward-cards.json');
$rarityCounts = [];
foreach (GameData::CLASS_IDS as $classId) {
    $cards = $gameData->rewardCardsForClass($classId);
    $counts = array_count_values(array_column($cards, 'rarity'));
    check(count($cards) === 19, "{$classId} must have 19 reward cards.");
    check(count(GameData::DEFAULT_DECKS[$classId]) === 24, "{$classId} default deck must have 24 cards.");
    check(($counts['rare'] ?? 0) === 8, "{$classId} must have eight Rare cards.");
    check(($counts['legendary'] ?? 0) === 7, "{$classId} must have seven Legendary cards.");
    check(($counts['exotic'] ?? 0) === 4, "{$classId} must have four Exotic cards.");
    $rarityCounts[$classId] = $counts;
}

$schema = (string) file_get_contents(__DIR__ . '/../api/schema.sql');
$requiredTables = [
    'users', 'sessions', 'oauth_accounts', 'oauth_nonces', 'auth_rate_limits', 'user_progress',
    'inventory', 'decks', 'quests', 'user_class_quests', 'match_rewards', 'matchmaking_queue',
    'matchmaking_matches', 'schema_meta',
];
foreach ($requiredTables as $table) {
    check((bool) preg_match('/CREATE TABLE IF NOT EXISTS\s+' . preg_quote($table, '/') . '\s*\(/i', $schema), "Missing MySQL table: {$table}");
}
check(!str_contains($schema, 'decks_user_class_unique'), 'Deck schema must not restrict users to one custom deck per class.');
check(str_contains($schema, 'decks_user_class_name_unique'), 'Deck schema must enforce unique custom deck names per class.');

$entryPoint = (string) file_get_contents(__DIR__ . '/../api/index.php');
$requiredRoutes = [
    '/health', '/auth/session', '/auth/google/status', '/auth/google/config', '/auth/google',
    '/auth/register', '/auth/login', '/auth/logout', '/profile', '/profile/avatar',
    '/progression/matches', '/matchmaking/queue', '/matchmaking/join',
];
foreach ($requiredRoutes as $route) {
    check(str_contains($entryPoint, $route), "Missing API route: {$route}");
}

$google = new GoogleVerifier('');
check($google->available() === false, 'Google verification must be disabled without a client ID.');

echo json_encode([
    'ok' => true,
    'phpVersion' => PHP_VERSION,
    'schemaTables' => count($requiredTables),
    'apiRoutes' => count($requiredRoutes),
    'rewardRarities' => $rarityCounts,
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), PHP_EOL;
