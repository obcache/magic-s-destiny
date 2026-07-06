
Original prompt: See `original-prompt.md` for the preserved full project request.

## Notes
- Researched public MTG deck/archetype sources at a high level only. Avoid copying exact card names, text, costs, frames, colors, faction names, or franchise setting details.
- Generated original project art under `public/assets/art`: arena background, three class portraits, and four reusable card illustrations.
- Planned app shape: Vite + React + TypeScript frontend, Express backend with JSON matchmaking queue, local practice skirmish so the game is playable before real socket multiplayer exists.
- Added React/Vite scaffold, Express queue API, original card catalog, pure game engine, responsive UI, and research/IP documentation.
- Production build passed once. Fixed Express 5 wildcard fallback from `*` to regex route.
- API matchmaking verified: first test player queued, second test player matched, queue returned to zero.
- Required web-game verifier ran and captured `output/web-game/shot-1.png` plus state JSON.
- Added `npm run verify:gameplay` for DOM-based gameplay validation.
- Mobile screenshot found empty-lane text clipping; fixed by collapsing empty lanes to one column.
- Final build passed after mobile fix.
- `npm run verify:gameplay` passed after mobile fix and refreshed desktop/mobile screenshots.
- Adjusted Vite/base asset paths for subdirectory deployment. Source `index.html` no longer references `/src/main.tsx`; production builds default to relative URLs and support `VITE_BASE_PATH` for a known subdirectory.
- Added the SQLite persistence foundation using `better-sqlite3`: users, scrypt password hashes, HttpOnly sessions, profile/avatar blobs, rank and match stats, inventory, class decks, quests, and idempotent match rewards. The JSON file remains the matchmaking queue only.
- Extended combatants with active deck lists. Guests use Standard Issue class decks; authenticated pilots can refill hands from an equipped custom deck.
- Added a persistent top-right guest/user avatar and responsive account workspace for registration, login, profile/avatar editing, inventory, deck construction, quest claims, and rank/stat visibility.
- Production build and isolated account API verification pass. The existing gameplay verifier also passes with active deck state exposed through `render_game_to_text`.
- Preserved verified gameplay/profile screenshots under `docs/user-guide/assets` with a manifest for a future online user guide.
- Final verification passed: `npm run verify:account`, `npm run verify:gameplay`, `npm run verify:profile-ui`, `npm run typecheck`, and `npm run build`. Screenshots were visually inspected at desktop and mobile sizes.
- Began Google sign-in support using Google Identity Services with backend ID-token verification, one-time nonces, and SQLite identity mapping. Password and guest access remain available.
- Added Google registration/sign-in and explicit linking UI. Google-only users share the same profile/progression tables but do not have password login enabled.
- Google QA covers one-time nonce use, Google-only and linked identities, email collision rejection, disabled configuration, invalid token rejection, callback UI state, and desktop/mobile rendering. Live Google consent still requires a project-specific `GOOGLE_CLIENT_ID`.
- Final Google verification passed: `verify:google`, `verify:google-ui`, existing account/profile/gameplay suites, typecheck, and production build. Browser plugin was unavailable, so rendered QA used local Playwright and inspected desktop/mobile screenshots.
- Diagnosed a missing Google button after build: the local API had no `.env` or `GOOGLE_CLIENT_ID`, so `/api/auth/google/status` correctly returned `enabled: false`. Added an explicit in-app configuration warning instead of silently hiding the option, and clarified that OAuth is runtime server configuration rather than a build-time setting.
- Verified both branches with Playwright: the unconfigured local API renders the warning, while the configured mock API renders the Google control and transitions to a Google-linked profile. Production build and gameplay regression passed; screenshots were visually inspected.
- Updated combat rules: units automatically guard their core from attacks, exposure lets attacks bypass units while retaining bonus breach, turn refills preserve unused cards and fill only open slots, and the catalog/UI now use explicit Unit and Ability kinds.
- Added deterministic rule verification and browser assertions for unused-card identity retention, five-card refill, visible card-kind labels, and a disabled guarded enemy core.
- Browser and mobile screenshots were visually inspected, profile/deck QA passed, and the retained user-guide gameplay/deck screenshots were refreshed with the new guard and card-kind UI.
- Added 54 reward-only cards across the three classes: 8 Rare, 6 Legendary, and 4 Exotic per class. Match drops are rarity-weighted and class-matched; quest rewards contain 1-2 fixed class cards based on difficulty.
- Migrated quest progression to per-user, per-class state. Each class can complete each quest once, and completion notifications route directly to that class's quest panel.
- Generated and integrated a unique original 2:3 artwork for every reward card. The optimized 512x768 WebP set totals 4.98 MB and has a one-to-one card ID mapping documented in `docs/art-generation.md`.
- Added a persistent full-card deck-forge inspector driven by hover or keyboard/touch focus, including art, charge, type, rarity, stats, rules text, role, and tags.
- Added browser verification for reward-art loading, Rare/Legendary/Exotic deck inspection, mobile overflow, and the real post-match quest-notification route. New guide captures were retained without replacing the existing screenshot set.

## TODO
- Optional next step: replace local AI with a persistent multiplayer match state once transport/storage requirements are chosen.
- Before competitive/public multiplayer, move match outcome validation fully server-side; local practice currently reports its completed result to the reward API.
- Turn the retained `docs/user-guide/assets` captures into the requested online user guide when guide copy is ready.
