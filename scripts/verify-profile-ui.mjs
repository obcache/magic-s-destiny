import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const outDir = path.resolve('output/profile-ui');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const errors = [];
const suffix = Date.now().toString(36);
const username = `ui_${suffix}`;
const password = 'profile-test-pass-42';

function monitor(page) {
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
}

const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
monitor(desktop);
await desktop.goto(url, { waitUntil: 'domcontentloaded' });
await desktop.getByRole('button', { name: /Open guest account menu/i }).click();
await desktop.getByText('Google sign-in is not configured').waitFor();
await desktop.screenshot({ path: path.join(outDir, 'desktop-google-disabled.png') });
await desktop.getByRole('button', { name: 'Register' }).click();
await desktop.getByLabel('Username').fill(username);
await desktop.getByLabel('Email').fill(`${username}@example.test`);
await desktop.getByLabel('Display name').fill('Profile Test Pilot');
await desktop.getByLabel('Password').fill(password);
await desktop.locator('.auth-form button[type="submit"]').click();
await desktop.getByRole('heading', { name: /Cadet/i }).waitFor();

const avatar = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
await desktop.locator('.avatar-upload input').setInputFiles({ name: 'pilot-avatar.png', mimeType: 'image/png', buffer: avatar });
await desktop.waitForFunction(() => document.querySelector('.profile-avatar-block img')?.getAttribute('src')?.includes('/api/users/'));
await desktop.screenshot({ path: path.join(outDir, 'desktop-overview.png') });

await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'decks' }).click();
await desktop.getByRole('heading', { name: 'Deck forge' }).waitFor();
const heliosRow = desktop.getByLabel('Inspect Helios Paragon');
await heliosRow.hover();
const heliosPreview = desktop.getByLabel('Inspecting Helios Paragon');
await heliosPreview.waitFor();
await heliosPreview.locator('.rarity-label.exotic').waitFor();
await heliosPreview.getByText(/add 6 core shield/i).waitFor();
const brokenRewardImages = await desktop.locator('img[src*="/assets/art/rewards/"]').evaluateAll((images) =>
  images.filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.getAttribute('src')),
);
if (brokenRewardImages.length > 0) throw new Error(`Reward art failed to load: ${brokenRewardImages.join(', ')}`);
await desktop.getByRole('button', { name: 'Save and equip' }).click();
await desktop.getByRole('button', { name: 'Use default' }).waitFor();
await desktop.screenshot({ path: path.join(outDir, 'desktop-decks.png') });

await desktop.evaluate(async (matchId) => {
  const response = await fetch('/api/progression/matches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ matchId, classId: 'starforged', won: true, rounds: 4 }),
  });
  if (!response.ok) throw new Error(`Progression request returned ${response.status}`);
}, `ui-match-${suffix}`);
await desktop.reload({ waitUntil: 'domcontentloaded' });
await desktop.getByRole('button', { name: /Open profile for Profile Test Pilot/i }).click();
await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'quests' }).click();
await desktop.getByRole('heading', { name: 'Quests' }).waitFor();
const fieldCalibration = desktop.locator('.quest-row').filter({ hasText: 'Field Calibration' });
await fieldCalibration.getByRole('button', { name: 'Claim', exact: true }).click();
await fieldCalibration.getByRole('button', { name: 'Claimed' }).waitFor();
await desktop.screenshot({ path: path.join(outDir, 'desktop-quests.png') });
await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'inventory' }).click();
await desktop.getByRole('heading', { name: 'Inventory' }).waitFor();
await desktop.screenshot({ path: path.join(outDir, 'desktop-inventory.png') });
await desktop.close();

const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
monitor(mobile);
await mobile.goto(url, { waitUntil: 'domcontentloaded' });
await mobile.getByRole('button', { name: /Open guest account menu/i }).click();
await mobile.getByLabel('Username or email').fill(username);
await mobile.getByLabel('Password').fill(password);
await mobile.locator('.auth-form button[type="submit"]').click();
await mobile.locator('.profile-sidebar nav button').filter({ hasText: 'decks' }).click();
await mobile.getByRole('heading', { name: 'Deck forge' }).waitFor();
await mobile.getByLabel('Inspect Singularity Crown').focus();
await mobile.getByLabel('Inspecting Singularity Crown').getByText(/deal 10 breach/i).waitFor();
await mobile.screenshot({ path: path.join(outDir, 'mobile-decks.png'), fullPage: true });

const mobileDialog = await mobile.locator('.profile-dialog').evaluate((element) => ({
  scrollWidth: element.scrollWidth,
  clientWidth: element.clientWidth,
  scrollHeight: element.scrollHeight,
  clientHeight: element.clientHeight,
}));
if (mobileDialog.scrollWidth > mobileDialog.clientWidth) {
  throw new Error(`Mobile profile overflows horizontally: ${JSON.stringify(mobileDialog)}`);
}

if (errors.length > 0) throw new Error(`Browser errors: ${errors.join(' | ')}`);
await browser.close();

console.log(
  JSON.stringify(
    {
      ok: true,
      username,
      desktopDeckEquipped: true,
      inspectedRewardCards: ['Helios Paragon', 'Singularity Crown'],
      brokenRewardImages,
      mobileDialog,
    },
    null,
    2,
  ),
);
