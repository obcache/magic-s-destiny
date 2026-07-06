import cors from 'cors';
import express from 'express';
import { OAuth2Client } from 'google-auth-library';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  authenticateUser,
  authenticateGoogleIdentity,
  appError,
  buildProfile,
  claimQuest,
  consumeGoogleNonce,
  createGoogleNonce,
  createSession,
  createUser,
  databasePath,
  deleteSession,
  equipDeck,
  getAvatar,
  recordMatch,
  saveDeck,
  setAvatar,
  updateProfile,
  userIdForSession,
} from './database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');
const queuePath = path.join(dataDir, 'matchmaking-queue.json');
const port = Number(process.env.PORT ?? 8787);
const staleAfterMs = 10 * 60 * 1000;
const sessionCookie = 'astral_session';
const authAttempts = new Map();
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? '';
const googleVerifier = googleClientId ? new OAuth2Client(googleClientId) : null;
const allowedCorsOrigins = (process.env.CORS_ORIGIN ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const app = express();
if (allowedCorsOrigins.length > 0) {
  app.use(
    cors({
      credentials: true,
      origin(origin, callback) {
        callback(null, !origin || allowedCorsOrigins.includes(origin));
      },
    }),
  );
}
app.use(express.json({ limit: '64kb' }));

function cookieValue(req, name) {
  const raw = req.headers.cookie ?? '';
  for (const pair of raw.split(';')) {
    const [key, ...valueParts] = pair.trim().split('=');
    if (key === name) return decodeURIComponent(valueParts.join('='));
  }
  return null;
}

function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${sessionCookie}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${7 * 24 * 60 * 60}${secure}`,
  );
}

function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${sessionCookie}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${secure}`);
}

function requireAuth(req, res, next) {
  const userId = userIdForSession(cookieValue(req, sessionCookie));
  if (!userId) {
    res.status(401).json({ error: 'Sign in to access this resource.' });
    return;
  }
  req.userId = userId;
  next();
}

function authRateLimit(req, res, next) {
  const key = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  const now = Date.now();
  const current = authAttempts.get(key);
  const windowMs = 15 * 60 * 1000;
  if (!current || now - current.startedAt > windowMs) {
    authAttempts.set(key, { count: 1, startedAt: now });
    next();
    return;
  }
  if (current.count >= 20) {
    res.status(429).json({ error: 'Too many authentication attempts. Try again later.' });
    return;
  }
  current.count += 1;
  next();
}

function validAvatarSignature(mime, body) {
  if (!Buffer.isBuffer(body)) return false;
  if (mime === 'image/png') {
    return body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mime === 'image/jpeg') return body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
  if (mime === 'image/webp') {
    return body.length >= 12 && body.toString('ascii', 0, 4) === 'RIFF' && body.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
}

async function ensureQueueFile() {
  await fs.mkdir(dataDir, { recursive: true });
  try {
    await fs.access(queuePath);
  } catch {
    await fs.writeFile(queuePath, JSON.stringify({ players: [], matches: [] }, null, 2));
  }
}

async function readQueue() {
  await ensureQueueFile();
  const raw = await fs.readFile(queuePath, 'utf8');
  const parsed = JSON.parse(raw || '{}');
  return {
    players: Array.isArray(parsed.players) ? parsed.players : [],
    matches: Array.isArray(parsed.matches) ? parsed.matches : [],
  };
}

async function writeQueue(queue) {
  await ensureQueueFile();
  await fs.writeFile(queuePath, JSON.stringify(queue, null, 2));
}

function cleanText(value, fallback, maxLength = 32) {
  if (typeof value !== 'string') return fallback;
  const stripped = value.replace(/[^\w .'-]/g, '').trim().slice(0, maxLength);
  return stripped || fallback;
}

function cleanClassId(value) {
  return ['starforged', 'broodmind', 'corsair'].includes(value) ? value : 'starforged';
}

function removeStalePlayers(players, now) {
  return players.filter((player) => {
    const joined = Date.parse(player.joinedAt);
    return Number.isFinite(joined) && now - joined < staleAfterMs;
  });
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    queueFile: path.relative(rootDir, queuePath),
    databaseFile: path.relative(rootDir, databasePath),
  });
});

app.get('/api/auth/session', (req, res) => {
  const userId = userIdForSession(cookieValue(req, sessionCookie));
  res.json({ profile: userId ? buildProfile(userId) : null });
});

app.get('/api/auth/google/status', (_req, res) => {
  res.json({ enabled: Boolean(googleVerifier) });
});

