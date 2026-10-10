import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const launchUrl = url.includes('?') ? `${url}&screen=launch` : `${url}?screen=launch`;
const outDir = path.resolve('output/web-game');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const errors = [];

async function installGuestApi(targetPage) {
  await targetPage.route('**/api/index.php*', async (route) => {
    const apiRoute = new URL(route.request().url()).searchParams.get('route');
    if (apiRoute === '/auth/session') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ profile: null }) });
      return;
    }
    if (apiRoute === '/auth/google/status') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false }) });
      return;
    }
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Test API unavailable.' }) });
  });
}

await installGuestApi(page);

page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

async function state() {
  const raw = await page.evaluate(() => window.render_game_to_text?.() ?? '{}');
  return JSON.parse(raw);
}

async function startCorsairAttempt() {
  await page.goto(launchUrl, { waitUntil: 'domcontentloaded' });
  await page.locator('.class-select-button').filter({ hasText: 'Ion Corsair' }).click();
  await page.getByRole('button', { name: /Begin Battle/i }).click();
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
if (cardKinds.length !== 7 || cardKinds.some((kind) => !['Unit', 'Ability'].includes(kind))) {
  throw new Error(`Expected seven visible Unit/Ability labels, got: ${cardKinds.join(', ')}`);
}

await page.locator('button[aria-label="Play unit Ion Runner"]').first().dispatchEvent('click');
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
if (snapshot.game.player.handCards.length !== 7) {
  throw new Error(`Expected hand to refill to seven cards, got ${snapshot.game.player.handCards.length}.`);
}
for (const instanceId of retainedInstanceIds) {
  if (!snapshot.game.player.handCards.some((card) => card.instanceId === instanceId)) {
    throw new Error(`Unused hand card ${instanceId} was replaced instead of retained.`);
  }
}
for (let cycle = 0; snapshot.game.enemy.board.length === 0 && cycle < 4; cycle += 1) {
  await page.getByRole('button', { name: /End Turn/i }).click();
  await page.waitForFunction(() => {
    const parsed = JSON.parse(window.render_game_to_text?.() ?? '{}');
    return parsed.game?.turn === 'player' || parsed.game?.winner;
  });
  snapshot = await state();
  if (snapshot.game.winner) break;
}
if (snapshot.game.enemy.board.length === 0) {
  throw new Error('Expected enemy units after several AI turns for core-guard verification.');
}
const readyPlayerUnit = page.locator('button.unit-card.player.targetable').first();
if ((await readyPlayerUnit.count()) === 0) {
  for (let cycle = 0; cycle < 10 && (await page.locator('button.unit-card.player.targetable').count()) === 0; cycle += 1) {
    const rushUnit = page.locator('button[aria-label="Play unit Ion Runner"]:not([disabled])').first();
    if ((await rushUnit.count()) > 0) {
      await rushUnit.click();
      await page.waitForFunction(() => {
        const parsed = JSON.parse(window.render_game_to_text?.() ?? '{}');
        return parsed.game?.player.board.some((unit) => unit.name === 'Ion Runner' && unit.canAttack);
      });
      break;
    }
    await page.getByRole('button', { name: /End Turn/i }).click();
    await page.waitForFunction(() => {
      const parsed = JSON.parse(window.render_game_to_text?.() ?? '{}');
      return parsed.game?.turn === 'player' || parsed.game?.winner;
    });
    snapshot = await state();
    if (snapshot.game.winner) break;
  }
}
if ((await readyPlayerUnit.count()) > 0) {
  await readyPlayerUnit.click();
}
const guardedCore = page.locator('button.core-panel').first();
if (!(await guardedCore.isDisabled())) {
  throw new Error('Enemy core remained directly attackable while guarded by units.');
}
const guardedLabel = await guardedCore.getAttribute('aria-label');
if (!guardedLabel?.includes('guarded by units')) {
  throw new Error(`Guarded core did not expose a clear accessible state: ${guardedLabel}`);
}
async function measureDesktopGeometry() {
  return page.evaluate(() => {
    const enemyLane = document.querySelector('.enemy-lane')?.getBoundingClientRect();
    const ribbon = document.querySelector('.turn-ribbon')?.getBoundingClientRect();
    const playerLane = document.querySelector('.player-lane')?.getBoundingClientRect();
    const arena = document.querySelector('.arena-panel')?.getBoundingClientRect();
    const hand = document.querySelector('.hand-panel')?.getBoundingClientRect();
    return enemyLane && ribbon && playerLane && arena && hand
      ? {
          enemyToRibbon: ribbon.top - enemyLane.bottom,
          ribbonToPlayer: playerLane.top - ribbon.bottom,
          arenaToHand: hand.top - arena.bottom,
        }
      : null;
  });
}

const desktopGeometries = {};
for (const viewport of [
  { width: 1280, height: 720 },
  { width: 1366, height: 900 },
  { width: 1920, height: 993 },
  { width: 2560, height: 1440 },
]) {
  await page.setViewportSize(viewport);
  await page.waitForTimeout(50);
  const geometry = await measureDesktopGeometry();
  const key = `${viewport.width}x${viewport.height}`;
  desktopGeometries[key] = geometry;
  if (
    !geometry ||
    geometry.enemyToRibbon < 0 ||
    geometry.ribbonToPlayer < 0 ||
    geometry.arenaToHand < 0 ||
    geometry.arenaToHand > 20
  ) {
    throw new Error(`Desktop battlefield geometry is inconsistent at ${key}: ${JSON.stringify(geometry)}`);
  }
}
if (errors.length > 0) {
  throw new Error(`Browser errors: ${errors.join(' | ')}`);
}

fs.writeFileSync(path.join(outDir, 'dom-flow-state.json'), JSON.stringify(snapshot, null, 2));
await page.screenshot({ path: path.join(outDir, 'dom-flow.png'), fullPage: true });

const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
await installGuestApi(mobilePage);
mobilePage.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
mobilePage.on('pageerror', (error) => errors.push(String(error)));
await mobilePage.goto(launchUrl, { waitUntil: 'domcontentloaded' });
await mobilePage.getByRole('button', { name: /Begin Battle/i }).click();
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
      desktopGeometries,
    },
    null,
    2,
  ),
);
