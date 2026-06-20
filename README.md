# Astral Rift

Astral Rift is an original React card battler prototype with class loadouts, turn-based unit combat, and a rule twist: every turn redraws a fresh five-card hand from the full class pool.

The project is intentionally conservative on copyright. It studies public deckbuilding patterns at a high level, but does not copy card names, card text, frames, icons, settings, characters, logos, or faction identities from any existing game franchise.

## Run It

```bash
npm install
npm run dev
```

The Vite client runs on `http://127.0.0.1:5173`. The API runs on `http://127.0.0.1:8787` and is proxied from `/api`.

For a production-style run:

```bash
npm run build
npm start
```

## What Is Implemented

- React + TypeScript frontend built with Vite.
- Express backend with JSON matchmaking queue at `data/matchmaking-queue.json`.
- `POST /api/matchmaking/join` checks the queue for a waiting player, matches when possible, or queues the new player.
- Three original playable classes:
  - Starforged Arcanist: midrange shields and board buffs.
  - Nebula Broodmind: swarm units, debuffs, and repair.
  - Ion Corsair: tempo, rush units, and burst pressure.
- Local practice skirmish against a simple AI.
- Generated project art stored in `public/assets/art`.
- Browser test hooks: `window.render_game_to_text()` and `window.advanceTime(ms)`.

## Research And IP Notes

See [docs/research-and-ip.md](docs/research-and-ip.md).
