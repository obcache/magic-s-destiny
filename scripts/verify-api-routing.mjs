import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const outputDir = path.resolve('output/api-routing');
fs.mkdirSync(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const requests = [];
const errors = [];

page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

await page.route('**/api/index.php*', async (route) => {
  const request = route.request();
  const apiRoute = new URL(request.url()).searchParams.get('route');
  requests.push({ method: request.method(), route: apiRoute, url: request.url() });
  const responses = {
    '/auth/session': { profile: null },
    '/auth/google/status': { enabled: false },
    '/matchmaking/join': { status: 'queued', waitingPlayers: 1 },
  };
  if (request.method() === 'DELETE' && apiRoute?.startsWith('/matchmaking/')) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ removed: 1, waitingPlayers: 0 }) });
    return;
  }
  const payload = responses[apiRoute];
  await route.fulfill({
    status: payload ? 200 : 404,
    contentType: 'application/json',
    body: JSON.stringify(payload ?? { error: 'Unexpected test route.' }),
  });
});

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.screenshot({ path: path.join(outputDir, 'deployed-setup.png'), fullPage: true });
await page.getByRole('button', { name: /Open guest account menu/i }).click();
await page.getByText('Google sign-in is not configured').waitFor();
await page.getByRole('button', { name: 'Back to game' }).click();
await page.getByRole('button', { name: 'Find Match' }).click();
await page.getByText('Queued for matchmaking. Waiting pilots: 1.').waitFor();
await page.getByRole('button', { name: 'Leave Queue' }).click();

const expected = [
  ['GET', '/auth/session'],
  ['GET', '/auth/google/status'],
  ['POST', '/matchmaking/join'],
];
for (const [method, route] of expected) {
  if (!requests.some((request) => request.method === method && request.route === route)) {
    throw new Error(`Missing ${method} ${route}: ${JSON.stringify(requests)}`);
  }
}
const leave = requests.find((request) => request.method === 'DELETE' && request.route?.startsWith('/matchmaking/'));
if (!leave) throw new Error(`Missing matchmaking DELETE: ${JSON.stringify(requests)}`);
if (requests.some((request) => !request.url.includes('/api/index.php?route='))) {
  throw new Error(`A request bypassed the rewrite-free PHP entry point: ${JSON.stringify(requests)}`);
}
if (errors.length > 0) throw new Error(`Browser errors: ${errors.join(' | ')}`);

await browser.close();
console.log(JSON.stringify({ ok: true, requests }, null, 2));
