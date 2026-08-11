import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const outDir = path.resolve('output/end-match-ui');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const errors = [];

await page.route('**/api/index.php*', async (route) => {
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

page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

async function state() {
  return JSON.parse(await page.evaluate(() => window.render_game_to_text?.() ?? '{}'));
}

await page.goto(`${url}/?screen=launch`, { waitUntil: 'domcontentloaded' });
await page.locator('.class-select-button').filter({ hasText: 'Ion Corsair' }).click();
await page.getByRole('button', { name: /Begin Battle/i }).click();
await page.waitForFunction(() => window.render_game_to_text?.().includes('"phase":"playing"'));

let snapshot = await state();
for (let turn = 0; turn < 80 && !snapshot.game?.winner; turn += 1) {
  if (snapshot.game?.turn === 'enemy') {
    await page.evaluate(() => window.advanceTime?.(750));
    snapshot = await state();
    continue;
  }

  for (let play = 0; play < 8; play += 1) {
    const playable = page.locator('button.hand-card:not([disabled])').first();
    if ((await playable.count()) === 0) break;
    await playable.dispatchEvent('click');
    const replacementPrompt = page.getByText(/Choose a unit to burn/i);
    if (await replacementPrompt.isVisible().catch(() => false)) {
      const replacementTarget = page.locator('button.unit-card.player.targetable').first();
      if ((await replacementTarget.count()) > 0) await replacementTarget.click();
    }
    await page.waitForTimeout(30);
    snapshot = await state();
    if (snapshot.game?.winner) break;
  }

  for (let attack = 0; attack < 8 && !snapshot.game?.winner; attack += 1) {
    const attacker = page.locator('button.unit-card.player.targetable').first();
    if ((await attacker.count()) === 0) break;
    await attacker.click();
    const core = page.locator('button.core-panel').first();
    if (await core.isEnabled()) {
      await core.click();
    } else {
      const defender = page.locator('button.unit-card.enemy.targetable').first();
      if ((await defender.count()) === 0) break;
      await defender.click();
    }
    await page.waitForTimeout(30);
    snapshot = await state();
  }

  if (!snapshot.game?.winner) {
    const endTurn = page.getByRole('button', { name: /End Turn/i });
    if (await endTurn.isEnabled()) await endTurn.click();
    await page.waitForFunction(() => {
      const parsed = JSON.parse(window.render_game_to_text?.() ?? '{}');
      return parsed.game?.turn === 'player' || parsed.game?.winner;
    });
    snapshot = await state();
  }
}

if (!snapshot.game?.winner) throw new Error('Could not finish a match within the verifier turn budget.');
const beginMatchPopoverButton = page.locator('.play-again-popover').getByRole('button', { name: 'Begin Match' });
await beginMatchPopoverButton.waitFor();
await page.screenshot({ path: path.join(outDir, 'play-again-popover.png'), fullPage: false });
await beginMatchPopoverButton.click();
await page.waitForFunction(() => {
  const parsed = JSON.parse(window.render_game_to_text?.() ?? '{}');
  return parsed.phase === 'playing' && !parsed.game?.winner;
});

if (errors.length > 0) throw new Error(`Browser errors: ${errors.join(' | ')}`);
await browser.close();

console.log(JSON.stringify({ ok: true, winner: snapshot.game.winner, restartedPlaying: true }, null, 2));
