<?php
declare(strict_types=1);

use AstralRift\AppException;
use AstralRift\GameData;
use AstralRift\GoogleVerifier;
use AstralRift\Repository;

require_once __DIR__ . '/src/AppException.php';
require_once __DIR__ . '/src/GameData.php';
require_once __DIR__ . '/src/GameRules.php';
require_once __DIR__ . '/src/GoogleVerifier.php';
require_once __DIR__ . '/src/Repository.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');

function jsonResponse(mixed $payload, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    exit;
}

function requestBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return [];
    }
    if (strlen($raw) > 65536) {
        throw new AppException(413, 'Request body is too large.');
    }
    $body = json_decode($raw, true);
    if (!is_array($body)) {
        throw new AppException(400, 'Request body must be valid JSON.');
    }
    return $body;
}

function config(): array
{
    $base = [
        'database' => [
            'host' => getenv('ASTRAL_DB_HOST') ?: 'localhost',
            'port' => (int) (getenv('ASTRAL_DB_PORT') ?: 3306),
            'name' => getenv('ASTRAL_DB_NAME') ?: '',
            'username' => getenv('ASTRAL_DB_USER') ?: '',
            'password' => getenv('ASTRAL_DB_PASSWORD') ?: '',
        ],
        'google_client_id' => getenv('GOOGLE_CLIENT_ID') ?: '',
        'cookie_path' => getenv('ASTRAL_COOKIE_PATH') ?: '/',
        'production' => (getenv('ASTRAL_ENV') ?: 'production') === 'production',
    ];
    $localPath = __DIR__ . '/config.local.php';
    if (is_file($localPath)) {
        $local = require $localPath;
        if (!is_array($local)) {
            throw new AppException(500, 'API configuration is invalid.');
        }
        $base = array_replace_recursive($base, $local);
    }
    return $base;
}

function database(array $settings): PDO
{
    foreach (['host', 'name', 'username'] as $required) {
        if (!is_string($settings[$required] ?? null) || trim($settings[$required]) === '') {
            throw new AppException(503, 'Database configuration is incomplete.');
        }
    }
    if (!extension_loaded('pdo_mysql')) {
        throw new AppException(503, 'PDO MySQL is unavailable on this server.');
    }
    $dsn = sprintf(
        'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
        $settings['host'],
        (int) ($settings['port'] ?? 3306),
        $settings['name'],
    );
    return new PDO($dsn, (string) $settings['username'], (string) ($settings['password'] ?? ''), [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_STRINGIFY_FETCHES => false,
    ]);
}

function sessionCookie(array $configuration): ?string
{
    return isset($_COOKIE['astral_session']) && is_string($_COOKIE['astral_session'])
        ? $_COOKIE['astral_session']
        : null;
}

