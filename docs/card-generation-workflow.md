# Card Generation Workflow

Use this file as the first stop for future card, reward, quest-drop, and class-passive work. It exists to keep card creation, art generation, and IP review in one repeatable path.

## Source Of Truth

- Reward and drop cards live in `data/reward-cards.json`.
- Passive buildcraft items live in `data/vector-modifiers.json`.
- Default class decks live in `src/game/catalog.ts`.
- Quest reward pools and drop behavior are driven from the card/modifier records above.
- App-facing art assets live under `public/assets/art/`.

Do not add a card only in UI code. Add it to the data file first, then let `src/game/catalog.ts` ingest it.

## New Card Checklist

1. Pick the class: `starforged`, `broodmind`, or `corsair`.
2. Pick rarity using the project balance target: exotic:legendary:rare should trend toward `1:2:3`.
3. Define the mechanic before the name:
   - Starforged favors shields, repair, suspension/control, and measured formation buffs.
   - Broodmind favors swarm bodies, regeneration, strike decay, organic scaling, and costly adaptation.
   - Corsair favors rush, charge spikes, exposure, tempo pressure, and risky burst turns.
4. Add the record to `data/reward-cards.json` with:
   - stable kebab-case `id`
   - `classId`
   - `name`
   - `rarity`
   - `kind`
   - `cost`
   - `attack` and `guard` for units
   - `role`
   - `tags`
   - concise `text`
   - engine-supported `effects`
   - `art`
5. For generated/newer reward cards, use a final raster-art path when the artwork is ready:

```json
"art": "assets/art/rewards/generated/<card-id>.webp"
```

6. For passive modifiers, add records to `data/vector-modifiers.json` and use a final raster-art path when the artwork is ready:

```json
"art": "assets/art/modifiers/<class-id>-<modifier-id-without-class-prefix>.webp"
```

## Art Workflow

Do not generate deterministic SVG placeholders for cards or class modifiers. If properly generated artwork is not ready, the card or modifier is art-incomplete and should not be treated as ready for production play.

Use the prompt templates in `docs/art-generation.md` and the IP boundaries in `docs/research-and-ip.md`. Each art prompt should be based on the actual card/modifier name, class, rarity, function, role, tags, and rules text.

Save final card art as a strict portrait ratio:

- Preferred: `512x768` WebP.
- Acceptable for higher quality source art: any strict `2:3` portrait crop, then downscale or let the browser scale.
- Avoid in-image card frames, titles, rules text, logos, watermarks, and UI elements. The React card component owns the canonical card frame and text.

After saving the asset, update the relevant `art` field to point at the final `.webp` or `.png`.

## Canonical Card Frame Prompt

Use this prompt only when designing the React/CSS card frame or a non-art UI reference. Do not include this border in individual card art prompts, because the app should render the canonical frame consistently around every full card.

```text
Design a thin, premium digital card border for Vector Parallax: Convergence of the Vast, an original cosmic science-fantasy card battler. The border should feel like etched star-metal, refracted vector glass, and subtle circuit-lattice geometry, with restrained cyan, violet, and warm gold light. It should be elegant and narrow, not bulky, leaving generous safe padding for card title, cost, type labels, stats, and rules text. No logos, no readable text, no icons from existing franchises, no Magic: The Gathering trade dress, no Destiny/Bungie/Sony visual language, no set symbols, no watermark.
```

The current implementation renders this frame in CSS on `.deck-card-preview`, with React-owned title/rules/stats text and art inside the frame.

## IP Guardrails

Every card and art prompt must stay within these boundaries:

- Do not use Magic: The Gathering card names, frames, mana/color systems, set symbols, rules text, planes, creature types, or trade dress.
- Do not use Destiny, Bungie, Sony, Guardian, Ghost, Traveler, subclass, weapon, armor, enemy faction, UI icon, location, lore term, or logo.
- Do not request resemblance to Star Wars, Warhammer, Mass Effect, Alien, StarCraft, or other recognizable entertainment properties.
- Require original characters, species, ships, architecture, equipment, symbols, and silhouettes.
- Avoid readable text, logos, watermarks, card borders, and UI frames inside art.

See `docs/research-and-ip.md` for the full research notes.

## Validation

After card or art changes, run:

```bash
npm run build
npm run verify:rules
npm run verify:gameplay
npm run package:production
```

For art-only changes, also check for accidental generated text or placeholder SVG references:

```bash
rg -n "<text|</text>|font-family|font-size|generated/.+\\.svg|modifiers/.+\\.svg" data public/assets/art/rewards/generated public/assets/art/modifiers
```

Known legacy SVG references may exist until replaced, but no new cards or modifiers should introduce them.

## Future Balance Notes

- Avoid duplicating existing cards with only bigger numbers. New cards should create decisions around timing, sequencing, board state, and class burden.
- Prefer one clear mechanical identity per card.
- If a new effect type is needed, implement and test it in `src/game/engine.ts` before adding cards that depend on it.
- Quest rewards should bias toward class-coherent cards or modifiers and should not grant default-deck cards as premium drops.
