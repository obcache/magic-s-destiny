import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const apiPort = randomInt(26001, 30000);
const clientPort = randomInt(30001, 34000);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const appUrl = `http://127.0.0.1:${clientPort}`;
const outputDir = path.join(os.tmpdir(), 'astral-rift-google-ui');
const databasePath = path.join(outputDir, `google-ui-${Date.now()}.sqlite`);
fs.mkdirSync(outputDir, { recursive: true });

function start(command, args, env) {
  const child = spawn(command, args, { cwd: process.cwd(), env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (chunk) => { log += chunk.toString(); });
  child.stderr.on('data', (chunk) => { log += chunk.toString(); });
  child.readLog = () => log;
  return child;
}

const server = start(process.execPath, ['server/index.js'], {
  PORT: String(apiPort),
  ASTRAL_DB_PATH: databasePath,
  GOOGLE_CLIENT_ID: 'mock-client.apps.googleusercontent.com',
});
const vite = start(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(clientPort), '--strictPort'], {
  VITE_API_PROXY: apiUrl,
});

async function waitFor(url, child) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Process exited before ${url} was ready.\n${child.readLog()}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Retry while the local process starts.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${url}.\n${child.readLog()}`);
}

async function stop(child) {
  if (child.exitCode !== null) return;
  child.kill();
  await new Promise((resolve) => child.once('exit', resolve));
}

function syntheticProfile() {
  const defaultDeck = (classId, cardIds) => ({
    default: { id: `default-${classId}`, name: 'Standard Issue', classId, cardIds },
    custom: null,
    equippedDeckId: `default-${classId}`,
  });
  return {
    user: {
      id: 'google-ui-pilot',
      username: 'google_ui_pilot',
      email: 'google.ui@example.test',
      displayName: 'Google UI Pilot',
      role: 'player',
      status: 'active',
      avatarUrl: null,
      authProviders: ['google'],
      createdAt: new Date().toISOString(),
    },
    rank: { tier: 'Cadet', points: 0, level: 1, nextTierAt: 100 },
    stats: { matchesPlayed: 0, wins: 0, losses: 0 },
    inventory: [],
    quests: [],
    decks: {
      starforged: defaultDeck('starforged', ['nova-apprentice']),
      broodmind: defaultDeck('broodmind', ['spore-relay']),
      corsair: defaultDeck('corsair', ['ion-runner']),
    },
  };
}

async function installGoogleMock(page) {
  await page.route('https://accounts.google.com/gsi/client', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
        (() => {
          let configuration;
          window.google = { accounts: { id: {
            initialize(value) { configuration = value; },
            renderButton(parent) {
              const button = document.createElement('button');
              button.type = 'button';
              button.textContent = 'Continue with Google';
              button.setAttribute('aria-label', 'Continue with Google');
              button.style.cssText = 'width:100%;height:44px;border:1px solid #747775;border-radius:4px;background:#fff;color:#1f1f1f;font:500 14px Arial;cursor:pointer';
              button.addEventListener('click', () => configuration.callback({ credential: 'mock-google-credential', select_by: 'btn' }));
              parent.appendChild(button);
            }
          } } };
        })();
      `,
    }),
  );
  await page.route('**/api/auth/google', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ profile: syntheticProfile() }) });
  });
}

const browser = await chromium.launch({ headless: true });
const errors = [];

try {
  await Promise.all([waitFor(`${apiUrl}/api/health`, server), waitFor(appUrl, vite)]);
  const googleConfig = await fetch(`${apiUrl}/api/auth/google/config`).then((response) => response.json());
  if (googleConfig.clientId !== 'mock-client.apps.googleusercontent.com' || !googleConfig.nonce) {
    throw new Error('Google configuration endpoint did not return client ID and nonce.');
  }
  const invalidCredential = await fetch(`${apiUrl}/api/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: 'not-a-google-id-token' }),
  });
  if (invalidCredential.status !== 401) {
    throw new Error(`Invalid Google credential returned ${invalidCredential.status} instead of 401.`);
  }

  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  desktop.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  desktop.on('pageerror', (error) => errors.push(String(error)));
  await installGoogleMock(desktop);
  await desktop.goto(appUrl, { waitUntil: 'domcontentloaded' });
  if ((await desktop.title()) !== 'Astral Rift') throw new Error('Unexpected page title.');
  await desktop.getByRole('button', { name: /Open guest account menu/i }).click();
  await desktop.getByRole('button', { name: 'Continue with Google' }).waitFor();
  await desktop.screenshot({ path: path.join(outputDir, 'google-auth-desktop.png') });
  await desktop.getByRole('button', { name: 'Continue with Google' }).click();
  await desktop.getByRole('heading', { name: /Cadet/i }).waitFor();
  await desktop.getByText('Google connected').waitFor();
  await desktop.screenshot({ path: path.join(outputDir, 'google-profile-desktop.png') });
  await desktop.close();

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  mobile.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  mobile.on('pageerror', (error) => errors.push(String(error)));
  await installGoogleMock(mobile);
  await mobile.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await mobile.getByRole('button', { name: /Open guest account menu/i }).click();
  await mobile.getByRole('button', { name: 'Continue with Google' }).waitFor();
  const dialog = await mobile.locator('.profile-dialog').evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  if (dialog.scrollWidth > dialog.clientWidth) throw new Error(`Mobile Google auth dialog overflows: ${JSON.stringify(dialog)}`);
  await mobile.screenshot({ path: path.join(outputDir, 'google-auth-mobile.png') });
  await mobile.close();

  if (errors.length > 0) throw new Error(`Browser errors: ${errors.join(' | ')}`);
  console.log(JSON.stringify({ ok: true, appUrl, outputDir, mobileDialog: dialog }, null, 2));
} finally {
  await browser.close();
  await Promise.all([stop(vite), stop(server)]);
  for (const suffix of ['', '-shm', '-wal']) fs.rmSync(`${databasePath}${suffix}`, { force: true });
}
