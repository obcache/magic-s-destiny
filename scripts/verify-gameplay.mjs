import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const outDir = path.resolve('output/web-game');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const errors = [];

page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

async function state() {
  const raw = await page.evaluate(() => window.render_game_to_text?.() ?? '{}');
  return JSON.parse(raw);
}

async function startCorsairAttempt() {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ion Corsair/i }).click();
  await page.getByRole('button', { name: /Practice Skirmish/i }).click();
  await page.waitForFunction(() => window.render_game_to_text?.().includes('"phase":"playing"'));
}

let snapshot;
for (let attempt = 0; attempt < 10; attempt += 1) {
  await startCorsairAttempt();
  snapshot = await state();
  if (snapshot.game.player.hand.includes('Ion Runner')) break;
}

if (!snapshot?.game.player.hand.includes('Ion Runner')) {
  throw new Error('Could not draw Ion Runner after 10 attempts.');
}

const initialHandCards = snapshot.game.player.handCards;
const playedCard = initialHandCards.find((card) => card.name === 'Ion Runner');
if (!playedCard) throw new Error('Ion Runner was named in hand but missing from handCards state.');
const retainedInstanceIds = initialHandCards
  .filter((card) => card.instanceId !== playedCard.instanceId)
  .map((card) => card.instanceId);
const cardKinds = await page.locator('.hand-card .card-kind').allTextContents();
if (cardKinds.length !== 5 || cardKinds.some((kind) => !['Unit', 'Ability'].includes(kind))) {
  throw new Error(`Expected five visible Unit/Ability labels, got: ${cardKinds.join(', ')}`);
}

await page.locator('button[aria-label="Play unit Ion Runner"]').first().click();
await page.waitForFunction(() => {
  const parsed = JSON.parse(window.render_game_to_text?.() ?? '{}');
  return parsed.game?.player.board.some((unit) => unit.name === 'Ion Runner');
});

await page.locator('button[aria-label="Select Ion Runner"]').first().click();
await page.locator('button.core-panel.targetable').click();

snapshot = await state();
if (snapshot.game.enemy.hp >= 30) {
  throw new Error(`Expected enemy core damage after Ion Runner attack, got ${snapshot.game.enemy.hp} HP.`);
}

await page.getByRole('button', { name: /End Turn/i }).click();
await page.waitForFunction(() => {
  const parsed = JSON.parse(window.render_game_to_text?.() ?? '{}');
  return parsed.game?.turn === 'player' && parsed.game?.round >= 2;
});

snapshot = await state();
if (snapshot.game.player.deckRefills < 2) {
  throw new Error('Expected player deck refill after enemy turn.');
}
if (snapshot.game.player.handCards.length !== 5) {
  throw new Error(`Expected hand to refill to five cards, got ${snapshot.game.player.handCards.length}.`);
}
for (const instanceId of retainedInstanceIds) {
  if (!snapshot.game.player.handCards.some((card) => card.instanceId === instanceId)) {
    throw new Error(`Unused hand card ${instanceId} was replaced instead of retained.`);
  }
}
if (snapshot.game.enemy.board.length === 0) {
  throw new Error('Expected enemy units after the first AI turn for core-guard verification.');
}
await page.locator('button[aria-label="Select Ion Runner"]').first().click();
const guardedCore = page.locator('button.core-panel').first();
if (!(await guardedCore.isDisabled())) {
  throw new Error('Enemy core remained directly attackable while guarded by units.');
}
const guardedLabel = await guardedCore.getAttribute('aria-label');
if (!guardedLabel?.includes('guarded by units')) {
  throw new Error(`Guarded core did not expose a clear accessible state: ${guardedLabel}`);
}
if (errors.length > 0) {
  throw new Error(`Browser errors: ${errors.join(' | ')}`);
}

fs.writeFileSync(path.join(outDir, 'dom-flow-state.json'), JSON.stringify(snapshot, null, 2));
await page.screenshot({ path: path.join(outDir, 'dom-flow.png'), fullPage: true });

const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
mobilePage.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
mobilePage.on('pageerror', (error) => errors.push(String(error)));
await mobilePage.goto(url, { waitUntil: 'domcontentloaded' });
await mobilePage.getByRole('button', { name: /Practice Skirmish/i }).click();
await mobilePage.waitForFunction(() => window.render_game_to_text?.().includes('"phase":"playing"'));
const mobileState = JSON.parse(await mobilePage.evaluate(() => window.render_game_to_text?.() ?? '{}'));
fs.writeFileSync(path.join(outDir, 'mobile-state.json'), JSON.stringify(mobileState, null, 2));
await mobilePage.screenshot({ path: path.join(outDir, 'mobile-gameplay.png'), fullPage: true });
await mobilePage.close();

await browser.close();

console.log(
  JSON.stringify(
    {
      ok: true,
      round: snapshot.game.round,
      playerHp: snapshot.game.player.hp,
      enemyHp: snapshot.game.enemy.hp,
      playerDeckRefills: snapshot.game.player.deckRefills,
      enemyDeckRefills: snapshot.game.enemy.deckRefills,
      retainedUnusedCards: retainedInstanceIds.length,
      visibleCardKinds: cardKinds,
      guardedCoreDisabled: true,
    },
    null,
    2,
  ),
);
