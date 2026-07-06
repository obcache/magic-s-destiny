import Database from 'better-sqlite3';
import { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  cardClassById,
  classIds,
  defaultDecks,
  questDefinitions,
  rewardCardById,
  rewardCardsByClass,
} from './game-data.js';

const databasePath = process.env.ASTRAL_DB_PATH
  ? path.resolve(process.env.ASTRAL_DB_PATH)
  : path.resolve('data', 'astral-rift.sqlite');

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new Database(databasePath);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_enabled INTEGER NOT NULL DEFAULT 1,
    role TEXT NOT NULL DEFAULT 'player',
    status TEXT NOT NULL DEFAULT 'active',
    avatar_mime TEXT,
    avatar_data BLOB,
    avatar_updated_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS oauth_accounts (
    provider TEXT NOT NULL,
    provider_subject TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider_email TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (provider, provider_subject),
    UNIQUE (user_id, provider)
  );

  CREATE TABLE IF NOT EXISTS oauth_nonces (
    nonce_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS oauth_nonces_expires_at_idx ON oauth_nonces(expires_at);

  CREATE TABLE IF NOT EXISTS user_progress (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    rank_points INTEGER NOT NULL DEFAULT 0,
    matches_played INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS inventory (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    card_id TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    source TEXT NOT NULL,
    acquired_at TEXT NOT NULL,
    PRIMARY KEY (user_id, card_id)
  );

  CREATE TABLE IF NOT EXISTS decks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    class_id TEXT NOT NULL,
    name TEXT NOT NULL,
    card_ids_json TEXT NOT NULL,
    is_equipped INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, class_id)
  );

  CREATE TABLE IF NOT EXISTS quests (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    metric TEXT NOT NULL,
    goal INTEGER NOT NULL,
    reward_card_id TEXT NOT NULL,
    reward_quantity INTEGER NOT NULL,
    reward_rank_points INTEGER NOT NULL,
    difficulty TEXT NOT NULL DEFAULT 'easy',
    reward_config_json TEXT NOT NULL DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS user_quests (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    quest_id TEXT NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
    progress INTEGER NOT NULL DEFAULT 0,
    claimed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, quest_id)
  );

  CREATE TABLE IF NOT EXISTS user_class_quests (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    quest_id TEXT NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
    class_id TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    claimed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, quest_id, class_id)
  );

  CREATE TABLE IF NOT EXISTS match_rewards (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    match_id TEXT NOT NULL,
    class_id TEXT NOT NULL,
    won INTEGER NOT NULL,
    rounds INTEGER NOT NULL,
    reward_card_id TEXT NOT NULL,
    reward_quantity INTEGER NOT NULL,
    rank_points INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (user_id, match_id)
  );
