<?php
declare(strict_types=1);

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');

function health_config(): array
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
    $localPath = dirname(__DIR__) . '/config.local.php';
    if (is_file($localPath)) {
        $local = require $localPath;
        if (is_array($local)) {
            return array_replace_recursive($base, $local);
        }
    }
    return $base;
}

function mask_value(?string $value, int $left = 6, int $right = 4): string
{
    $value = (string) $value;
    if ($value === '') {
        return '';
    }
    if (strlen($value) <= $left + $right) {
        return str_repeat('*', strlen($value));
    }
    return substr($value, 0, $left) . str_repeat('*', 8) . substr($value, -$right);
}

function base_url(): string
{
    $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    $scheme = $https ? 'https' : 'http';
    $host = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
    $script = (string) ($_SERVER['SCRIPT_NAME'] ?? '/api/src/health.php');
    $apiPath = rtrim(str_replace('\\', '/', dirname($script, 2)), '/');
    return $scheme . '://' . $host . ($apiPath === '' ? '' : $apiPath);
}

function probe_url(string $url): array
{
    $started = microtime(true);
    $result = [
        'url' => $url,
        'ok' => false,
        'status' => null,
        'durationMs' => null,
        'error' => null,
        'bodyPreview' => null,
        'json' => null,
    ];
    if (function_exists('curl_init')) {
        $handle = curl_init($url);
        if ($handle === false) {
            $result['error'] = 'curl_init failed';
            return $result;
        }
        curl_setopt_array($handle, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_USERAGENT => 'Vector-Parallax-Health/1.0',
        ]);
        $body = curl_exec($handle);
        $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        $error = curl_error($handle);
        curl_close($handle);
        $result['status'] = $status ?: null;
        $result['ok'] = $status >= 200 && $status < 400;
        $result['error'] = $error !== '' ? $error : null;
        $result['bodyPreview'] = is_string($body) ? substr(trim($body), 0, 220) : null;
        $decoded = is_string($body) ? json_decode($body, true) : null;
        $result['json'] = is_array($decoded) ? $decoded : null;
    } else {
        $context = stream_context_create([
            'http' => ['timeout' => 8, 'ignore_errors' => true, 'header' => "User-Agent: Vector-Parallax-Health/1.0\r\n"],
            'ssl' => ['verify_peer' => true, 'verify_peer_name' => true],
        ]);
        $body = @file_get_contents($url, false, $context);
        $headers = isset($http_response_header) && is_array($http_response_header) ? $http_response_header : [];
        $status = null;
        foreach ($headers as $header) {
            if (preg_match('/^HTTP\/\S+\s+(\d{3})/', $header, $matches)) {
                $status = (int) $matches[1];
                break;
            }
        }
        $result['status'] = $status;
        $result['ok'] = $status !== null && $status >= 200 && $status < 400;
        $result['error'] = is_string($body) ? null : 'file_get_contents failed';
        $result['bodyPreview'] = is_string($body) ? substr(trim($body), 0, 220) : null;
        $decoded = is_string($body) ? json_decode($body, true) : null;
        $result['json'] = is_array($decoded) ? $decoded : null;
    }
    $result['durationMs'] = (int) round((microtime(true) - $started) * 1000);
    return $result;
}

function skipped_probe(string $url, string $reason): array
{
    return [
        'url' => $url,
        'ok' => null,
        'status' => null,
        'durationMs' => null,
        'error' => $reason,
        'bodyPreview' => null,
        'json' => null,
    ];
}

function pdo_connect(array $settings): array
{
    $required = [];
    foreach (['host', 'name', 'username'] as $key) {
        if (!is_string($settings[$key] ?? null) || trim((string) $settings[$key]) === '') {
            $required[] = $key;
        }
    }
    if ($required !== []) {
        return ['pdo' => null, 'status' => ['ok' => false, 'error' => 'Missing database settings: ' . implode(', ', $required)]];
    }
    if (!extension_loaded('pdo_mysql')) {
        return ['pdo' => null, 'status' => ['ok' => false, 'error' => 'pdo_mysql extension is not loaded']];
    }
    $started = microtime(true);
    try {
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $settings['host'], (int) ($settings['port'] ?? 3306), $settings['name']);
        $pdo = new PDO($dsn, (string) $settings['username'], (string) ($settings['password'] ?? ''), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ]);
        return ['pdo' => $pdo, 'status' => ['ok' => true, 'durationMs' => (int) round((microtime(true) - $started) * 1000)]];
    } catch (Throwable $error) {
        return ['pdo' => null, 'status' => ['ok' => false, 'durationMs' => (int) round((microtime(true) - $started) * 1000), 'error' => $error->getMessage()]];
    }
}

