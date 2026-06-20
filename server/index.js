import cors from 'cors';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');
const queuePath = path.join(dataDir, 'matchmaking-queue.json');
const port = Number(process.env.PORT ?? 8787);
const staleAfterMs = 10 * 60 * 1000;

const app = express();
app.use(cors());
app.use(express.json({ limit: '64kb' }));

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

function cleanText(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const stripped = value.replace(/[^\w .'-]/g, '').trim().slice(0, 32);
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
  res.json({ ok: true, queueFile: path.relative(rootDir, queuePath) });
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
    const playerId = cleanText(req.body?.playerId, `pilot-${crypto.randomUUID()}`);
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
  res.status(500).json({ error: 'Server error', detail: error instanceof Error ? error.message : String(error) });
});

app.listen(port, () => {
  console.log(`Astral Rift API listening on http://127.0.0.1:${port}`);
});