`);

const userColumns = db.pragma('table_info(users)');
if (!userColumns.some((column) => column.name === 'password_enabled')) {
  db.exec('ALTER TABLE users ADD COLUMN password_enabled INTEGER NOT NULL DEFAULT 1');
}

const questColumns = db.pragma('table_info(quests)');
if (!questColumns.some((column) => column.name === 'difficulty')) {
  db.exec("ALTER TABLE quests ADD COLUMN difficulty TEXT NOT NULL DEFAULT 'easy'");
}
if (!questColumns.some((column) => column.name === 'reward_config_json')) {
  db.exec("ALTER TABLE quests ADD COLUMN reward_config_json TEXT NOT NULL DEFAULT '{}'");
}

const seedQuest = db.prepare(`
  INSERT INTO quests (
    id, name, description, metric, goal, reward_card_id, reward_quantity, reward_rank_points,
    difficulty, reward_config_json
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    description = excluded.description,
    metric = excluded.metric,
    goal = excluded.goal,
    reward_card_id = excluded.reward_card_id,
    reward_quantity = excluded.reward_quantity,
    reward_rank_points = excluded.reward_rank_points,
    difficulty = excluded.difficulty,
    reward_config_json = excluded.reward_config_json
`);

for (const quest of questDefinitions) {
  const legacyReward = quest.rewardsByClass.starforged[0];
  seedQuest.run(
    quest.id,
    quest.name,
    quest.description,
    quest.metric,
    quest.goal,
    legacyReward.cardId,
    legacyReward.quantity,
    quest.rewardRankPoints,
    quest.difficulty,
    JSON.stringify(quest.rewardsByClass),
  );
}
const activeQuestIds = questDefinitions.map((quest) => quest.id);
db.prepare(`DELETE FROM quests WHERE id NOT IN (${activeQuestIds.map(() => '?').join(', ')})`).run(...activeQuestIds);

function appError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function nowIso() {
  return new Date().toISOString();
}

function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function hashNonce(nonce) {
  return createHash('sha256').update(nonce).digest('hex');
}

function hashPassword(password, salt) {
  return scryptSync(password, salt, 64).toString('hex');
}

function normalizeUsername(value) {
  const username = typeof value === 'string' ? value.trim() : '';
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    throw appError(400, 'Username must be 3-24 characters using letters, numbers, or underscores.');
  }
  return username;
}

function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw appError(400, 'Enter a valid email address.');
  }
  return email;
}

function normalizeDisplayName(value, fallback) {
  const displayName = typeof value === 'string' ? value.replace(/[^\w .'-]/g, '').trim().slice(0, 32) : '';
  return displayName || fallback;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    throw appError(400, 'Password must be 10-128 characters.');
  }
}

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    avatarUrl: row.avatar_mime ? `/api/users/${row.id}/avatar?v=${encodeURIComponent(row.avatar_updated_at ?? '')}` : null,
    createdAt: row.created_at,
  };
}

function rankFromPoints(points) {
  const tiers = [
    { name: 'Cadet', floor: 0, next: 100 },
    { name: 'Pathfinder', floor: 100, next: 250 },
    { name: 'Vanguard', floor: 250, next: 500 },
    { name: 'Luminary', floor: 500, next: 900 },
    { name: 'Riftbound', floor: 900, next: null },
  ];
  const tier = [...tiers].reverse().find((candidate) => points >= candidate.floor) ?? tiers[0];
  return {
    tier: tier.name,
    points,
    level: Math.floor(points / 100) + 1,
    nextTierAt: tier.next,
  };
}

function deckCounts(cardIds) {
  const counts = new Map();
  for (const cardId of cardIds) counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
  return counts;
}

function serializeDecks(userId) {
  const rows = db.prepare('SELECT * FROM decks WHERE user_id = ?').all(userId);
  return Object.fromEntries(
    classIds.map((classId) => {
      const customRow = rows.find((row) => row.class_id === classId);
      const defaultId = `default-${classId}`;
      const custom = customRow
        ? {
            id: customRow.id,
            name: customRow.name,
            classId,
            cardIds: JSON.parse(customRow.card_ids_json),
            updatedAt: customRow.updated_at,
          }
        : null;
      return [
        classId,
        {
          default: {
            id: defaultId,
            name: 'Standard Issue',
            classId,
            cardIds: defaultDecks[classId],
          },
          custom,
          equippedDeckId: customRow?.is_equipped ? customRow.id : defaultId,
        },
      ];
    }),
  );
}

export function createUser({ username: usernameValue, email: emailValue, password, displayName: displayNameValue }) {
  const username = normalizeUsername(usernameValue);
  const email = normalizeEmail(emailValue);
  const displayName = normalizeDisplayName(displayNameValue, username);
  validatePassword(password);

  const existing = db
    .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE')
    .get(username, email);
  if (existing) throw appError(409, 'That username or email is already registered.');

  const id = randomUUID();
  const salt = randomBytes(16).toString('hex');
  const passwordHash = hashPassword(password, salt);
  const createdAt = nowIso();

  db.transaction(() => {
    db.prepare(`
      INSERT INTO users (
        id, username, email, display_name, password_salt, password_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, username, email, displayName, salt, passwordHash, createdAt, createdAt);
    db.prepare('INSERT INTO user_progress (user_id) VALUES (?)').run(id);
  })();

  return id;
}

