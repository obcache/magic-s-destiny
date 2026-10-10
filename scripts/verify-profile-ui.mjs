import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const launchUrl = url.includes('?') ? `${url}&screen=launch` : `${url}?screen=launch`;
const outDir = path.resolve('output/profile-ui');
fs.mkdirSync(outDir, { recursive: true });

const now = new Date().toISOString();
const defaultDecks = {
  starforged: [
    'nova-apprentice',
    'nova-apprentice',
    'nova-apprentice',
    'nova-apprentice',
    'gravity-lance',
    'gravity-lance',
    'gravity-lance',
    'gravity-lance',
    'aegis-bloom',
    'aegis-bloom',
    'aegis-bloom',
    'aegis-bloom',
    'prism-regent',
    'prism-regent',
    'prism-regent',
    'chrono-suture',
    'chrono-suture',
    'chrono-suture',
    'stellar-choir',
    'stellar-choir',
    'lattice-prayer',
    'lattice-prayer',
    'lattice-prayer',
    'starlit-reweave',
  ],
  broodmind: [
    'spore-relay',
    'spore-relay',
    'spore-relay',
    'spore-relay',
    'husk-vanguard',
    'husk-vanguard',
    'husk-vanguard',
    'husk-vanguard',
    'neural-fog',
    'neural-fog',
    'neural-fog',
    'neural-fog',
    'brood-bloom',
    'brood-bloom',
    'brood-bloom',
    'synapse-matriarch',
    'synapse-matriarch',
    'synapse-matriarch',
    'void-parasite',
    'void-parasite',
    'spore-prayer',
    'spore-prayer',
    'spore-prayer',
    'synaptic-molt',
  ],
  corsair: [
    'ion-runner',
    'ion-runner',
    'ion-runner',
    'ion-runner',
    'arc-saboteur',
    'arc-saboteur',
    'arc-saboteur',
    'arc-saboteur',
    'slipstream-feint',
    'slipstream-feint',
    'slipstream-feint',
    'slipstream-feint',
    'plasma-duel',
    'plasma-duel',
    'plasma-duel',
    'overclock-wing',
    'overclock-wing',
    'overclock-wing',
    'blade-comet',
    'blade-comet',
    'redline-prayer',
    'redline-prayer',
    'redline-prayer',
    'blackout-reroute',
  ],
};

let profile = {
  user: {
    id: 'profile-ui-user',
    username: 'profile_ui',
    email: 'profile-ui@example.test',
    displayName: 'Profile Test Pilot',
    role: 'pilot',
    status: 'active',
    avatarUrl: null,
    authProviders: ['password'],
    createdAt: now,
    lastClassId: 'starforged',
  },
  rank: { tier: 'Cadet', points: 145, level: 3, nextTierAt: 250 },
  stats: { matchesPlayed: 7, wins: 4, losses: 3 },
  skill: {
    pve: { rating: 1039, matches: 7, wins: 4, losses: 3 },
    pvp: { rating: 1000, matches: 0, wins: 0, losses: 0 },
  },
  inventory: [
    { cardId: 'helios-paragon', quantity: 1, source: 'test', acquiredAt: now },
    { cardId: 'singularity-crown', quantity: 1, source: 'test', acquiredAt: now },
    { cardId: 'halo-interdict', quantity: 1, source: 'test', acquiredAt: now },
    { cardId: 'solar-warden', quantity: 1, source: 'test', acquiredAt: now },
    { cardId: 'worldseed-matron', quantity: 1, source: 'test', acquiredAt: now },
    { cardId: 'voidwake-captain', quantity: 1, source: 'test', acquiredAt: now },
  ],
  decks: Object.fromEntries(
    Object.entries(defaultDecks).map(([classId, cardIds]) => {
      const starterDeck =
        classId === 'starforged'
          ? {
              id: 'starforged-burst',
              name: 'Burst Vault',
              classId,
              cardIds: [
                'nova-apprentice',
                'nova-apprentice',
                'helios-paragon',
                'prism-regent',
                'prism-regent',
                'aegis-bloom',
                'aegis-bloom',
                'aegis-bloom',
                'halo-interdict',
                'chrono-suture',
                'chrono-suture',
                'gravity-lance',
                'gravity-lance',
                'gravity-lance',
                'singularity-crown',
              ],
              updatedAt: now,
            }
          : null;
      const customDecks = starterDeck ? [starterDeck] : [];
      return [
        classId,
        {
          default: { id: `${classId}-default`, name: 'Standard Issue', classId, cardIds },
          custom: starterDeck,
          customDecks,
          equippedDeckId: starterDeck?.id ?? `${classId}-default`,
        },
      ];
    }),
  ),
  quests: [
    {
      id: 'field-calibration',
      classId: 'starforged',
      name: 'Field Calibration',
      description: 'Complete one match with this class.',
      difficulty: 'easy',
      metric: 'matches',
      goal: 1,
      progress: 1,
      claimed: false,
      complete: true,
      rewards: [{ cardId: 'solar-warden', quantity: 1, rarity: 'rare' }],
      rewardRankPoints: 30,
    },
  ],
  settings: { helpMode: false, autoEndTurn: false, opponentPlaySpeed: 1 },
};