app.get('/api/auth/google/config', (_req, res) => {
  if (!googleVerifier) {
    res.status(503).json({ error: 'Google sign-in is not configured.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ clientId: googleClientId, nonce: createGoogleNonce() });
});

app.post('/api/auth/google', authRateLimit, async (req, res, next) => {
  try {
    if (!googleVerifier) throw appError(503, 'Google sign-in is not configured.');
    const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
    if (!credential || credential.length > 10000) throw appError(400, 'Google credential is missing.');

    let payload;
    try {
      const ticket = await googleVerifier.verifyIdToken({ idToken: credential, audience: googleClientId });
      payload = ticket.getPayload();
    } catch {
      throw appError(401, 'Google sign-in could not be verified.');
    }
    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      throw appError(401, 'Google did not provide a verified email identity.');
    }
    if (!consumeGoogleNonce(payload.nonce)) throw appError(401, 'Google sign-in request expired or was already used.');

    const previousToken = cookieValue(req, sessionCookie);
    const currentUserId = userIdForSession(previousToken);
    const userId = authenticateGoogleIdentity({
      subject: payload.sub,
      email: payload.email,
      displayName: payload.name,
      currentUserId,
    });
    deleteSession(previousToken);
    const session = createSession(userId);
    setSessionCookie(res, session.token);
    res.json({ profile: buildProfile(userId) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/register', authRateLimit, (req, res, next) => {
  try {
    const userId = createUser(req.body ?? {});
    const session = createSession(userId);
    setSessionCookie(res, session.token);
    res.status(201).json({ profile: buildProfile(userId) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/login', authRateLimit, (req, res, next) => {
  try {
    const userId = authenticateUser(req.body?.identifier, req.body?.password);
    const session = createSession(userId);
    setSessionCookie(res, session.token);
    res.json({ profile: buildProfile(userId) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/auth/logout', (req, res) => {
  deleteSession(cookieValue(req, sessionCookie));
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/profile', requireAuth, (req, res, next) => {
  try {
    res.json({ profile: buildProfile(req.userId) });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/profile', requireAuth, (req, res, next) => {
  try {
    res.json({ profile: updateProfile(req.userId, req.body?.displayName) });
  } catch (error) {
    next(error);
  }
});

app.put(
  '/api/profile/avatar',
  requireAuth,
  express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '2mb' }),
  (req, res, next) => {
    try {
      const mime = req.headers['content-type']?.split(';')[0]?.toLowerCase();
      if (!validAvatarSignature(mime, req.body)) {
        res.status(400).json({ error: 'Avatar must be a valid PNG, JPEG, or WebP image under 2 MB.' });
        return;
      }
      res.json({ profile: setAvatar(req.userId, mime, req.body) });
    } catch (error) {
      next(error);
    }
  },
);

app.get('/api/users/:userId/avatar', (req, res, next) => {
  try {
    const avatar = getAvatar(req.params.userId);
    if (!avatar?.data || !avatar.mime) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', avatar.mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(avatar.data);
  } catch (error) {
    next(error);
  }
});

app.put('/api/decks/:classId', requireAuth, (req, res, next) => {
  try {
    const profile = saveDeck(req.userId, req.params.classId, req.body?.name, req.body?.cardIds);
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});

app.post('/api/decks/:classId/equip', requireAuth, (req, res, next) => {
  try {
    const profile = equipDeck(req.userId, req.params.classId, req.body?.target);
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});

app.post('/api/progression/matches', requireAuth, (req, res, next) => {
  try {
    res.status(201).json(recordMatch(req.userId, req.body ?? {}));
  } catch (error) {
    next(error);
  }
});

app.post('/api/quests/:questId/claim', requireAuth, (req, res, next) => {
  try {
    res.json(claimQuest(req.userId, req.params.questId, req.body?.classId));
  } catch (error) {
    next(error);
  }
});

app.get('/api/matchmaking/queue', async (_req, res, next) => {
  try {
    const now = Date.now();
    const queue = await readQueue();
    queue.players = removeStalePlayers(queue.players, now);
    await writeQueue(queue);
    res.json({
      waitingPlayers: queue.players.length,
      players: queue.players.map(({ playerId, playerName, classId, joinedAt }) => ({
        playerId,
        playerName,
        classId,
        joinedAt,
      })),
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/matchmaking/join', async (req, res, next) => {
  try {
    const now = Date.now();
    const playerId = cleanText(req.body?.playerId, `pilot-${crypto.randomUUID()}`, 64);
    const playerName = cleanText(req.body?.playerName, 'Unnamed Pilot');
    const classId = cleanClassId(req.body?.classId);
    const incoming = {
      playerId,
      playerName,
      classId,
      joinedAt: new Date(now).toISOString(),
    };

    const queue = await readQueue();
    queue.players = removeStalePlayers(queue.players, now).filter((player) => player.playerId !== playerId);

    const opponentIndex = queue.players.findIndex((player) => player.playerId !== playerId);
    if (opponentIndex >= 0) {
      const opponent = queue.players.splice(opponentIndex, 1)[0];
      const match = {
        matchId: crypto.randomUUID(),
        createdAt: new Date(now).toISOString(),
        players: [opponent, incoming],
      };
      queue.matches = [match, ...queue.matches].slice(0, 25);
      await writeQueue(queue);
      res.json({ status: 'matched', match });
      return;
    }

    queue.players.push(incoming);
    await writeQueue(queue);
    res.json({ status: 'queued', player: incoming, waitingPlayers: queue.players.length });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/matchmaking/:playerId', async (req, res, next) => {
  try {
    const queue = await readQueue();
    const before = queue.players.length;
    queue.players = queue.players.filter((player) => player.playerId !== req.params.playerId);
    await writeQueue(queue);
    res.json({ removed: before - queue.players.length, waitingPlayers: queue.players.length });
  } catch (error) {
    next(error);
  }
});

const distDir = path.join(rootDir, 'dist');
app.use(express.static(distDir));
app.get(/.*/, async (_req, res, next) => {
  try {
    await fs.access(path.join(distDir, 'index.html'));
    res.sendFile(path.join(distDir, 'index.html'));
  } catch {
    next();
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  const statusCode = Number(error?.statusCode) || (error?.type === 'entity.too.large' ? 413 : 500);
  res.status(statusCode).json({
    error: statusCode >= 500 ? 'Server error' : error instanceof Error ? error.message : String(error),
    ...(statusCode >= 500 ? { detail: error instanceof Error ? error.message : String(error) } : {}),
  });
});

app.listen(port, () => {
  console.log(`Astral Rift API listening on http://127.0.0.1:${port}`);
});