export function authenticateUser(identifierValue, password) {
  const identifier = typeof identifierValue === 'string' ? identifierValue.trim() : '';
  const row = db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE')
    .get(identifier, identifier);
  if (!row || !row.password_enabled || typeof password !== 'string') {
    throw appError(401, 'Invalid username/email or password.');
  }

  const expected = Buffer.from(row.password_hash, 'hex');
  const actual = Buffer.from(hashPassword(password, row.password_salt), 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw appError(401, 'Invalid username/email or password.');
  }
  if (row.status !== 'active') throw appError(403, 'This account is not active.');
  return row.id;
}

export function createSession(userId) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
    hashSessionToken(token),
    userId,
    expiresAt,
    nowIso(),
  );
  return { token, expiresAt };
}

export function userIdForSession(token) {
  if (!token) return null;
  const row = db
    .prepare(`
      SELECT sessions.user_id, users.status
      FROM sessions
      JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ? AND sessions.expires_at > ?
    `)
    .get(hashSessionToken(token), Date.now());
  return row?.status === 'active' ? row.user_id : null;
}

export function deleteSession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
}

export function createGoogleNonce() {
  const nonce = randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + 10 * 60 * 1000;
  db.prepare('DELETE FROM oauth_nonces WHERE expires_at <= ?').run(Date.now());
  db.prepare('INSERT INTO oauth_nonces (nonce_hash, expires_at, created_at) VALUES (?, ?, ?)').run(
    hashNonce(nonce),
    expiresAt,
    nowIso(),
  );
  return nonce;
}

export function consumeGoogleNonce(nonce) {
  if (typeof nonce !== 'string' || nonce.length < 20 || nonce.length > 256) return false;
  const result = db
    .prepare('DELETE FROM oauth_nonces WHERE nonce_hash = ? AND expires_at > ?')
    .run(hashNonce(nonce), Date.now());
  return result.changes === 1;
}