function table_exists(PDO $pdo, string $table): bool
{
    $statement = $pdo->prepare('SELECT COUNT(*) AS found FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?');
    $statement->execute([$table]);
    return (int) ($statement->fetch()['found'] ?? 0) > 0;
}

function count_table(PDO $pdo, string $table, string $where = ''): ?int
{
    if (!table_exists($pdo, $table)) {
        return null;
    }
    $statement = $pdo->query("SELECT COUNT(*) AS count_value FROM {$table} {$where}");
    $row = $statement === false ? null : $statement->fetch();
    return is_array($row) ? (int) $row['count_value'] : null;
}

function column_report(PDO $pdo, string $table): array
{
    if (!table_exists($pdo, $table)) {
        return ['exists' => false, 'columns' => []];
    }
    $statement = $pdo->prepare(
        'SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, COLLATION_NAME '
        . 'FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
    );
    $statement->execute([$table]);
    return ['exists' => true, 'columns' => $statement->fetchAll()];
}

function user_id_compatibility(PDO $pdo, array $tables): array
{
    $statement = $pdo->prepare(
        'SELECT COLUMN_TYPE, COLLATION_NAME FROM information_schema.COLUMNS '
        . "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'id' LIMIT 1",
    );
    $statement->execute();
    $userColumn = $statement->fetch();
    $result = ['users.id' => $userColumn ?: null, 'tables' => []];
    foreach ($tables as $table) {
        $statement = $pdo->prepare(
            'SELECT COLUMN_TYPE, COLLATION_NAME FROM information_schema.COLUMNS '
            . 'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1',
        );
        $statement->execute([$table, 'user_id']);
        $row = $statement->fetch();
        $result['tables'][$table] = [
            'column' => $row ?: null,
            'matchesUsersId' => is_array($userColumn) && is_array($row)
                && strtolower((string) $userColumn['COLUMN_TYPE']) === strtolower((string) $row['COLUMN_TYPE'])
                && strtolower((string) ($userColumn['COLLATION_NAME'] ?? '')) === strtolower((string) ($row['COLLATION_NAME'] ?? '')),
        ];
    }
    return $result;
}

function db_stats(PDO $pdo): array
{
    $schemaVersion = null;
    if (table_exists($pdo, 'schema_meta')) {
        $statement = $pdo->prepare("SELECT meta_value FROM schema_meta WHERE meta_key = 'schema_version' LIMIT 1");
        $statement->execute();
        $row = $statement->fetch();
        $schemaVersion = is_array($row) ? (string) ($row['meta_value'] ?? '') : null;
    }
    $matchStatus = [];
    if (table_exists($pdo, 'matchmaking_matches')) {
        $statement = $pdo->query('SELECT status, COUNT(*) AS count_value FROM matchmaking_matches GROUP BY status ORDER BY status');
        if ($statement !== false) {
            foreach ($statement->fetchAll() as $row) {
                $matchStatus[(string) $row['status']] = (int) $row['count_value'];
            }
        }
    }
    return [
        'schemaVersion' => $schemaVersion,
        'counts' => [
            'users' => count_table($pdo, 'users'),
            'activeUsers' => count_table($pdo, 'users', "WHERE status = 'active'"),
            'sessions' => count_table($pdo, 'sessions'),
            'activeSessions' => count_table($pdo, 'sessions', 'WHERE expires_at > UNIX_TIMESTAMP() * 1000'),
            'googleLinks' => count_table($pdo, 'oauth_accounts', "WHERE provider = 'google'"),
            'oauthNonces' => count_table($pdo, 'oauth_nonces'),
            'queuedPlayers' => count_table($pdo, 'matchmaking_queue'),
            'leaderboardEntries' => count_table($pdo, 'leaderboard_entries'),
            'quests' => count_table($pdo, 'quests'),
        ],
        'matchStatus' => $matchStatus,
        'authTables' => [
            'users' => column_report($pdo, 'users'),
            'sessions' => column_report($pdo, 'sessions'),
            'oauth_accounts' => column_report($pdo, 'oauth_accounts'),
            'oauth_nonces' => column_report($pdo, 'oauth_nonces'),
            'auth_rate_limits' => column_report($pdo, 'auth_rate_limits'),
            'user_progress' => column_report($pdo, 'user_progress'),
            'user_settings' => column_report($pdo, 'user_settings'),
        ],
        'userIdCompatibility' => user_id_compatibility($pdo, ['sessions', 'oauth_accounts', 'user_progress', 'user_settings']),
    ];
}

