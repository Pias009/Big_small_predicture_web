import 'dotenv/config';
import { config as configDotenv } from 'dotenv';
configDotenv({ path: 'atlas-credentials.env' });
import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import type { BetPick, Choice, IntervalSeconds } from './src/types/game.ts';
import { GameEngine } from './src/engine/gameEngine.ts';
import { drawDigit, drawResults, drawSecret, parseDrawQuery } from './api/draw.ts';
import { handleReferral } from './api/referral.ts';
import { handleLive, onLiveEvent } from './api/live.ts';
import { handleDeposit, onDepositEvent } from './api/deposit.ts';
import { handleUsers } from './api/users.ts';
import { handleAgent } from './api/agent.ts';
import { handleAdmin } from './api/admin.ts';
import { handleOffers } from './api/offers.ts';
import { handleSupport } from './api/support.ts';
import { handleAlerts } from './api/alerts.ts';
import { onAlert } from './api/_alerts.ts';
import { metaFrom, type ClientMeta } from './api/_store.ts';
import { registerGatewaySocketServer } from './src/gateway/socket.ts';
import { gatewayRouter } from './src/gateway/routes.ts';
import { registerEngineSync } from './src/gateway/bridge.ts';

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

// Register MFS SMS Gateway WebSocket handler
registerGatewaySocketServer(io);

// Broadcast instant deposit and withdrawal updates to all connected admin and player sockets
onDepositEvent((event) => {
  io.emit('REQUESTS_UPDATED', event);
});

// Broadcast instant live table, override, bet, and settings updates to all connected clients
onLiveEvent((event) => {
  io.emit('LIVE_UPDATED', event);
});

// Tell open admin panels to refetch their alerts. Only a ping: players share these sockets,
// so the alert itself is fetched over the authenticated /api/alerts.
onAlert((alert) => {
  io.emit('ALERTS_UPDATED', { at: alert.at });
});

app.use(express.json());
app.all('/api/gateway', (req, res, next) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const endpoint = url.searchParams.get('endpoint') || url.searchParams.get('path');
  if (endpoint) {
    req.url = endpoint;
  }
  return gatewayRouter(req, res, next);
});
app.use(gatewayRouter);

// One shared game for every connected client; engine broadcasts fan out over socket.io.
// Results use the same secret HMAC draw as /api/draw, so nothing on the server can steer them.
const engine = new GameEngine(undefined, (interval, startMs) => drawDigit(drawSecret(), interval, startMs));
engine.subscribe((event, payload) => io.emit(event, payload));
engine.start();

// Hook gateway real-time balance sync with GameEngine
registerEngineSync((userId, balance) => {
  engine.setBalance(userId, balance);
  io.emit('STATE_SYNC', engine.getFullState(userId));
});

// REST Endpoints
app.get('/api/state', (req, res) => {
  const userId = (req.query.userId as string) || 'user-1';
  res.json(engine.getFullState(userId));
});

// Same shared-result endpoint the Vercel Function provides
app.get('/api/draw', async (req, res) => {
  const q = parseDrawQuery(req.query.interval, req.query.count);
  if (!q) return res.status(400).json({ error: 'interval must be 30, 60, 180 or 300' });
  const data = await drawResults(drawSecret(), q.interval, q.count);
  res.set('Cache-Control', 'no-store').json(data);
});

// The API routes, with the same handlers the Vercel Functions use
type Handler = (
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  meta?: ClientMeta
) => Promise<{ status: number; body: unknown }>;

const route = (handler: Handler): express.RequestHandler => async (req, res) => {
  const input = (req.method === 'GET' ? req.query : req.body) as Record<string, unknown>;
  const meta = metaFrom((n) => req.header(n), req.socket.remoteAddress ?? '');
  const r = await handler(req.method, String(req.query.action || ''), input || {}, req.header('x-admin-key'), meta);
  res.status(r.status).set('Cache-Control', 'no-store').json(r.body);
};

app.all('/api/referral', route(handleReferral)); // invite codes and referral bonuses
app.all('/api/live', route(handleLive)); // shared live table: bets, pools, players online
app.all('/api/deposit', route(handleDeposit)); // payment numbers, deposits and withdrawals
app.all('/api/users', route(handleUsers)); // wallets, footprints and the admin's player controls
app.all('/api/agent', route(handleAgent)); // agent logins, domains and their players' commission
app.all('/api/admin', route(handleAdmin)); // unified login, RBAC roles and admin staff accounts
app.all('/api/offers', route(handleOffers)); // bonus offers and who claimed them
app.all('/api/support', route(handleSupport)); // support assistant chat and tickets
app.all('/api/alerts', route(handleAlerts)); // admin alerts: money, big wins, house risk, ML scores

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

  socket.on(
    'ADMIN_UPDATE_SETTINGS',
    (payload: { houseCutPercent?: number; marketBotsEnabled?: boolean; houseRisk?: any }) => {
      engine.updateSettings(payload);
    }
  );

  socket.on('ADMIN_TOGGLE_PAUSE', (payload: { intervalSeconds: IntervalSeconds }) => {
    engine.togglePause(payload);
  });

  socket.on(
    'ADMIN_FORCE_OUTCOME',
    (payload: { intervalSeconds: IntervalSeconds; choice?: Choice | 'GREEN' | 'RED' | 'VIOLET' | null; digit?: number | null; color?: 'GREEN' | 'RED' | 'VIOLET' | null; clear?: boolean }) => {
      engine.forceOutcome(payload);
    }
  );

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

  socket.on('SET_BALANCE', (payload: { userId: string; balance: number }) => {
    if (payload?.userId && Number.isFinite(payload.balance)) {
      engine.setBalance(payload.userId, payload.balance);
      socket.emit('STATE_SYNC', engine.getFullState(payload.userId));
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