function profileResponse() {
  return JSON.stringify({ profile });
}

function leaderboardResponse(metric = 'xp', classId = 'global') {
  return JSON.stringify({
    metric,
    classId,
    rows: [
      {
        rank: 1,
        displayName: profile.user.displayName,
        scope: classId === 'global' ? 'global' : 'class',
        classId,
        rankPoints: profile.rank.points,
        matchesPlayed: profile.stats.matchesPlayed,
        wins: profile.stats.wins,
        losses: profile.stats.losses,
        pve: profile.skill.pve,
        pvp: profile.skill.pvp,
        updatedAt: now,
      },
    ],
  });
}

async function installMockApi(page) {
  await page.route('**/api/index.php*', async (route) => {
    const request = route.request();
    const apiRoute = new URL(request.url()).searchParams.get('route');
    if (apiRoute === '/auth/session') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: profileResponse() });
      return;
    }
    if (apiRoute === '/auth/google/status') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false }) });
      return;
    }
    if (apiRoute === '/leaderboards') {
      const url = new URL(request.url());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: leaderboardResponse(url.searchParams.get('metric') ?? 'xp', url.searchParams.get('classId') ?? 'global'),
      });
      return;
    }
    if (apiRoute?.startsWith('/decks/') && apiRoute.endsWith('/equip')) {
      const classId = apiRoute.split('/')[2];
      profile.decks[classId].equippedDeckId = `${classId}-default`;
      await route.fulfill({ status: 200, contentType: 'application/json', body: profileResponse() });
      return;
    }
    if (apiRoute?.startsWith('/decks/') && request.method() === 'PUT') {
      const classId = apiRoute.split('/')[2];
      const payload = JSON.parse(request.postData() ?? '{}');
      const existing = profile.decks[classId].customDecks.find(
        (deck) =>
          deck.id === payload.deckId ||
          deck.name.toLocaleLowerCase() === String(payload.name).trim().toLocaleLowerCase(),
      );
      const custom = {
        id: existing?.id ?? `${classId}-custom-${profile.decks[classId].customDecks.length + 1}`,
        name: payload.name,
        classId,
        cardIds: payload.cardIds,
        updatedAt: now,
      };
      profile.decks[classId].customDecks = existing
        ? profile.decks[classId].customDecks.map((deck) => (deck.id === existing.id ? custom : deck))
        : [custom, ...profile.decks[classId].customDecks];
      profile.decks[classId].custom = custom;
      profile.decks[classId].equippedDeckId = custom.id;
      await route.fulfill({ status: 200, contentType: 'application/json', body: profileResponse() });
      return;
    }
    if (apiRoute === '/profile/avatar') {
      profile.user.avatarUrl = './assets/art/ion-corsair.png';
      await route.fulfill({ status: 200, contentType: 'application/json', body: profileResponse() });
      return;
    }
    if (apiRoute === '/profile/settings') {
      const payload = JSON.parse(request.postData() ?? '{}');
      profile.settings = { ...profile.settings, ...payload };
      await route.fulfill({ status: 200, contentType: 'application/json', body: profileResponse() });
      return;
    }
    if (apiRoute === '/profile/last-class') {
      const payload = JSON.parse(request.postData() ?? '{}');
      profile.user.lastClassId = payload.classId ?? profile.user.lastClassId;
      await route.fulfill({ status: 200, contentType: 'application/json', body: profileResponse() });
      return;
    }
    if (apiRoute?.startsWith('/quests/') && apiRoute.endsWith('/claim')) {
      profile.quests = profile.quests.map((quest) => (quest.id === 'field-calibration' ? { ...quest, claimed: true } : quest));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          reward: { cards: [{ cardId: 'solar-warden', quantity: 1, rarity: 'rare' }], rankPoints: 30 },
          profile,
        }),
      });
      return;
    }
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: `Unhandled ${apiRoute}` }) });
  });
}

