<?php
declare(strict_types=1);

// Copy this file to config.local.php and fill in the production values.
// config.local.php is intentionally ignored by Git.
return [
    'database' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'replace_with_database_name',
        'username' => 'replace_with_database_user',
        'password' => 'replace_with_database_password',
    ],
    // OAuth client IDs are public identifiers; no Google client secret is used.
    'google_client_id' => '33555505983-kevbss03afomc0u17cb1lj50u5qkbtso.apps.googleusercontent.com',
    'cookie_path' => '/',
    'production' => true,
];
