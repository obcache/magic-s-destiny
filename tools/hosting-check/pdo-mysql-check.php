<?php
declare(strict_types=1);

header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('X-Robots-Tag: noindex, nofollow, noarchive');
header('X-Content-Type-Options: nosniff');

$host = 'localhost';
$port = 3306;
$database = 'amnibros_db4';
$username = 'amnibros_db4';
$query = "SELECT `testcol` FROM `amnibros_db4`.`test` WHERE `testcol` = 'success'";

$pdoAvailable = class_exists(PDO::class);
$drivers = $pdoAvailable ? PDO::getAvailableDrivers() : [];
$mysqlAvailable = in_array('mysql', $drivers, true);
$result = null;
$error = null;

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!$mysqlAvailable) {
        $error = 'PDO MySQL is not available on this server.';
    } else {
        $password = isset($_POST['password']) ? (string) $_POST['password'] : '';

        if ($password === '') {
            $error = 'Enter the database password.';
        } else {
            try {
                $dsn = sprintf(
                    'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
                    $host,
                    $port,
                    $database
                );

                $pdo = new PDO($dsn, $username, $password, [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES => false,
                ]);

                $statement = $pdo->query($query);
                $rows = $statement->fetchAll();
                $result = [
                    'connected' => true,
                    'rowCount' => count($rows),
                    'matched' => count($rows) > 0,
                ];
            } catch (Throwable $exception) {
                $error = $exception->getMessage();
            } finally {
                unset($password, $pdo, $statement);
            }
        }
    }
}

function escape(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex,nofollow,noarchive">
    <title>Astral Rift PDO MySQL Check</title>
    <style>
        :root { color-scheme: dark; font-family: system-ui, sans-serif; }
        body { margin: 0; padding: 2rem; background: #0b1020; color: #eef2ff; }
        main { max-width: 44rem; margin: auto; padding: 1.5rem; background: #151b30; border: 1px solid #334166; border-radius: 12px; }
        h1 { margin-top: 0; font-size: 1.5rem; }
        dl { display: grid; grid-template-columns: max-content 1fr; gap: .5rem 1rem; }
        dt { font-weight: 700; }
        dd { margin: 0; overflow-wrap: anywhere; }
        .pass { color: #72e6a2; }
        .fail { color: #ff8c9a; }
        label { display: block; margin: 1.5rem 0 .5rem; font-weight: 700; }
        input, button { box-sizing: border-box; width: 100%; padding: .75rem; border-radius: 8px; border: 1px solid #55658f; font: inherit; }
        input { background: #090d19; color: #fff; }
        button { margin-top: .75rem; background: #667cff; color: #fff; border: 0; cursor: pointer; font-weight: 700; }
        code { color: #c8d3ff; }
        .notice { margin-top: 1rem; padding: 1rem; background: #090d19; border-radius: 8px; }
    </style>
</head>
<body>
<main>
    <h1>PDO MySQL hosting check</h1>

    <dl>
        <dt>PHP runtime</dt>
        <dd class="pass">Available (<?= escape(PHP_VERSION) ?>)</dd>

        <dt>PDO</dt>
        <dd class="<?= $pdoAvailable ? 'pass' : 'fail' ?>"><?= $pdoAvailable ? 'Available' : 'Unavailable' ?></dd>

        <dt>PDO MySQL</dt>
        <dd class="<?= $mysqlAvailable ? 'pass' : 'fail' ?>"><?= $mysqlAvailable ? 'Available' : 'Unavailable' ?></dd>

        <dt>PDO drivers</dt>
        <dd><?= escape($drivers === [] ? 'none' : implode(', ', $drivers)) ?></dd>
    </dl>

    <?php if ($mysqlAvailable): ?>
        <form method="post" autocomplete="off">
            <label for="password">Database password</label>
            <input id="password" name="password" type="password" required autocomplete="off">
            <button type="submit">Test connection and query</button>
        </form>
    <?php endif; ?>

    <?php if ($result !== null): ?>
        <div class="notice pass">
            Connection succeeded. Query returned <?= (int) $result['rowCount'] ?> row(s).
            <?= $result['matched'] ? 'The expected success row exists.' : 'No matching success row was found.' ?>
        </div>
    <?php endif; ?>

    <?php if ($error !== null): ?>
        <div class="notice fail">Test failed: <?= escape($error) ?></div>
    <?php endif; ?>

    <p class="notice">Delete this file from the server immediately after testing.</p>
</main>
</body>
</html>