function monitor(page, errors) {
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
}

const browser = await chromium.launch({ headless: true });
const errors = [];

const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
monitor(desktop, errors);
await installMockApi(desktop);
await desktop.goto(launchUrl, { waitUntil: 'domcontentloaded' });
await desktop.getByRole('button', { name: /Open profile for Profile Test Pilot/i }).click();
await desktop.getByRole('button', { name: 'Back to game' }).waitFor();
await desktop.screenshot({ path: path.join(outDir, 'desktop-overview.png') });

await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'inventory' }).click();
await desktop.getByRole('heading', { name: 'Inventory' }).waitFor();
const profileContent = desktop.locator('.profile-content');
await profileContent.getByRole('button', { name: 'All Vectors' }).click();
await profileContent.getByText('6 bonus cards').waitFor();
await profileContent.getByRole('button', { name: 'Nebula Broodmind', exact: true }).click();
await profileContent.getByText('1 bonus cards').waitFor();
await profileContent.getByRole('button', { name: 'All Vectors' }).click();
await desktop.screenshot({ path: path.join(outDir, 'desktop-inventory.png') });

const lastInventoryCard = desktop.locator('.inventory-card').last();
await lastInventoryCard.hover({ position: { x: 40, y: 60 } });
await desktop.locator('.global-card-hover-preview').last().waitFor({ state: 'visible' });
const hoverPreviewBounds = await desktop.locator('.global-card-hover-preview').last().evaluate((element) => {
  const bounds = element.getBoundingClientRect();
  return {
    top: bounds.top,
    right: bounds.right,
    bottom: bounds.bottom,
    left: bounds.left,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  };
});
if (
  hoverPreviewBounds.top < 0 ||
  hoverPreviewBounds.left < 0 ||
  hoverPreviewBounds.right > hoverPreviewBounds.viewportWidth ||
  hoverPreviewBounds.bottom > hoverPreviewBounds.viewportHeight
) {
  throw new Error(`Inventory hover preview escaped the viewport: ${JSON.stringify(hoverPreviewBounds)}`);
}
await desktop.screenshot({ path: path.join(outDir, 'desktop-inventory-hover.png') });

await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'lore' }).click();
await desktop.getByRole('heading', { name: 'Vast Codex' }).waitFor();
const loreGeometry = await desktop.evaluate(() => {
  const content = document.querySelector('.profile-content')?.getBoundingClientRect();
  const frame = document.querySelector('.embedded-lorebook')?.getBoundingClientRect();
  return content && frame
    ? { frameHeight: frame.height, bottomGap: content.bottom - frame.bottom }
    : null;
});
if (!loreGeometry || loreGeometry.frameHeight <= 760 || loreGeometry.bottomGap > 32) {
  throw new Error(`Embedded lore reader did not fill the available profile height: ${JSON.stringify(loreGeometry)}`);
}
await desktop.screenshot({ path: path.join(outDir, 'desktop-lore.png') });

await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'decks' }).click();
await desktop.getByRole('heading', { name: 'Deck forge' }).waitFor();
await desktop.getByLabel('Saved deck').selectOption({ label: 'Burst Vault' });
await desktop.getByLabel(/Inspect deck slot \d+ Singularity Crown/i).waitFor();
await desktop.getByLabel(/Inspect deck slot \d+ Helios Paragon/i).hover();
await desktop.getByLabel('Inspecting Helios Paragon').getByText(/add 6 core shield/i).waitFor();
await desktop.getByLabel('Inspect Solar Warden').click();
await desktop.getByText('Choose a card to replace').waitFor();
await desktop.getByLabel(/Replace deck slot \d+ Singularity Crown/i).click();
await desktop.getByLabel(/Inspect deck slot \d+ Solar Warden/i).waitFor();
await desktop.getByLabel('Deck name').fill('Shield Grind');
await desktop.getByRole('button', { name: 'Rename / Save' }).click();
await desktop.getByRole('button', { name: 'Use default' }).waitFor();
await desktop.getByRole('button', { name: 'New deck' }).click();
await desktop.getByLabel('Deck name').fill('Burst Vault');
await desktop.getByRole('button', { name: 'Save and equip' }).click();
const bottomAlignment = await desktop.evaluate(() => {
  const available = document.querySelector('.available-deck-panel')?.getBoundingClientRect();
  const signOut = document.querySelector('.profile-logout')?.getBoundingClientRect();
  return available && signOut ? Math.abs(available.bottom - signOut.bottom) : Number.POSITIVE_INFINITY;
});
if (bottomAlignment > 8) {
  throw new Error(`Available cards panel bottom is not aligned with sign out button: ${bottomAlignment}px`);
}
await desktop.waitForFunction(() =>
  [...document.querySelectorAll('img[src*="/assets/art/rewards/"], img[src*="assets/art/rewards/"]')].every(
    (image) => image.complete && image.naturalWidth > 0,
  ),
);
const brokenRewardImages = await desktop.locator('img[src*="/assets/art/rewards/"], img[src*="assets/art/rewards/"]').evaluateAll((images) =>
  images.filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.getAttribute('src')),
);
if (brokenRewardImages.length > 0) throw new Error(`Reward art failed to load: ${brokenRewardImages.join(', ')}`);
await desktop.screenshot({ path: path.join(outDir, 'desktop-decks.png'), fullPage: true });