function uniqueGoogleUsername(email) {
  let base = email
    .split('@')[0]
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  if (base.length < 3) base = `pilot_${base}`.slice(0, 18);
  let candidate = base;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(candidate);
    if (!existing) return candidate;
    candidate = `${base.slice(0, 17)}_${randomInt(1000, 9999)}`.slice(0, 24);
  }
  return `pilot_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
}

export function authenticateGoogleIdentity({ subject, email: emailValue, displayName: displayNameValue, currentUserId = null }) {
  if (typeof subject !== 'string' || !/^[A-Za-z0-9_-]{6,255}$/.test(subject)) {
    throw appError(400, 'Google identity is missing a valid subject.');
  }
  const email = normalizeEmail(emailValue);
  const identity = db
    .prepare('SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_subject = ?')
    .get('google', subject);
  if (identity) {
    if (currentUserId && currentUserId !== identity.user_id) {
      throw appError(409, 'This Google account is linked to another pilot.');
    }
    return identity.user_id;
  }

  const emailUser = db.prepare('SELECT id, username, email FROM users WHERE email = ? COLLATE NOCASE').get(email);
  if (currentUserId) {
    const currentUser = db.prepare('SELECT id, email FROM users WHERE id = ?').get(currentUserId);
    if (!currentUser) throw appError(404, 'User not found.');
    if (currentUser.email.toLowerCase() !== email) {
      throw appError(409, 'Google email must match the signed-in account email before linking.');
    }
    if (emailUser && emailUser.id !== currentUserId) {
      throw appError(409, 'That Google email belongs to another pilot.');
    }
    const timestamp = nowIso();
    db.prepare(`
      INSERT INTO oauth_accounts (
        provider, provider_subject, user_id, provider_email, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run('google', subject, currentUserId, email, timestamp, timestamp);
    return currentUserId;
  }

  if (emailUser) {
    throw appError(409, 'An account already uses this email. Sign in with its password, then link Google from the profile.');
  }

  const userId = randomUUID();
  const username = uniqueGoogleUsername(email);
  const displayName = normalizeDisplayName(displayNameValue, username);
  const salt = randomBytes(16).toString('hex');
  const disabledPasswordHash = randomBytes(64).toString('hex');
  const timestamp = nowIso();
  db.transaction(() => {
    db.prepare(`
      INSERT INTO users (
        id, username, email, display_name, password_salt, password_hash, password_enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(userId, username, email, displayName, salt, disabledPasswordHash, timestamp, timestamp);
    db.prepare('INSERT INTO user_progress (user_id) VALUES (?)').run(userId);
    db.prepare(`
      INSERT INTO oauth_accounts (
        provider, provider_subject, user_id, provider_email, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run('google', subject, userId, email, timestamp, timestamp);
  })();
  return userId;
}

export function buildProfile(userId) {
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!userRow) throw appError(404, 'User not found.');
  const progress = db.prepare('SELECT * FROM user_progress WHERE user_id = ?').get(userId);
  const inventory = db
    .prepare('SELECT card_id, quantity, source, acquired_at FROM inventory WHERE user_id = ? ORDER BY acquired_at DESC')
    .all(userId)
    .map((row) => ({
      cardId: row.card_id,
      quantity: row.quantity,
      source: row.source,
      acquiredAt: row.acquired_at,
    }));
  const questRows = db.prepare('SELECT * FROM quests ORDER BY goal, name').all();
  const classQuestRows = db.prepare('SELECT * FROM user_class_quests WHERE user_id = ?').all(userId);
  const classQuestProgress = new Map(
    classQuestRows.map((row) => [`${row.quest_id}:${row.class_id}`, row]),
  );
  const quests = classIds.flatMap((classId) =>
    questRows.map((row) => {
      const state = classQuestProgress.get(`${row.id}:${classId}`);
      const progress = state?.progress ?? 0;
      const rewardConfig = JSON.parse(row.reward_config_json || '{}');
      const rewards = (rewardConfig[classId] ?? []).map((reward) => ({
        ...reward,
        rarity: rewardCardById[reward.cardId]?.rarity ?? 'rare',
      }));
      return {
        id: row.id,
        classId,
        name: row.name,
        description: row.description,
        difficulty: row.difficulty,
        metric: row.metric,
        goal: row.goal,
        progress: Math.min(progress, row.goal),
        claimed: Boolean(state?.claimed),
        complete: progress >= row.goal,
        rewards,
        rewardRankPoints: row.reward_rank_points,
      };
    }),
  );

  const providers = db.prepare('SELECT provider FROM oauth_accounts WHERE user_id = ? ORDER BY provider').all(userId);
  const authProviders = [
    ...(userRow.password_enabled ? ['password'] : []),
    ...providers.map((row) => row.provider),
  ];

  return {
    user: { ...publicUser(userRow), authProviders },
    rank: rankFromPoints(progress?.rank_points ?? 0),
    stats: {
      matchesPlayed: progress?.matches_played ?? 0,
      wins: progress?.wins ?? 0,
      losses: progress?.losses ?? 0,
    },
    inventory,
    decks: serializeDecks(userId),
    quests,
  };
}

export function updateProfile(userId, displayNameValue) {
  const current = db.prepare('SELECT username FROM users WHERE id = ?').get(userId);
  if (!current) throw appError(404, 'User not found.');
  const displayName = normalizeDisplayName(displayNameValue, current.username);
  db.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?').run(displayName, nowIso(), userId);
  return buildProfile(userId);
}

export function setAvatar(userId, mime, data) {
  const updatedAt = nowIso();
  db.prepare(`
    UPDATE users SET avatar_mime = ?, avatar_data = ?, avatar_updated_at = ?, updated_at = ? WHERE id = ?
  `).run(mime, data, updatedAt, updatedAt, userId);
  return buildProfile(userId);
}

export function getAvatar(userId) {
  return db.prepare('SELECT avatar_mime AS mime, avatar_data AS data FROM users WHERE id = ?').get(userId) ?? null;
}

function addInventory(userId, cardId, quantity, source) {
  db.prepare(`
    INSERT INTO inventory (user_id, card_id, quantity, source, acquired_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, card_id) DO UPDATE SET
      quantity = inventory.quantity + excluded.quantity,
      source = excluded.source,
      acquired_at = excluded.acquired_at
  `).run(userId, cardId, quantity, source, nowIso());
}

