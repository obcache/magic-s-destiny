import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const launchUrl = url.includes('?') ? `${url}&screen=launch` : `${url}?screen=launch`;
const outputDir = path.resolve('output/api-routing');
fs.mkdirSync(outputDir, { recursive: true });

const matchId = '11111111-1111-4111-8111-111111111111';
const now = new Date().toISOString();
const waitingPlayer = {
  playerId: 'waiting-player',
  playerName: 'Waiting Pilot',
  classId: 'broodmind',
  joinedAt: now,
  side: 'player',
};
let incomingPlayer = null;
let matchState = null;
let joinCount = 0;
const requests = [];
const errors = [];

function combatant(side, name, classId) {
  return {
    side,
    name,
    classId,
    hp: 30,
    shield: 0,
    charge: 2,
    maxCharge: 2,
    deckCardIds:
      classId === 'broodmind'
        ? ['spore-relay', 'husk-vanguard', 'neural-fog', 'brood-bloom', 'synapse-matriarch']
        : ['nova-apprentice', 'gravity-lance', 'aegis-bloom', 'prism-regent', 'chrono-suture'],
    hand:
      classId === 'broodmind'
        ? [{ instanceId: 'spore-relay-test', cardId: 'spore-relay' }]
        : [{ instanceId: 'nova-apprentice-test', cardId: 'nova-apprentice' }],
    board: [],
    deckRefills: 1,
    status: {
      vulnerableAmount: 0,
      vulnerableTurns: 0,
    },
  };
}

function createMatchState(body) {
  return {
    id: matchId,
    turn: 'enemy',
    round: 1,
    player: combatant('player', waitingPlayer.playerName, waitingPlayer.classId),
    enemy: combatant('enemy', body.playerName || 'Vector Pilot', body.classId || 'starforged'),
    selectedAttackerId: null,
    winner: null,
    log: [
      `${waitingPlayer.playerName} enters as Broodmind.`,
      `${body.playerName || 'Vector Pilot'} answers as Starforged.`,
      'Server-authored PvP state synchronized.',
    ],
  };
}

function matchPayload(playerId) {
  const players = [waitingPlayer, incomingPlayer];
  return {
    matchId,
    status: matchState?.winner ? 'complete' : 'active',
    players,
    youAre: playerId === waitingPlayer.playerId ? 'player' : 'enemy',
    currentPlayerId: matchState?.turn === 'player' ? waitingPlayer.playerId : incomingPlayer.playerId,
    turnDeadlineMs: Date.now() + 90_000,
    serverTimeMs: Date.now(),
    winnerPlayerId: null,
    endedReason: null,
    state: matchState,
    createdAt: now,
    updatedAt: new Date().toISOString(),
  };
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

await page.route('**/api/index.php*', async (route) => {
  const request = route.request();
  const apiRoute = new URL(request.url()).searchParams.get('route');
  requests.push({ method: request.method(), route: apiRoute, url: request.url(), body: request.postData() });

  if (apiRoute === '/auth/session') {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ profile: null }) });
    return;
  }
  if (apiRoute === '/auth/google/status') {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false }) });
    return;
  }
  if (apiRoute === '/matchmaking/join') {
    joinCount += 1;
    const body = JSON.parse(request.postData() ?? '{}');
    if (joinCount === 1) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'queued', waitingPlayers: 1 }) });
      return;
    }
    incomingPlayer = {
      playerId: body.playerId,
      playerName: body.playerName || 'Vector Pilot',
      classId: body.classId || 'starforged',
      joinedAt: now,
      side: 'enemy',
    };
    matchState = createMatchState(body);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'matched', match: { ...matchPayload(incomingPlayer.playerId), state: matchState } }),
    });
    return;
  }
  if (request.method() === 'DELETE' && apiRoute?.startsWith('/matchmaking/')) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ removed: 1, waitingPlayers: 0 }) });
    return;
  }
  const matchRoute = apiRoute?.match(/^\/matches\/([^/]+)\/players\/([^/]+)(\/actions|\/leave)?$/);
  if (matchRoute && matchRoute[1] === matchId && incomingPlayer) {
    if (request.method() === 'POST' && matchRoute[3] === '/leave') {
      matchState = {
        ...matchState,
        winner: matchRoute[2] === incomingPlayer.playerId ? 'player' : 'enemy',
        log: ['A pilot withdrew from the engagement.', ...matchState.log].slice(0, 9),
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...matchPayload(matchRoute[2]), status: 'forfeit', endedReason: 'forfeit' }),
      });
      return;
    }
    if (request.method() === 'POST' && matchRoute[3]) {
      const action = JSON.parse(request.postData() ?? '{}');
      if (action.type === 'endTurn') {
        matchState = {
          ...matchState,
          turn: 'player',
          log: ['Incoming pilot ended their turn.', ...matchState.log].slice(0, 9),
        };
      }
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(matchPayload(matchRoute[2])),
    });
    return;
  }

  await route.fulfill({
    status: 404,
    contentType: 'application/json',
    body: JSON.stringify({ error: `Unexpected test route: ${apiRoute}` }),
  });
});

await page.goto(launchUrl, { waitUntil: 'domcontentloaded' });
await page.screenshot({ path: path.join(outputDir, 'deployed-setup.png'), fullPage: true });
await page.getByRole('button', { name: /Open guest account menu/i }).click();
await page.getByText('Google sign-in is not configured').waitFor();
await page.getByRole('button', { name: 'Back to game' }).click();
await page.getByRole('button', { name: 'Find Match' }).click();
await page.locator('.pvp-mode .readiness-state').getByText('Queued for matchmaking. Waiting pilots: 1.').waitFor();
await page.locator('.global-queue-badge').getByText('Queued for matchmaking. Waiting pilots: 1.').waitFor();
await page.getByRole('button', { name: 'Leave Queue' }).click();
await page.getByRole('button', { name: 'Find Match' }).click();
await page.waitForFunction(() => {
  const text = window.render_game_to_text?.();
  return text && JSON.parse(text).phase === 'playing';
});

const stateAfterMatch = JSON.parse(await page.evaluate(() => window.render_game_to_text?.() ?? '{}'));
if (stateAfterMatch.phase !== 'playing' || !stateAfterMatch.game) {
  throw new Error(`Matched queue response did not start synchronized PvP gameplay: ${JSON.stringify(stateAfterMatch)}`);
}

await page.getByRole('button', { name: /End Turn/i }).click();
await page.waitForFunction(() => {
  const text = window.render_game_to_text?.();
  return text && JSON.parse(text).game?.turn === 'enemy';
});
await page.getByRole('button', { name: 'Return to home' }).click();

const expected = [
  ['GET', '/auth/session'],
  ['GET', '/auth/google/status'],
  ['POST', '/matchmaking/join'],
  ['GET', `/matches/${matchId}/players/${incomingPlayer.playerId}`],
  ['POST', `/matches/${matchId}/players/${incomingPlayer.playerId}/actions`],
  ['POST', `/matches/${matchId}/players/${incomingPlayer.playerId}/leave`],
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
