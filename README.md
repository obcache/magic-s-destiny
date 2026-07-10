# Vector Parallax

Vector Parallax: Convergence of the Vast is an original React card battler prototype with class Doctrines, turn-based Core combat, and a rule twist: each turn refills empty hand slots to five while unused cards remain.

The project is intentionally conservative on copyright. It studies public deckbuilding patterns at a high level, but does not copy card names, card text, frames, icons, settings, characters, logos, or faction identities from any existing game franchise.

## Run It

```bash
npm install
npm run dev
```

The Vite client runs on `http://127.0.0.1:5173`. PHP's development server runs on `http://127.0.0.1:8787`, and Vite proxies the relative `api/index.php` endpoint to it. Local account testing requires PHP with PDO MySQL, a MySQL database initialized from `api/schema.sql`, and `api/config.local.php`.

Guest practice remains available if the local account API is not configured.

Create a production upload package with:

```bash
npm run package:production
```

Node is used only for local development, builds, and browser verification. The production server runs PHP and MySQL; it does not require Node.

## Google Sign-In

Google sign-in uses Google Identity Services for the official button and sends the signed OpenID Connect ID token to the API for verification. The application stores only the Google subject/email link; it does not request or retain Google access or refresh tokens.

The branded button is runtime-configured by the PHP API and is not embedded by `npm run build`. Without a Google client ID in `api/config.local.php`, the account dialog displays a configuration warning instead.

1. In [Google Cloud Console](https://console.cloud.google.com/auth/clients), configure the OAuth consent screen and create an OAuth client with application type **Web application**.
2. Add each exact site origin under **Authorized JavaScript origins**, including `http://127.0.0.1:5173` for this development setup and the HTTPS production origin.
3. Copy `api/config.example.php` to `api/config.local.php` and set `google_client_id`. A client secret and redirect URI are not used by this callback-based authentication flow.
4. Upload the configuration or restart the local PHP development server.

Confirm the running API sees the configuration:

```text
GET api/index.php?route=/auth/google/status
{"enabled":true}
```

The server verifies token signature, audience, expiry, verified email, and a one-time nonce. If a password account already uses the Google email, sign in with the password first and link Google from the profile; identities are never merged silently. See Google's [OpenID Connect guidance](https://developers.google.com/identity/openid-connect/openid-connect) and [button branding requirements](https://developers.google.com/identity/branding-guidelines).

## Deploy Under A Subdirectory

Build the complete static/PHP package locally:

```bash
npm run package:production
```

Upload the contents of `output/production/astralrift/` to:

```text
https://sorryneedboost.com/astralrift/
```

Import `api/schema.sql` into the production MySQL database and create `api/config.local.php` on the server. See [the PHP/MySQL deployment guide](docs/deployment-php-mysql.md) for the full sequence. Uploading only `dist/` provides guest practice but cannot provide accounts, progression, Google sign-in, or matchmaking.

## What Is Implemented

- React + TypeScript frontend built with Vite.
- PHP 8 API with PDO MySQL; no Node runtime is required in production.
- MySQL storage for users, sessions, avatar images, inventory, quests, rank, custom class decks, rewards, and transactional matchmaking.
- Guest play remains available; registered pilots use salted password hashes and HttpOnly session cookies.
- Optional Google registration/sign-in and explicit profile linking through Google Identity Services.
- `POST api/index.php?route=/matchmaking/join` checks the MySQL queue for a waiting player, matches when possible, or queues the new player.
- Three original playable classes:
  - Starforged Arcanist: midrange shields and board buffs.
  - Nebula Broodmind: swarm units, debuffs, and repair.
  - Ion Corsair: tempo, rush units, and burst pressure.
- Local practice skirmish against a simple AI.
- Unit guard: deployed units intercept direct core attacks unless that core is exposed.
- Exposure lets attacks bypass defending units and adds the listed bonus breach.
- Turn refill preserves unused cards and draws only enough replacements to return the hand to five.
- High-contrast Unit and Ability labels in the hand, inventory, and deck forge.
- 54 reward-only class cards: 8 Rare, 6 Legendary, and 4 Exotic per class, with blue, purple, and gold card treatments.
- Class-specific quest progress and one-time rewards, including 1-2 cards based on quest difficulty.
- Match drops and quest rewards draw only from the reward catalog, never the Standard Issue decks.
- Deck-forge hover, keyboard, and touch-focus inspection shows full card art, rules, stats, rarity, role, and tags.
- Unique generated artwork for every reward card under `public/assets/art/rewards`; generation constraints are documented in `docs/art-generation.md`.
- Quest-completion notifications open the relevant class quest panel directly.
- Browser test hooks: `window.render_game_to_text()` and `window.advanceTime(ms)`.

## Account Verification

Run local static contracts and browser/game checks:

```bash
npm run verify:php
npm run verify:rules
npm run verify:gameplay
```

`verify:profile-ui` and `verify:quest-notification` additionally require a configured development MySQL database.

## Research And IP Notes

See [docs/research-and-ip.md](docs/research-and-ip.md).