$configuration = health_config();
$apiBase = base_url();
$appProbeSkipped = PHP_SAPI === 'cli-server';
$db = pdo_connect($configuration['database']);
$clientId = (string) ($configuration['google_client_id'] ?? '');
$googleStatusUrl = $apiBase . '/index.php?route=%2Fauth%2Fgoogle%2Fstatus';
$anonymousSessionUrl = $apiBase . '/index.php?route=%2Fauth%2Fsession';
$appHealthUrl = $apiBase . '/index.php?route=%2Fhealth';
$payload = [
    'generatedAt' => gmdate('c'),
    'request' => [
        'method' => $_SERVER['REQUEST_METHOD'] ?? null,
        'host' => $_SERVER['HTTP_HOST'] ?? null,
        'scriptName' => $_SERVER['SCRIPT_NAME'] ?? null,
        'requestUri' => $_SERVER['REQUEST_URI'] ?? null,
        'apiBase' => $apiBase,
        'astralSessionCookiePresent' => isset($_COOKIE['astral_session']) && is_string($_COOKIE['astral_session']) && $_COOKIE['astral_session'] !== '',
        'cookieNames' => array_keys($_COOKIE),
    ],
    'php' => [
        'version' => PHP_VERSION,
        'sapi' => PHP_SAPI,
        'extensions' => [
            'pdo_mysql' => extension_loaded('pdo_mysql'),
            'openssl' => extension_loaded('openssl'),
            'curl' => extension_loaded('curl'),
            'json' => extension_loaded('json'),
        ],
        'allowUrlFopen' => filter_var(ini_get('allow_url_fopen'), FILTER_VALIDATE_BOOL),
        'timezone' => date_default_timezone_get(),
        'tempDirWritable' => is_writable(sys_get_temp_dir()),
    ],
    'config' => [
        'configLocalPresent' => is_file(dirname(__DIR__) . '/config.local.php'),
        'database' => [
            'host' => (string) ($configuration['database']['host'] ?? ''),
            'port' => (int) ($configuration['database']['port'] ?? 3306),
            'name' => (string) ($configuration['database']['name'] ?? ''),
            'username' => mask_value((string) ($configuration['database']['username'] ?? ''), 3, 2),
            'passwordPresent' => (string) ($configuration['database']['password'] ?? '') !== '',
        ],
        'googleClientIdPresent' => $clientId !== '',
        'googleClientIdPreview' => mask_value($clientId, 12, 24),
        'cookiePath' => (string) ($configuration['cookie_path'] ?? '/'),
        'production' => (bool) ($configuration['production'] ?? true),
    ],
    'database' => $db['status'],
    'appEndpointProbes' => [
        'googleStatus' => $appProbeSkipped ? skipped_probe($googleStatusUrl, 'Skipped under PHP built-in server to avoid self-request deadlock.') : probe_url($googleStatusUrl),
        'anonymousSession' => $appProbeSkipped ? skipped_probe($anonymousSessionUrl, 'Skipped under PHP built-in server to avoid self-request deadlock.') : probe_url($anonymousSessionUrl),
        'health' => $appProbeSkipped ? skipped_probe($appHealthUrl, 'Skipped under PHP built-in server to avoid self-request deadlock.') : probe_url($appHealthUrl),
    ],
    'googleEndpointProbes' => [
        'identityScript' => probe_url('https://accounts.google.com/gsi/client'),
        'verificationCerts' => probe_url('https://www.googleapis.com/oauth2/v1/certs'),
    ],
];

