import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const outDir = path.resolve('output/quest-notification');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
const suffix = Date.now().toString(36);
const username = `quest_${suffix}`;

page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

async function gameState() {
  return JSON.parse(await page.evaluate(() => window.render_game_to_text?.() ?? '{}'));
}

await page.goto(`${url}/?screen=launch`, { waitUntil: 'domcontentloaded' });
await page.getByRole('button', { name: /Open guest account menu/i }).click();
await page.getByRole('button', { name: 'Register' }).click();
await page.getByLabel('Username').fill(username);
await page.getByLabel('Email').fill(`${username}@example.test`);
await page.getByLabel('Display name').fill('Quest Route Pilot');
await page.getByLabel('Password').fill('quest-route-pass-42');
await page.locator('.auth-form button[type="submit"]').click();
await page.getByRole('heading', { name: /Cadet/i }).waitFor();
await page.getByRole('button', { name: 'Back to game' }).click();
await page.getByRole('button', { name: /Begin Battle/i }).click();
await page.waitForFunction(() => window.render_game_to_text?.().includes('"phase":"playing"'));

let snapshot = await gameState();
for (let step = 0; step < 80 && !snapshot.game?.winner; step += 1) {
  if (snapshot.game.turn === 'enemy') {
    await page.evaluate(() => window.advanceTime?.());
    await page.waitForTimeout(25);
    snapshot = await gameState();
    continue;
  }

  await page.getByRole('button', { name: /End Turn/i }).click();
  await page.waitForTimeout(20);
  snapshot = await gameState();
}

if (!snapshot.game?.winner) throw new Error(`Practice match did not finish after ${snapshot.game?.round ?? 0} rounds.`);

const questNotice = page.locator('.match-reward-card.actionable');
await questNotice.waitFor({ timeout: 15000 });
await questNotice.getByText(/quest complete/i).waitFor();
await page.screenshot({ path: path.join(outDir, 'quest-complete-notification.png'), fullPage: true });
await questNotice.click();

await page.getByRole('heading', { name: 'Quests' }).waitFor();
const activeClass = page.locator('.class-tabs[aria-label="Quest class"] button.active');
if (!(await activeClass.textContent())?.includes('Starforged')) {
  throw new Error(`Quest notification opened the wrong class: ${await activeClass.textContent()}`);
}
const fieldCalibration = page.locator('.quest-row.complete').filter({ hasText: 'Field Calibration' });
await fieldCalibration.getByRole('button', { name: 'Claim', exact: true }).waitFor();
await page.screenshot({ path: path.join(outDir, 'quest-panel-routed.png'), fullPage: true });

if (errors.length > 0) throw new Error(`Browser errors: ${errors.join(' | ')}`);
await browser.close();

console.log(
  JSON.stringify(
    {
      ok: true,
      username,
      winner: snapshot.game.winner,
      rounds: snapshot.game.round,
      questPanelClass: 'starforged',
      fieldCalibrationReady: true,
    },
    null,
    2,
  ),
);