function setSessionCookie(string $token, array $configuration): void
{
    $secure = (bool) $configuration['production'] || (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
    setcookie('astral_session', $token, [
        'expires' => time() + 7 * 24 * 60 * 60,
        'path' => (string) ($configuration['cookie_path'] ?? '/'),
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
}

function clearSessionCookie(array $configuration): void
{
    $secure = (bool) $configuration['production'] || (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
    setcookie('astral_session', '', [
        'expires' => time() - 3600,
        'path' => (string) ($configuration['cookie_path'] ?? '/'),
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
}

function requireUser(Repository $repository, array $configuration): string
{
    $userId = $repository->userIdForSession(sessionCookie($configuration));
    if (!$userId) {
        throw new AppException(401, 'Sign in to access this resource.');
    }
    return $userId;
}

function validAvatar(string $mime, string $body): bool
{
    if ($mime === 'image/png') {
        return strlen($body) >= 8 && substr($body, 0, 8) === "\x89PNG\r\n\x1a\n";
    }
    if ($mime === 'image/jpeg') {
        return strlen($body) >= 3 && substr($body, 0, 3) === "\xff\xd8\xff";
    }
    if ($mime === 'image/webp') {
        return strlen($body) >= 12 && substr($body, 0, 4) === 'RIFF' && substr($body, 8, 4) === 'WEBP';
    }
    return false;
}

try {
    $configuration = config();
    $google = new GoogleVerifier((string) ($configuration['google_client_id'] ?? ''));
    $route = isset($_GET['route']) && is_string($_GET['route']) ? '/' . ltrim($_GET['route'], '/') : '/health';
    $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));

    if ($method === 'GET' && $route === '/auth/google/status') {
        jsonResponse(['enabled' => $google->available()]);
    }
    if ($method === 'GET' && $route === '/auth/session' && sessionCookie($configuration) === null) {
        jsonResponse(['profile' => null]);
    }

    $pdo = database($configuration['database']);
    $gameData = new GameData(dirname(__DIR__) . '/data/reward-cards.json');
    $repository = new Repository($pdo, $gameData, (string) ($_SERVER['SCRIPT_NAME'] ?? '/api/index.php'));

    if ($method === 'GET' && $route === '/health') {
        jsonResponse([
            'ok' => true,
            'runtime' => 'php-mysql',
            'phpVersion' => PHP_VERSION,
            'schemaVersion' => $repository->schemaVersion(),
            'googleEnabled' => $google->available(),
        ]);
    }
    if ($method === 'GET' && $route === '/auth/session') {
        try {
            $userId = $repository->userIdForSession(sessionCookie($configuration));
            jsonResponse(['profile' => $userId ? $repository->buildProfile($userId) : null]);
        } catch (PDOException $error) {
            error_log('Astral Rift session hydration warning: ' . $error->getMessage());
            clearSessionCookie($configuration);
            jsonResponse(['profile' => null, 'warning' => 'Stored session could not be restored.']);
        }
    }
    if ($method === 'GET' && $route === '/auth/google/status') {
        jsonResponse(['enabled' => $google->available()]);
    }
    if ($method === 'GET' && $route === '/auth/google/config') {
        if (!$google->available()) {
            throw new AppException(503, 'Google sign-in is not configured or its PHP extensions are unavailable.');
        }
        jsonResponse(['clientId' => $configuration['google_client_id'], 'nonce' => $repository->createGoogleNonce()]);
    }
    if ($method === 'POST' && $route === '/auth/google') {
        $googleStage = 'rate-limit';
        try {
            $repository->enforceAuthRateLimit((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
            $googleStage = 'request-body';
            $body = requestBody();
            $credential = is_string($body['credential'] ?? null) ? $body['credential'] : '';
            if ($credential === '') {
                throw new AppException(400, 'Google credential is missing.');
            }
            $googleStage = 'token-verify';
            $payload = $google->verify($credential);
            if (!isset($payload['sub'], $payload['email']) || ($payload['email_verified'] ?? false) !== true) {
                throw new AppException(401, 'Google did not provide a verified email identity.');
            }
            $googleStage = 'nonce-consume';
            if (!$repository->consumeGoogleNonce($payload['nonce'] ?? null)) {
                throw new AppException(401, 'Google sign-in request expired or was already used.');
            }
            $oldToken = sessionCookie($configuration);
            $googleStage = 'old-session';
            $currentUserId = $repository->userIdForSession($oldToken);
            $googleStage = 'identity-upsert';
            $userId = $repository->authenticateGoogleIdentity([
                'subject' => $payload['sub'], 'email' => $payload['email'], 'displayName' => $payload['name'] ?? null,
            ], $currentUserId);
            $googleStage = 'old-session-delete';
            $repository->deleteSession($oldToken);
            $googleStage = 'session-create';
            $session = $repository->createSession($userId);
            setSessionCookie($session['token'], $configuration);
            $googleStage = 'profile-build';
            jsonResponse(['profile' => $repository->buildProfile($userId)]);
        } catch (PDOException $error) {
            error_log("Astral Rift Google auth database error at {$googleStage}: " . $error->getMessage());
            throw new AppException(503, "Database request failed during Google sign-in stage: {$googleStage}.");
        }
    }
    if ($method === 'POST' && $route === '/auth/register') {
        $repository->enforceAuthRateLimit((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
        $userId = $repository->createUser(requestBody());
        $session = $repository->createSession($userId);
        setSessionCookie($session['token'], $configuration);
        jsonResponse(['profile' => $repository->buildProfile($userId)], 201);
    }
    if ($method === 'POST' && $route === '/auth/login') {
        $repository->enforceAuthRateLimit((string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
        $body = requestBody();
        $userId = $repository->authenticateUser($body['identifier'] ?? null, $body['password'] ?? null);
        $session = $repository->createSession($userId);
        setSessionCookie($session['token'], $configuration);
        jsonResponse(['profile' => $repository->buildProfile($userId)]);
    }
    if ($method === 'POST' && $route === '/auth/logout') {
        $repository->deleteSession(sessionCookie($configuration));
        clearSessionCookie($configuration);
        jsonResponse(['ok' => true]);
    }
    if ($method === 'GET' && $route === '/profile') {
        jsonResponse(['profile' => $repository->buildProfile(requireUser($repository, $configuration))]);
    }
    if ($method === 'PATCH' && $route === '/profile') {
        $body = requestBody();
        jsonResponse(['profile' => $repository->updateProfile(requireUser($repository, $configuration), $body['displayName'] ?? null)]);
    }
    if ($method === 'PATCH' && $route === '/profile/settings') {
        jsonResponse(['profile' => $repository->updateSettings(requireUser($repository, $configuration), requestBody())]);
    }
    if ($method === 'PATCH' && $route === '/profile/last-class') {
        $body = requestBody();
        jsonResponse(['profile' => $repository->updateLastClass(requireUser($repository, $configuration), $body['classId'] ?? null)]);
    }
    if ($method === 'GET' && $route === '/admin/users') {
        jsonResponse($repository->adminUsers(
            requireUser($repository, $configuration),
            (string) ($_GET['search'] ?? ''),
            (string) ($_GET['sort'] ?? 'createdAt'),
            (string) ($_GET['direction'] ?? 'desc'),
        ));
    }
    if ($method === 'GET' && preg_match('#^/admin/users/([A-Fa-f0-9-]{36})$#', $route, $matches)) {
        jsonResponse($repository->adminUser(requireUser($repository, $configuration), $matches[1]));
    }
    if ($method === 'PATCH' && preg_match('#^/admin/users/([A-Fa-f0-9-]{36})$#', $route, $matches)) {
        jsonResponse($repository->updateAdminUser(requireUser($repository, $configuration), $matches[1], requestBody()));
    }
    if ($method === 'PUT' && $route === '/profile/avatar') {
        $userId = requireUser($repository, $configuration);
        $body = file_get_contents('php://input');
        $mime = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
        if (!is_string($body) || strlen($body) > 2 * 1024 * 1024 || !validAvatar($mime, $body)) {
            throw new AppException(400, 'Avatar must be a valid PNG, JPEG, or WebP image under 2 MB.');
        }
        jsonResponse(['profile' => $repository->setAvatar($userId, $mime, $body)]);
    }
    if ($method === 'GET' && preg_match('#^/users/([A-Fa-f0-9-]{36})/avatar$#', $route, $matches)) {
        $avatar = $repository->getAvatar($matches[1]);
        if (!$avatar || !$avatar['mime'] || $avatar['data'] === null) {
            http_response_code(404);
            exit;
        }
        header('Content-Type: ' . $avatar['mime']);
        header('Cache-Control: private, max-age=3600');
        echo $avatar['data'];
        exit;
    }
    if ($method === 'PUT' && preg_match('#^/decks/(starforged|broodmind|corsair)$#', $route, $matches)) {
        $body = requestBody();
        jsonResponse(['profile' => $repository->saveDeck(
            requireUser($repository, $configuration), $matches[1], $body['name'] ?? null, $body['cardIds'] ?? null, $body['deckId'] ?? null, $body['modifierIds'] ?? null,
        )]);
    }
    if ($method === 'POST' && preg_match('#^/decks/(starforged|broodmind|corsair)/equip$#', $route, $matches)) {
        $body = requestBody();
        jsonResponse(['profile' => $repository->equipDeck(
            requireUser($repository, $configuration), $matches[1], $body['target'] ?? null,
        )]);
    }
    if ($method === 'POST' && $route === '/progression/matches') {
        jsonResponse($repository->recordMatch(requireUser($repository, $configuration), requestBody()), 201);
    }
    if ($method === 'GET' && $route === '/leaderboards') {
        jsonResponse($repository->leaderboard((string) ($_GET['metric'] ?? 'xp'), (string) ($_GET['classId'] ?? 'global')));
    }
    if ($method === 'POST' && preg_match('#^/quests/([A-Za-z0-9_-]{1,80})/claim$#', $route, $matches)) {
        $body = requestBody();
        jsonResponse($repository->claimQuest(requireUser($repository, $configuration), $matches[1], $body['classId'] ?? null));
    }
    if ($method === 'GET' && $route === '/matchmaking/queue') {
        jsonResponse($repository->queueStatus());
    }
    if ($method === 'POST' && $route === '/matchmaking/join') {
        jsonResponse($repository->joinQueue(requestBody()));
    }
    if ($method === 'DELETE' && preg_match('#^/matchmaking/([A-Za-z0-9_.-]{1,64})$#', $route, $matches)) {
        jsonResponse($repository->leaveQueue($matches[1]));
    }
    if ($method === 'GET' && preg_match('#^/matches/([0-9a-f-]{36})/players/([A-Za-z0-9_.-]{1,64})$#i', $route, $matches)) {
        jsonResponse($repository->getMatch($matches[1], $matches[2]));
    }
    if ($method === 'POST' && preg_match('#^/matches/([0-9a-f-]{36})/players/([A-Za-z0-9_.-]{1,64})/actions$#i', $route, $matches)) {
        jsonResponse($repository->applyMatchAction($matches[1], $matches[2], requestBody()));
    }
    if ($method === 'POST' && preg_match('#^/matches/([0-9a-f-]{36})/players/([A-Za-z0-9_.-]{1,64})/leave$#i', $route, $matches)) {
        jsonResponse($repository->leaveMatch($matches[1], $matches[2]));
    }
    throw new AppException(404, 'API route not found.');
} catch (AppException $error) {
    jsonResponse(['error' => $error->getMessage()], $error->statusCode);
} catch (PDOException $error) {
    error_log('Astral Rift database error: ' . $error->getMessage());
    jsonResponse(['error' => 'Database request failed. Verify the MySQL configuration and schema.'], 503);
} catch (Throwable $error) {
    error_log('Astral Rift API error: ' . $error->getMessage());
    jsonResponse(['error' => 'Server error.'], 500);
}