export function saveDeck(userId, classId, nameValue, cardIds) {
  if (!classIds.includes(classId)) throw appError(400, 'Unknown class.');
  if (!Array.isArray(cardIds) || cardIds.length !== defaultDecks[classId].length) {
    throw appError(400, `This class requires exactly ${defaultDecks[classId].length} cards.`);
  }
  if (cardIds.some((cardId) => cardClassById[cardId] !== classId)) {
    throw appError(400, 'Every card in a custom deck must belong to its class.');
  }

  const inventoryRows = db.prepare('SELECT card_id, quantity FROM inventory WHERE user_id = ?').all(userId);
  const inventoryCounts = new Map(inventoryRows.map((row) => [row.card_id, row.quantity]));
  const availableCounts = deckCounts(defaultDecks[classId]);
  for (const [cardId, quantity] of inventoryCounts) {
    if (cardClassById[cardId] === classId) availableCounts.set(cardId, (availableCounts.get(cardId) ?? 0) + quantity);
  }
  for (const [cardId, count] of deckCounts(cardIds)) {
    if (count > (availableCounts.get(cardId) ?? 0)) {
      throw appError(400, `Not enough copies of ${cardId} are available.`);
    }
  }

  const existing = db.prepare('SELECT id FROM decks WHERE user_id = ? AND class_id = ?').get(userId, classId);
  const id = existing?.id ?? randomUUID();
  const name = normalizeDisplayName(nameValue, 'Custom Loadout');
  const timestamp = nowIso();
  db.prepare(`
    INSERT INTO decks (id, user_id, class_id, name, card_ids_json, is_equipped, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(user_id, class_id) DO UPDATE SET
      name = excluded.name,
      card_ids_json = excluded.card_ids_json,
      is_equipped = 1,
      updated_at = excluded.updated_at
  `).run(id, userId, classId, name, JSON.stringify(cardIds), timestamp, timestamp);
  return buildProfile(userId);
}

export function equipDeck(userId, classId, target) {
  if (!classIds.includes(classId)) throw appError(400, 'Unknown class.');
  if (target === 'default') {
    db.prepare('UPDATE decks SET is_equipped = 0, updated_at = ? WHERE user_id = ? AND class_id = ?').run(
      nowIso(),
      userId,
      classId,
    );
  } else if (target === 'custom') {
    const result = db
      .prepare('UPDATE decks SET is_equipped = 1, updated_at = ? WHERE user_id = ? AND class_id = ?')
      .run(nowIso(), userId, classId);
    if (result.changes === 0) throw appError(404, 'Create a custom deck before equipping it.');
  } else {
    throw appError(400, 'Choose either the default or custom deck.');
  }
  return buildProfile(userId);
}

function chooseMatchDrop(classId) {
  const roll = randomInt(1000);
  const rarity = roll < 700 ? 'rare' : roll < 950 ? 'legendary' : 'exotic';
  const rarityPool = rewardCardsByClass[classId].filter((card) => card.rarity === rarity);
  const pool = rarityPool.length > 0 ? rarityPool : rewardCardsByClass[classId];
  const card = pool[randomInt(pool.length)];
  return {
    cardId: card.id,
    rarity: card.rarity,
    quantity: card.rarity === 'rare' && randomInt(100) < 15 ? 2 : 1,
  };
}