if ($db['pdo'] instanceof PDO) {
    try {
        $payload['database']['stats'] = db_stats($db['pdo']);
    } catch (Throwable $error) {
        $payload['database']['statsError'] = $error->getMessage();
    }
}

$format = strtolower((string) ($_GET['format'] ?? 'html'));
if ($format === 'json') {
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

$overallOk = ($payload['database']['ok'] ?? false) === true
    && ($payload['appEndpointProbes']['googleStatus']['ok'] ?? false) === true
    && ($payload['appEndpointProbes']['anonymousSession']['ok'] ?? false) === true;
header('Content-Type: text/html; charset=UTF-8');
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Vector Parallax API Health</title>
  <style>
    :root { color-scheme: dark; --bg: #070a17; --panel: #101629; --line: #34415d; --text: #f5f7ff; --muted: #aeb7ca; --ok: #9cf68d; --bad: #ff9d7b; --warn: #ffd36e; --cyan: #7feeff; }
    body { margin: 0; padding: 24px; background: radial-gradient(circle at top left, #1d2a4a, var(--bg) 34rem); color: var(--text); font: 15px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    main { max-width: 1120px; margin: 0 auto; display: grid; gap: 16px; }
    h1, h2 { margin: 0; line-height: 1.1; }
    h1 { font-size: clamp(2rem, 4vw, 3.2rem); }
    h2 { font-size: 1.05rem; color: var(--cyan); text-transform: uppercase; letter-spacing: .04em; }
    pre, section { border: 1px solid var(--line); border-radius: 10px; background: color-mix(in srgb, var(--panel), transparent 8%); box-shadow: 0 20px 60px rgba(0,0,0,.22); }
    section { padding: 16px; display: grid; gap: 12px; }
    pre { overflow: auto; padding: 16px; margin: 0; color: var(--muted); }
    .status { display: inline-flex; align-items: center; gap: 8px; width: fit-content; padding: 8px 11px; border-radius: 999px; border: 1px solid var(--line); font-weight: 800; }
    .ok { color: var(--ok); } .bad { color: var(--bad); } .warn { color: var(--warn); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; }
    .card { padding: 12px; border: 1px solid var(--line); border-radius: 8px; background: rgba(255,255,255,.035); }
    .card strong { display: block; margin-bottom: 3px; }
    .muted { color: var(--muted); }
    a { color: var(--cyan); }
  </style>
</head>
<body>
<main>
  <header>
    <p class="status <?= $overallOk ? 'ok' : 'bad' ?>"><?= $overallOk ? 'Core auth diagnostics passing' : 'Diagnostics found an issue' ?></p>
    <h1>Vector Parallax API Health</h1>
    <p class="muted">Generated <?= htmlspecialchars($payload['generatedAt'], ENT_QUOTES) ?>. JSON view: <a href="?format=json">health.php?format=json</a></p>
  </header>
  <section>
    <h2>Summary</h2>
    <div class="grid">
      <div class="card"><strong>Database</strong><span class="<?= ($payload['database']['ok'] ?? false) ? 'ok' : 'bad' ?>"><?= ($payload['database']['ok'] ?? false) ? 'Connected' : 'Failed' ?></span></div>
      <div class="card"><strong>Google status route</strong><span class="<?= ($payload['appEndpointProbes']['googleStatus']['ok'] ?? false) ? 'ok' : 'bad' ?>"><?= (string) ($payload['appEndpointProbes']['googleStatus']['status'] ?? 'no status') ?></span></div>
      <div class="card"><strong>Anonymous session route</strong><span class="<?= ($payload['appEndpointProbes']['anonymousSession']['ok'] ?? false) ? 'ok' : 'bad' ?>"><?= (string) ($payload['appEndpointProbes']['anonymousSession']['status'] ?? 'no status') ?></span></div>
      <div class="card"><strong>Google client ID</strong><span class="<?= $payload['config']['googleClientIdPresent'] ? 'ok' : 'warn' ?>"><?= $payload['config']['googleClientIdPresent'] ? 'Present' : 'Missing' ?></span></div>
    </div>
  </section>
  <section>
    <h2>Full Diagnostic Payload</h2>
    <pre><?= htmlspecialchars(json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), ENT_QUOTES) ?></pre>
  </section>
</main>
</body>
</html>
