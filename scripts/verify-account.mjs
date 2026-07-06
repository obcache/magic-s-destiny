import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';

const port = randomInt(19000, 26000);
const outputDir = path.resolve('output', 'account-api');
const databasePath = path.join(outputDir, `account-test-${Date.now()}.sqlite`);
fs.mkdirSync(outputDir, { recursive: true });

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(port), ASTRAL_DB_PATH: databasePath, GOOGLE_CLIENT_ID: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (chunk) => {
  serverLog += chunk.toString();
});
server.stderr.on('data', (chunk) => {
  serverLog += chunk.toString();
});

const baseUrl = `http://127.0.0.1:${port}/api`;
let cookie = '';

async function request(pathname, init = {}) {
  const headers = new Headers(init.headers);
  if (cookie) headers.set('Cookie', cookie);
  const response = await fetch(`${baseUrl}${pathname}`, { ...init, headers });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const isJson = response.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? await response.json() : await response.arrayBuffer();
  if (!response.ok) throw new Error(`${pathname} returned ${response.status}: ${JSON.stringify(payload)}`);
  return payload;
}

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      await request('/health');
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`Account API did not start.\n${serverLog}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  await waitForServer();
  const googleStatus = await request('/auth/google/status');
  assert(googleStatus.enabled === false, 'Google status should be disabled without GOOGLE_CLIENT_ID.');
  const suffix = Date.now().toString(36);
  const registration = await request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: `pilot_${suffix}`,
      email: `pilot_${suffix}@example.test`,
      displayName: 'API Test Pilot',
      password: 'test-passphrase-42',
    }),
  });
  assert(registration.profile?.user?.username === `pilot_${suffix}`, 'Registration did not return the new profile.');
  assert(registration.profile.user.authProviders.includes('password'), 'Password provider is missing from profile.');
  assert(registration.profile.quests.length === 12, 'Expected four independent quests for each of three classes.');
  assert(cookie.startsWith('astral_session='), 'Registration did not issue the session cookie.');

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  const avatar = await request('/profile/avatar', {
    method: 'PUT',
    headers: { 'Content-Type': 'image/png' },
    body: png,
  });
  assert(Boolean(avatar.profile.user.avatarUrl), 'Avatar upload did not update the profile URL.');
  const avatarBytes = await request(`/users/${avatar.profile.user.id}/avatar`);
  assert(avatarBytes.byteLength === png.length, 'Stored avatar bytes do not match the upload.');

  const match = await request('/progression/matches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ matchId: `verify-${suffix}`, classId: 'starforged', won: true, rounds: 4 }),
  });
  assert(match.profile.stats.matchesPlayed === 1, 'Match progress was not recorded.');
  assert(match.profile.inventory.length > 0, 'Match did not produce an inventory drop.');
  assert(match.completedQuestIds.includes('field-calibration'), 'Starforged Field Calibration did not complete.');
  assert(['rare', 'legendary', 'exotic'].includes(match.drop.rarity), 'Match drop has no reward rarity.');
  assert(
    !match.profile.decks.starforged.default.cardIds.includes(match.drop.cardId),
    'Match drop incorrectly came from the Standard Issue deck.',
  );
  const untouchedBroodQuest = match.profile.quests.find(
    (quest) => quest.id === 'field-calibration' && quest.classId === 'broodmind',
  );
  assert(untouchedBroodQuest?.progress === 0, 'Starforged match advanced the Broodmind quest.');

  const duplicate = await request('/progression/matches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ matchId: `verify-${suffix}`, classId: 'starforged', won: true, rounds: 4 }),
  });
  assert(duplicate.duplicate && duplicate.profile.stats.matchesPlayed === 1, 'Duplicate match reward was not idempotent.');

  const claim = await request('/quests/field-calibration/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classId: 'starforged' }),
  });
  assert(
    claim.profile.quests.find((quest) => quest.id === 'field-calibration' && quest.classId === 'starforged')?.claimed,
    'Class quest reward was not claimed.',
  );
  assert(claim.reward.cards.length === 1 && claim.reward.cards[0].rarity === 'rare', 'Easy quest did not award one Rare card.');

  let latestMatch = match;
  for (let matchNumber = 2; matchNumber <= 8; matchNumber += 1) {
    latestMatch = await request('/progression/matches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        matchId: `verify-${suffix}-${matchNumber}`,
        classId: 'starforged',
        won: true,
        rounds: 4,
      }),
    });
    const expectedCompletion = matchNumber === 2
      ? 'tactical-chain'
      : matchNumber === 4
        ? 'rift-dominance'
        : matchNumber === 8
          ? 'apex-signal'
          : null;
    if (expectedCompletion) {
      assert(latestMatch.completedQuestIds.includes(expectedCompletion), `${expectedCompletion} did not complete at match ${matchNumber}.`);
    }
  }

  const claimClassQuest = (questId) => request(`/quests/${questId}/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classId: 'starforged' }),
  });
  const mediumClaim = await claimClassQuest('tactical-chain');
  assert(
    mediumClaim.reward.cards.length === 2 && mediumClaim.reward.cards.every((card) => card.rarity === 'rare'),
    'Medium quest did not award two Rare cards.',
  );
  const hardClaim = await claimClassQuest('rift-dominance');
  assert(
    hardClaim.reward.cards.length === 1 && hardClaim.reward.cards[0].rarity === 'legendary',
    'Hard quest did not award one Legendary card.',
  );
  const apexClaim = await claimClassQuest('apex-signal');
  assert(
    apexClaim.reward.cards.length === 2
      && apexClaim.reward.cards.some((card) => card.rarity === 'legendary')
      && apexClaim.reward.cards.some((card) => card.rarity === 'exotic'),
    'Apex quest did not award one Legendary and one Exotic card.',
  );
  assert(
    apexClaim.profile.quests.filter((quest) => quest.classId === 'broodmind').every((quest) => quest.progress === 0),
    'Starforged quest run changed Broodmind quest progress.',
  );

  const standardDeck = apexClaim.profile.decks.starforged.default.cardIds;
  const customDeck = [...standardDeck];
  customDeck[customDeck.length - 1] = match.drop.cardId;
  const deck = await request('/decks/starforged', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Verified Array', cardIds: customDeck }),
  });
  assert(deck.profile.decks.starforged.equippedDeckId !== 'default-starforged', 'Custom deck was not equipped.');

  await request('/auth/logout', { method: 'POST' });
  const session = await request('/auth/session');
  assert(session.profile === null, 'Logout did not clear the session.');

  console.log(
    JSON.stringify(
      {
        ok: true,
        avatarBytes: avatarBytes.byteLength,
        matchDrop: match.drop,
        rankPoints: apexClaim.profile.rank.points,
        questClaimed: true,
        classQuestsClaimed: 4,
        dropRarity: match.drop.rarity,
        rewardCardAddedToDeck: match.drop.cardId,
        customDeckSize: standardDeck.length,
      },
      null,
      2,
    ),
  );
} finally {
  if (server.exitCode === null) {
    server.kill();
    await new Promise((resolve) => server.once('exit', resolve));
  }
  for (const suffix of ['', '-shm', '-wal']) {
    fs.rmSync(`${databasePath}${suffix}`, { force: true });
  }
}