await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'quests' }).click();
await desktop.getByRole('heading', { name: 'Quests' }).waitFor();
const fieldCalibration = desktop.locator('.quest-row').filter({ hasText: 'Field Calibration' });
await fieldCalibration.getByRole('button', { name: 'Claim', exact: true }).click();
await fieldCalibration.getByRole('button', { name: 'Claimed' }).waitFor();
await desktop.screenshot({ path: path.join(outDir, 'desktop-quests.png') });
await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'leaderboards' }).click();
await desktop.getByRole('heading', { name: 'Leaderboards' }).waitFor();
await desktop.getByRole('button', { name: 'PvE Skill' }).click();
await desktop.getByRole('cell', { name: '1039' }).waitFor();
await desktop.screenshot({ path: path.join(outDir, 'desktop-leaderboards.png') });
await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'settings' }).click();
await desktop.getByRole('heading', { name: 'Settings' }).waitFor();
await desktop.getByLabel('Help Mode').check();
await desktop.getByText('Show the field guide by default during combat.').waitFor();
await desktop.getByLabel('Opponent Play Speed').fill('1.5');
await desktop.getByText('1.50x pacing for PvE card reveals and attacks.').waitFor();
await desktop.locator('.profile-sidebar nav button').filter({ hasText: 'inventory' }).click();
await profileContent.getByRole('button', { name: /Start AI match as Nebula Broodmind/i }).click();
await desktop.waitForFunction(() => JSON.parse(window.render_game_to_text?.() ?? '{}').phase === 'playing');
await desktop.getByRole('heading', { name: 'Core engagement' }).waitFor();
await desktop.close();

const constrained = await browser.newPage({ viewport: { width: 1024, height: 768 } });
monitor(constrained, errors);
await installMockApi(constrained);
await constrained.goto(launchUrl, { waitUntil: 'domcontentloaded' });
await constrained.getByRole('button', { name: /Open profile for Profile Test Pilot/i }).click();
await constrained.getByRole('heading', { name: /Cadet \/ Level 3/i }).waitFor();
await constrained.screenshot({ path: path.join(outDir, 'constrained-overview.png') });
await constrained.close();

const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
monitor(mobile, errors);
await installMockApi(mobile);
await mobile.goto(launchUrl, { waitUntil: 'domcontentloaded' });
await mobile.getByRole('button', { name: /Open profile for Profile Test Pilot/i }).click();
await mobile.locator('.profile-sidebar nav button').filter({ hasText: 'decks' }).click();
await mobile.getByRole('heading', { name: 'Deck forge' }).waitFor();
const firstMobileDeckCard = mobile.locator('.deck-thumb-grid .deck-thumb').first();
await firstMobileDeckCard.focus();
const firstMobileDeckCardName = await firstMobileDeckCard.locator('strong').innerText();
await mobile.getByLabel(`Inspecting ${firstMobileDeckCardName}`).waitFor();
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
      desktopDeckEquipped: true,
      savedDeckNames: profile.decks.starforged.customDecks.map((deck) => deck.name),
      bottomAlignment,
      inspectedRewardCards: ['Helios Paragon', 'Singularity Crown'],
      inventoryFilterVerified: true,
      hoverPreviewBounds,
      loreGeometry,
      brokenRewardImages,
      mobileDialog,
    },
    null,
    2,
  ),
);
