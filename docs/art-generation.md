# Reward Card Art Generation

For the full card/content workflow, including data entry, modifier passives, image-generation prompts, IP checks, and validation, start with `docs/card-generation-workflow.md`.

The 54 reward-card images in `public/assets/art/rewards/` were created with the built-in image generation tool. Every card has a distinct `512x768` WebP asset named after its card ID:

```text
/assets/art/rewards/<card-id>.webp
```

Each generation used the card name plus an original visual interpretation of its role and rules text from `data/reward-cards.json`. All prompts required portrait card art, one dominant focal subject, no border, no text, no logos, no watermark, and fully original character, creature, equipment, and architecture designs.

Newer reward cards and passive class modifiers may still reference legacy SVG placeholders under:

```text
public/assets/art/rewards/generated/*.svg
public/assets/art/modifiers/*.svg
```

Those SVGs are not considered final playable artwork. Do not create or regenerate deterministic SVG placeholders for new cards. If a card does not have properly generated artwork based on the card name, mechanics, class identity, and IP guardrails, treat the card as art-incomplete rather than masking the gap with placeholder art.

## Starforged Prompt

```text
Use case: stylized-concept
Asset type: portrait card artwork for an original science-fantasy turn-based card game
Primary request: <card name>, <card-specific scene derived from its original mechanic>.
Style/medium: premium painterly science-fantasy concept art, crisp readable silhouette, intricate coherent materials
Composition/framing: portrait 2:3 card-art crop, one dominant focal subject, important details away from the outer 8 percent, no border
Lighting/mood: radiant cosmic wonder with tactical clarity
Color palette: white gold, solar amber, restrained cyan, black space
Constraints: fully original visual design; no recognizable franchise costume, weapon, architecture, symbol, or insignia; no text, no logo, no card frame, no watermark
Avoid: resemblance to Magic: The Gathering, Destiny, Star Wars, Warhammer, or any existing entertainment property
```

## Broodmind Prompt

```text
Use case: stylized-concept
Asset type: portrait card artwork for an original science-fantasy turn-based card game
Primary request: <card name>, <card-specific scene derived from its original mechanic>.
Style/medium: premium painterly science-fantasy concept art, biological detail, crisp readable silhouette, alien but not horrific
Composition/framing: portrait 2:3 card-art crop, one dominant focal subject, important details away from the outer 8 percent, no border
Lighting/mood: strange cosmic vitality with tactical clarity
Color palette: bioluminescent teal, acid green, ultraviolet magenta, deep black space
Materials/textures: original chitin, mycelium, translucent membranes, mineralized organic armor
Constraints: fully original creature and setting design; no recognizable franchise species, architecture, symbol, or insignia; no text, no logo, no card frame, no watermark
Avoid: resemblance to Magic: The Gathering, Destiny, Alien, StarCraft, Warhammer, or any existing entertainment property
```

## Corsair Prompt

```text
Use case: stylized-concept
Asset type: portrait card artwork for an original science-fantasy turn-based card game
Primary request: <card name>, <card-specific scene derived from its original mechanic>.
Style/medium: premium painterly science-fantasy concept art, crisp kinetic silhouette, tactile salvage-built technology, fluid motion
Composition/framing: portrait 2:3 card-art crop, one dominant focal subject, strong diagonal motion, important details away from the outer 8 percent, no border
Lighting/mood: daring, fast, tactical, high contrast
Color palette: electric blue, signal coral, gunmetal, hot amber, deep black space
Materials/textures: original patched alloys, ceramic armor, energy glass, practical starship hardware
Constraints: fully original character, craft, and setting design; no recognizable franchise costume, weapon, ship, symbol, or insignia; no text, no logo, no card frame, no watermark
Avoid: resemblance to Magic: The Gathering, Destiny, Star Wars, Mass Effect, Warhammer, or any existing entertainment property
```
