import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import type { BetPick, Choice, IntervalSeconds, GameSettings } from './src/types/game.ts';
import { GameEngine } from './src/engine/gameEngine.ts';
import { drawResults, drawSecret, parseDrawQuery } from './api/draw.ts';
import { handleReferral } from './api/referral.ts';
import { handleLive } from './api/live.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

app.use(express.json());

// One shared game for every connected client; engine broadcasts fan out over socket.io
const engine = new GameEngine();
engine.subscribe((event, payload) => io.emit(event, payload));
engine.start();

// REST Endpoints
app.get('/api/state', (req, res) => {
  const userId = (req.query.userId as string) || 'user-1';
  res.json(engine.getFullState(userId));
});

// Same shared-result endpoint the Vercel Function provides
app.get('/api/draw', (req, res) => {
  const q = parseDrawQuery(req.query.interval, req.query.count);
  if (!q) return res.status(400).json({ error: 'interval must be 30, 60, 180 or 300' });
  res.set('Cache-Control', 'no-store').json(drawResults(drawSecret(), q.interval, q.count));
});

// Invite codes and referral bonuses; same handler as the Vercel Function
app.all('/api/referral', async (req, res) => {
  const input = req.method === 'GET' ? req.query : req.body;
  const r = await handleReferral(req.method, String(req.query.action || ''), input || {}, req.header('x-admin-key'));
  res.status(r.status).set('Cache-Control', 'no-store').json(r.body);
});

// Shared live table (bets, pools, players online); same handler as the Vercel Function
app.all('/api/live', async (req, res) => {
  const input = req.method === 'GET' ? req.query : req.body;
  const r = await handleLive(req.method, String(req.query.action || ''), input || {}, req.header('x-admin-key'));
  res.status(r.status).set('Cache-Control', 'no-store').json(r.body);
});

app.post('/api/deposit', (req, res) => {
  const { userId, amount } = req.body;
  const user = engine.topUp(userId || 'user-1', Math.max(1, Number(amount) || 1000));
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }
  res.json({ success: true, user });
});

// WebSocket Connection Management
io.on('connection', (socket) => {
  let boundUserId = 'user-1';
  engine.setActivePlayers(io.engine.clientsCount);
  socket.on('disconnect', () => engine.setActivePlayers(io.engine.clientsCount));

  socket.emit('STATE_SYNC', engine.getFullState(boundUserId));

  socket.on(
    'PLACE_BET',
    (payload: { userId?: string; roundId?: string; intervalSeconds?: IntervalSeconds; choice: BetPick; amount: number }) => {
      try {
        const result = engine.placeBet({ ...payload, userId: payload.userId || boundUserId });
        if (result.ok) {
          socket.emit('BET_CONFIRMED', { bet: result.bet, updatedBalance: result.updatedBalance });
        } else {
          socket.emit('BET_ERROR', { message: result.message });
        }
      } catch (err: any) {
        socket.emit('BET_ERROR', { message: err?.message || 'Error placing bet' });
      }
    }
  );

  socket.on('ADMIN_FORCE_OUTCOME', (payload: { intervalSeconds?: IntervalSeconds; forcedChoice: Choice | null }) => {
    engine.forceOutcome(payload);
  });

  socket.on(
    'ADMIN_UPDATE_SETTINGS',
    (payload: { houseCutPercent?: number; adminMode?: GameSettings['adminMode']; marketBotsEnabled?: boolean }) => {
      engine.updateSettings(payload);
    }
  );

  socket.on('ADMIN_TOGGLE_PAUSE', (payload: { intervalSeconds: IntervalSeconds }) => {
    engine.togglePause(payload);
  });

  socket.on('ADMIN_FORCE_SETTLE_NOW', (payload: { intervalSeconds?: IntervalSeconds }) => {
    engine.forceSettleNow(payload);
  });

  // Signed-in players are created on first contact, then bound to this connection
  socket.on('ENSURE_USER', (payload: { userId: string; username: string }) => {
    if (!payload?.userId || !payload.username) return;
    engine.ensureUser(payload.userId, payload.username);
    boundUserId = payload.userId;
    socket.emit('STATE_SYNC', engine.getFullState(boundUserId));
  });

  socket.on('SWITCH_USER', (payload: { userId: string }) => {
    if (engine.hasUser(payload.userId)) {
      boundUserId = payload.userId;
      socket.emit('STATE_SYNC', engine.getFullState(boundUserId));
    }
  });

  socket.on('TOP_UP_BALANCE', (payload: { userId?: string; amount: number }) => {
    if (engine.topUp(payload.userId || boundUserId, payload.amount)) {
      socket.emit('STATE_SYNC', engine.getFullState(boundUserId));
    }
  });
});

// Vite Middleware & Static Setup
async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