export function recordMatch(userId, { matchId, classId, won, rounds }) {
  if (typeof matchId !== 'string' || !/^[\w-]{6,80}$/.test(matchId)) throw appError(400, 'Invalid match ID.');
  if (!classIds.includes(classId)) throw appError(400, 'Unknown class.');
  const safeRounds = Math.max(1, Math.min(99, Number(rounds) || 1));
  const didWin = won === true;

  const result = db.transaction(() => {
    const existing = db
      .prepare('SELECT reward_card_id, reward_quantity, rank_points FROM match_rewards WHERE user_id = ? AND match_id = ?')
      .get(userId, matchId);
    if (existing) {
      return {
        duplicate: true,
        drop: {
          cardId: existing.reward_card_id,
          quantity: existing.reward_quantity,
          rarity: rewardCardById[existing.reward_card_id]?.rarity ?? 'rare',
        },
        rankPoints: existing.rank_points,
        completedQuestIds: [],
      };
    }

    const drop = chooseMatchDrop(classId);
    const rankPoints = didWin ? 30 : 12;
    const timestamp = nowIso();

    db.prepare(`
      INSERT INTO match_rewards (
        id, user_id, match_id, class_id, won, rounds, reward_card_id, reward_quantity, rank_points, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      userId,
      matchId,
      classId,
      didWin ? 1 : 0,
      safeRounds,
      drop.cardId,
      drop.quantity,
      rankPoints,
      timestamp,
    );
    db.prepare(`
      UPDATE user_progress SET
        rank_points = rank_points + ?,
        matches_played = matches_played + 1,
        wins = wins + ?,
        losses = losses + ?
      WHERE user_id = ?
    `).run(rankPoints, didWin ? 1 : 0, didWin ? 0 : 1, userId);
    addInventory(userId, drop.cardId, drop.quantity, `match-drop:${classId}:${drop.rarity}`);

    const quests = db.prepare('SELECT id, metric, goal FROM quests').all();
    const currentQuestRows = db
      .prepare('SELECT quest_id, progress, claimed FROM user_class_quests WHERE user_id = ? AND class_id = ?')
      .all(userId, classId);
    const currentQuests = new Map(currentQuestRows.map((row) => [row.quest_id, row]));
    const updateQuest = db.prepare(`
      INSERT INTO user_class_quests (user_id, quest_id, class_id, progress, claimed, updated_at)
      VALUES (?, ?, ?, ?, 0, ?)
      ON CONFLICT(user_id, quest_id, class_id) DO UPDATE SET
        progress = excluded.progress,
        updated_at = excluded.updated_at
    `);
    const completedQuestIds = [];
    for (const quest of quests) {
      const increment = quest.metric === 'matches' ? 1 : quest.metric === 'wins' && didWin ? 1 : 0;
      if (increment <= 0) continue;
      const current = currentQuests.get(quest.id);
      const previousProgress = current?.progress ?? 0;
      const nextProgress = Math.min(quest.goal, previousProgress + increment);
      updateQuest.run(userId, quest.id, classId, nextProgress, timestamp);
      if (!current?.claimed && previousProgress < quest.goal && nextProgress >= quest.goal) {
        completedQuestIds.push(quest.id);
      }
    }

    return {
      duplicate: false,
      drop,
      rankPoints,
      completedQuestIds,
    };
  })();

  return { ...result, profile: buildProfile(userId) };
}

export function claimQuest(userId, questId, classId) {
  if (!classIds.includes(classId)) throw appError(400, 'Choose a class for this quest.');
  const reward = db.transaction(() => {
    const quest = db
      .prepare(`
        SELECT quests.*, user_class_quests.progress, user_class_quests.claimed
        FROM quests
        JOIN user_class_quests ON user_class_quests.quest_id = quests.id
        WHERE quests.id = ? AND user_class_quests.user_id = ? AND user_class_quests.class_id = ?
      `)
      .get(questId, userId, classId);
    if (!quest) throw appError(404, 'Quest not found.');
    if (quest.progress < quest.goal) throw appError(409, 'Quest is not complete.');
    if (quest.claimed) throw appError(409, 'Quest reward was already claimed.');

    db.prepare(`
      UPDATE user_class_quests SET claimed = 1, updated_at = ?
      WHERE user_id = ? AND quest_id = ? AND class_id = ?
    `).run(nowIso(), userId, questId, classId);
    db.prepare('UPDATE user_progress SET rank_points = rank_points + ? WHERE user_id = ?').run(
      quest.reward_rank_points,
      userId,
    );
    const rewardConfig = JSON.parse(quest.reward_config_json || '{}');
    const cards = rewardConfig[classId] ?? [];
    for (const card of cards) {
      addInventory(userId, card.cardId, card.quantity, `quest:${questId}:${classId}`);
    }
    return {
      cards: cards.map((card) => ({
        ...card,
        rarity: rewardCardById[card.cardId]?.rarity ?? 'rare',
      })),
      rankPoints: quest.reward_rank_points,
    };
  })();

  return { reward, profile: buildProfile(userId) };
}

export function closeDatabase() {
  db.close();
}

export { appError, databasePath };
