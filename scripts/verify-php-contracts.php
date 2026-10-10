<?php
declare(strict_types=1);

use AstralRift\GameData;
use AstralRift\GoogleVerifier;

require_once __DIR__ . '/../api/src/AppException.php';
require_once __DIR__ . '/../api/src/GameData.php';
require_once __DIR__ . '/../api/src/GameRules.php';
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
    $modifiers = $gameData->modifiersForClass($classId);
    $counts = array_count_values(array_column($cards, 'rarity'));
    check(count($cards) === 37, "{$classId} must have 37 reward cards.");
    check(count($modifiers) === 6, "{$classId} must have 6 class passives.");
    check(count(GameData::DEFAULT_DECKS[$classId]) === 24, "{$classId} default deck must have 24 cards.");
    check(($counts['rare'] ?? 0) === 17, "{$classId} must have seventeen Rare cards.");
    check(($counts['legendary'] ?? 0) === 13, "{$classId} must have thirteen Legendary cards.");
    check(($counts['exotic'] ?? 0) === 7, "{$classId} must have seven Exotic cards.");
    $rarityCounts[$classId] = $counts;
}

$schema = (string) file_get_contents(__DIR__ . '/../api/schema.sql');
$requiredTables = [
    'roles', 'users', 'sessions', 'oauth_accounts', 'oauth_nonces', 'auth_rate_limits', 'user_progress', 'user_settings',
    'inventory', 'decks', 'quests', 'user_class_quests', 'match_rewards', 'user_class_progress',
    'leaderboard_entries', 'matchmaking_queue', 'matchmaking_matches', 'match_events', 'acquirable_assets',
    'user_entitlements', 'schema_meta',
];
foreach ($requiredTables as $table) {
    check((bool) preg_match('/CREATE TABLE IF NOT EXISTS\s+' . preg_quote($table, '/') . '\s*\(/i', $schema), "Missing MySQL table: {$table}");
}
check(!str_contains($schema, 'decks_user_class_unique'), 'Deck schema must not restrict users to one custom deck per class.');
check(str_contains($schema, 'decks_user_class_name_unique'), 'Deck schema must enforce unique custom deck names per class.');
foreach (['pve_mmr', 'pve_matches', 'pve_wins', 'pve_losses', 'pvp_mmr', 'pvp_matches', 'pvp_wins', 'pvp_losses'] as $skillColumn) {
    check(str_contains($schema, $skillColumn), "Missing skill column: {$skillColumn}");
}
check(str_contains($schema, 'leaderboard_pve_idx'), 'Leaderboard schema must index PvE skill.');
check(str_contains($schema, 'leaderboard_pvp_idx'), 'Leaderboard schema must index PvP skill.');
check(str_contains($schema, 'help_mode'), 'Settings schema must store Help Mode.');
check(str_contains($schema, 'auto_end_turn'), 'Settings schema must store Auto End Turn.');
check(str_contains($schema, 'opponent_play_speed'), 'Settings schema must store opponent play speed.');
check(str_contains($schema, 'modifier_ids_json'), 'Deck schema must store equipped modifier IDs.');
check(str_contains($schema, 'drop_awarded'), 'Match rewards schema must support no-drop match results.');
check(str_contains($schema, 'reward_card_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NULL'), 'Match rewards must allow nullable reward cards.');
check(str_contains($schema, 'acquirable_assets_type_slug_unique'), 'Acquirable assets must enforce type/slug uniqueness.');
check(str_contains($schema, 'user_entitlements_asset_fk'), 'User entitlements must reference acquirable assets.');
check(str_contains($schema, "VALUES ('schema_version', '9')"), 'Schema version must be 9.');

$entryPoint = (string) file_get_contents(__DIR__ . '/../api/index.php');
$requiredRoutes = [
    '/health', '/auth/session', '/auth/google/status', '/auth/google/config', '/auth/google',
    '/auth/register', '/auth/login', '/auth/logout', '/profile', '/profile/settings', '/profile/avatar', '/admin/users',
    '/progression/matches', '/leaderboards', '/matchmaking/queue', '/matchmaking/join', '/matches/', '/leave',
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
