# Codex Handoff

This handoff was reconstructed on 2026-06-29 after reviewing `tail.md`, the
beginning and end of the archived session chunks, and the current working tree.

## Source Session

- Thread: 
- Session ID: `019bb785-1d89-71c0-84f5-c813994ac672`
- Source: `C:\Users\Chris Cache\.codex\archived_sessions\rollout-2026-01-13T07-21-53-019bb785-1d89-71c0-84f5-c813994ac672.jsonl`
- Raw size: 363.55 MB
- First timestamp: 2026-01-13T13:21:58.050Z
- Last timestamp: 2026-06-08T00:00:39.489Z
- CWD from session: `e:\Production\Coding\vizmatic`
- Generated: 2026-06-29 06:03:32 -05:00

## Working Repo

- Path: `E:\Production\Coding\magic's destiny`

## Git Status When Generated

```text
 M package.json
 M progress.md
?? original-prompt.md
?? tools/
```

## Current Goal

- Maintain and extend the playable **Astral Rift** React card-battler prototype.
  The original requested prototype is complete; the only recorded optional next
  feature is replacing the local AI with persistent multiplayer match state once
  transport and storage requirements are chosen.

## Decisions And Constraints

- Be conservative about copyright: use only high-level card-game mechanics and
  archetype ideas. Do not copy names, card text, visual frames, icons, factions,
  characters, lore, logos, or other expressive elements from MTG, Destiny, or
  another franchise.
- The product identity and content are original: **Astral Rift**, with the
  Starforged Arcanist, Nebula Broodmind, and Ion Corsair classes.
- The defining rule is a fresh five-card hand drawn from the full class pool at
  the start of each turn.
- Keep the game playable without multiplayer through the local practice AI.
- Matchmaking currently uses an Express API and a JSON queue; do not imply that
  a persistent multiplayer match transport already exists.
- Preserve responsive desktop/mobile behavior and the artistic cosmic UI.
- Production builds use relative asset URLs by default so `dist/` can be hosted
  under a subdirectory. `VITE_BASE_PATH` remains available for a known absolute
  deployment prefix.
- The archived source session belongs to `E:\Production\Coding\vizmatic`, not
  this repository. Its Vizmatic-specific code changes, backlog, and release work
  must not be applied here. It is retained only as provenance for this generated
  handoff.
- Treat the current dirty working tree as user-owned. In particular,
  `package.json`, `progress.md`, `original-prompt.md`, and `tools/` predate this
  reconstruction and must not be discarded or broadly rewritten.

## Important Files

- `original-prompt.md` - preserved original product request.
- `progress.md` - implementation history and the current optional follow-up.
- `README.md` - run, deployment, feature, and IP guidance.
- `src/App.tsx` - main game UI and practice-skirmish orchestration.
- `src/game/catalog.ts` - original classes and card catalog.
- `src/game/engine.ts` - pure turn, draw/refill, play, combat, and AI rules.
- `src/game/types.ts` - game-state and card types.
- `src/styles.css` - responsive desktop/mobile presentation.
- `server/index.js` - Express matchmaking queue API and production fallback.
- `data/matchmaking-queue.json` - file-backed waiting-player queue.
- `scripts/verify-gameplay.mjs` - Playwright gameplay verification; requires the
  Vite client at `http://127.0.0.1:5173`.
- `docs/research-and-ip.md` - research boundaries and originality notes.
- `vite.config.ts` - relative/subdirectory asset-base behavior.

## Work Completed

- Scaffolded the Vite + React + TypeScript client and Express server.
- Implemented the original three-class card catalog, pure game engine, fresh-hand
  turn rule, unit combat, buffs/debuffs, shields, repair, rush, and a local AI.
- Implemented JSON-backed queue joining/matching and verified that two players
  match while the queue returns to empty.
- Added original generated cosmic art under `public/assets/art`.
- Added responsive game UI plus browser hooks `window.render_game_to_text()` and
  `window.advanceTime(ms)` for automated inspection.
- Fixed mobile empty-lane clipping and Express 5 production fallback routing.
- Added subdirectory-safe production asset handling and deployment documentation.
- Added `npm run verify:gameplay` and the chat-compaction tooling now containing
  this handoff.

## Commands And Verification

- `npm run build` - passed on 2026-06-29 (`tsc -b && vite build`).
- `npm run verify:gameplay` - passed on 2026-06-29 while `npm run dev` was
  running; reached round 2, player HP 30, enemy HP 28, and both deck-refill
  counters at 2.
- `git diff --check` - no whitespace errors; Git emitted only LF-to-CRLF working
  tree warnings for the existing `package.json` and `progress.md` edits.
- Historical queue API check - first player queued, second player matched, queue
  returned to zero.

## Open Issues

- No known build or gameplay-verification failure.
- Persistent multiplayer is intentionally unspecified. Transport, authoritative
  match-state ownership, reconnection behavior, and storage must be decided
  before implementation.
- `npm run verify:gameplay` does not start the development server itself; run
  `npm run dev` first.
- The working tree contains pre-existing uncommitted handoff/tooling changes.

## Next Actions

- If no new product request supersedes it, define the persistent multiplayer
  architecture: transport, authoritative server state, match lifecycle,
  reconnect/timeout rules, and persistence expectations.
- Implement multiplayer in small increments while retaining local practice mode.
- Before each handoff, run `npm run build` and run `npm run verify:gameplay` with
  `npm run dev` active; preserve the copyright constraints above.

## Package Contents

- `tail.md` contains the recent end of the conversation.
- `compact-instructions.md` explains how to summarize chunks safely.
- chunks/ contains 17 chunk file(s), each capped near 120000 characters.
- `manifest.json` contains stats and paths.
