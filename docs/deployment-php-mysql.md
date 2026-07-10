# PHP/MySQL Production Deployment

Vector Parallax production hosting uses the static React build plus a PHP 8/PDO MySQL API. Node is not required on the web server.

## 1. Create the production database

Create a dedicated MySQL database and user in the hosting control panel. Grant that user access only to the Vector Parallax database.

Import `api/schema.sql` into that database with phpMyAdmin or the provider's SQL import tool. Re-importing this file is safe: it creates missing tables and updates the schema version marker without deleting account data.

## 2. Configure the API

Copy `api/config.example.php` to `api/config.local.php` and fill in the production database credentials and Google Web client ID.

```php
return [
    'database' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'production_database',
        'username' => 'production_user',
        'password' => 'production_password',
    ],
    'google_client_id' => '33555505983-kevbss03afomc0u17cb1lj50u5qkbtso.apps.googleusercontent.com',
    'cookie_path' => '/',
    'production' => true,
];
```

Never commit or share `config.local.php`. The repository ignores it, and the production packaging script excludes it.

## 3. Build the upload package

Run locally:

```powershell
npm install
npm run package:production
```

Upload the contents of `output/production/astralrift/` into the server's `/astralrift/` web directory. The package contains:

```text
index.html
assets/
api/
data/reward-cards.json
```

Create the configured `api/config.local.php` on the server after uploading. Do not upload `node_modules`, `src`, `server`, scripts, SQLite files, or SQLite WAL/SHM files.

## 4. Verify production

Open this endpoint over HTTPS:

```text
https://sorryneedboost.com/astralrift/api/index.php?route=/health
```

Expected shape:

```json
{
  "ok": true,
  "runtime": "php-mysql",
  "schemaVersion": "1"
}
```

Then register a temporary account, sign out, sign back in, upload an avatar, complete a practice match, and confirm the profile records its reward and quest progress.

## Google sign-in

Google Cloud's authorized JavaScript origin remains the origin only:

```text
https://sorryneedboost.com
```

No redirect URI or client secret is used. Google sign-in additionally requires the PHP OpenSSL extension and either cURL or HTTPS URL wrappers. The health response reports `googleEnabled: false` if those runtime capabilities are unavailable.

## Backups

Use the provider's scheduled MySQL backup facility. Retain encrypted off-server backups and test restoring them before public launch.
