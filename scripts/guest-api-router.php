<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store');

$route = isset($_GET['route']) && is_string($_GET['route']) ? $_GET['route'] : '';
if ($route === '/auth/session') {
    echo json_encode(['profile' => null]);
    return;
}
if ($route === '/auth/google/status') {
    echo json_encode(['enabled' => false]);
    return;
}

http_response_code(503);
echo json_encode(['error' => 'Guest-only test API.']);
