import { prisma, ensureSchema } from '../src/lib/prisma.js';
import { getStore } from './_store.js';
import { authorizeAdmin } from './_adminAuth.js';
import {
  InitPairDeviceSchema,
  PairConfirmSchema,
  HeartbeatSchema,
  SyncSmsSchema,
  ManualMatchSchema,
  SubmitClaimSchema,
  ToggleChannelSchema,
  RejectDepositSchema,
} from '../src/gateway/schemas.js';
import { authenticateDeviceHmac } from '../src/gateway/hmac.js';
import {
  initPairDevice,
  confirmPairDevice,
  processHeartbeat,
  getActiveChannelForUser,
  listAdminDevices,
  toggleChannelStatus,
  revokeDevice,
  regenerateDeviceSecret,
  getSimPoolAnalytics,
  getAuditLogs,
} from '../src/gateway/service.js';
import {
  reconcileIncomingSms,
  reconcileUserClaim,
  manualMatchTransaction,
  rejectUserDeposit,
} from '../src/gateway/reconciliation.js';

async function checkAdminAuth(headers: Headers, url: URL): Promise<boolean> {
  const adminKey = headers.get('x-admin-key') || url.searchParams.get('adminKey') || '';
  const authHeader = headers.get('authorization') || '';
  const token = adminKey || (authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '');
  const expectedKey = process.env.ADMIN_KEY || 'apex-secret-key';
  if (token && token === expectedKey) return true;
  if (token && token.startsWith('adm_')) {
    const auth = await authorizeAdmin(getStore().kv, token, ['gateway'], true);
    return auth.ok;
  }
  if (process.env.NODE_ENV !== 'production' && !token) return true;
  return false;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Device-Key, X-Timestamp, X-Nonce, X-Signature, X-User-Id',
  'Cache-Control': 'no-store',
};

function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request) {
  return handleRequest(request, 'GET');
}

export async function POST(request: Request) {
  return handleRequest(request, 'POST');
}

export default async function handler(req: any, res?: any) {
  // Web Standard Fetch (Request object)
  if (req instanceof Request || (req?.headers && typeof req.headers?.get === 'function' && !res)) {
    const method = req.method as 'GET' | 'POST' | 'OPTIONS';
    if (method === 'OPTIONS') return OPTIONS();
    return handleRequest(req, method === 'GET' ? 'GET' : 'POST');
  }

  // Node.js Serverless runtime (req: IncomingMessage, res: ServerResponse)
  return handleNodeRequest(req, res);
}

async function handleNodeRequest(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const url = new URL(req.url || '/', `${proto}://${host}`);

  let body = req.body;
  if (!body && (req.method === 'POST' || req.method === 'PUT')) {
    body = await new Promise((resolve) => {
      let data = '';
      req.on('data', (chunk: any) => (data += chunk));
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {});
        } catch {
          resolve({});
        }
      });
    });
  }

  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers || {})) {
    if (Array.isArray(v)) {
      v.forEach((val) => headers.append(k, val));
    } else if (v) {
      headers.set(k, String(v));
    }
  }

  const webReq = new Request(url.toString(), {
    method: req.method,
    headers,
    body: req.method !== 'GET' && req.method !== 'HEAD' ? JSON.stringify(body || {}) : undefined,
  });

  const webRes = await handleRequest(webReq, req.method === 'GET' ? 'GET' : 'POST');
  res.statusCode = webRes.status;
  webRes.headers.forEach((val, key) => {
    res.setHeader(key, val);
  });
  const text = await webRes.text();
  res.end(text);
}

async function handleRequest(request: Request, method: 'GET' | 'POST') {
  const url = new URL(request.url);
  const rawTarget =
    url.searchParams.get('endpoint') ||
    url.searchParams.get('path') ||
    url.searchParams.get('action') ||
    url.pathname;

  const target = rawTarget.toLowerCase();
  const hostUrl = `${url.protocol}//${url.host}`;

  try {
    await ensureSchema().catch((e) => console.warn('[gateway] ensureSchema error:', e));

    // ---------------- ADMIN ROUTES ----------------
    if (target.includes('init-pair')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const body = await request.json().catch(() => ({}));
      const parsed = InitPairDeviceSchema.safeParse(body);
      if (!parsed.success) return json({ error: 'Validation error', details: parsed.error.format() }, 400);
      const result = await initPairDevice(parsed.data, hostUrl);
      return json(result);
    }

    if (target.includes('toggle-channel')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const body = await request.json().catch(() => ({}));
      const parsed = ToggleChannelSchema.safeParse(body);
      if (!parsed.success) return json({ error: 'Validation error', details: parsed.error.format() }, 400);
      const result = await toggleChannelStatus(parsed.data.channelId, parsed.data.isActive);
      return json(result);
    }

    if (target.includes('revoke')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const body = await request.json().catch(() => ({}));
      if (!body.deviceId) return json({ error: 'deviceId is required' }, 400);
      const result = await revokeDevice(body.deviceId);
      return json(result);
    }

    if (target.includes('regenerate-secret')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const body = await request.json().catch(() => ({}));
      if (!body.deviceId) return json({ error: 'deviceId is required' }, 400);
      const result = await regenerateDeviceSecret(body.deviceId);
      return json(result);
    }

    if (target.includes('devices')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const devices = await listAdminDevices();
      return json(devices);
    }

    if (target.includes('pending') || target.includes('deposits/pending')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const pendingDeposits = await prisma.userDeposit.findMany({
        where: { status: 'WAITING_FOR_SMS' },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return json(pendingDeposits);
    }

    if (target.includes('manual-match')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const body = await request.json().catch(() => ({}));
      const parsed = ManualMatchSchema.safeParse(body);
      if (!parsed.success) return json({ error: 'Validation error', details: parsed.error.format() }, 400);
      const adminUser = request.headers.get('x-admin-user') || 'Admin';
      const result = await manualMatchTransaction(parsed.data, adminUser);
      return json(result);
    }

    if (target.includes('deposits/reject') || (target.includes('reject') && !target.includes('withdraw'))) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const body = await request.json().catch(() => ({}));
      const parsed = RejectDepositSchema.safeParse(body);
      if (!parsed.success) return json({ error: 'Validation error', details: parsed.error.format() }, 400);
      const adminUser = request.headers.get('x-admin-user') || 'Admin';
      const result = await rejectUserDeposit(parsed.data.depositId, parsed.data.reason, adminUser);
      return json(result);
    }

    if (target.includes('transactions')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const page = parseInt(url.searchParams.get('page') || '1', 10);
      const limit = parseInt(url.searchParams.get('limit') || '50', 10);
      const status = url.searchParams.get('status') || '';
      const provider = url.searchParams.get('provider') || '';
      const search = url.searchParams.get('search') || '';

      const skip = (page - 1) * limit;
      const where: any = {};
      if (status && status !== 'ALL') where.status = status;
      if (provider && provider !== 'ALL') where.provider = provider.toUpperCase();
      if (search && search.trim()) {
        const q = search.trim();
        where.OR = [
          { trxId: { contains: q } },
          { senderNumber: { contains: q } },
          { rawMessage: { contains: q } },
        ];
      }

      const [items, total] = await Promise.all([
        prisma.smsTransaction.findMany({
          where,
          skip,
          take: limit,
          orderBy: { receivedAt: 'desc' },
          include: {
            device: { select: { name: true, deviceKey: true } },
            matchedDeposit: true,
          },
        }),
        prisma.smsTransaction.count({ where }),
      ]);

      const pages = Math.ceil(total / limit) || 1;
      return json({ items, total, pages, page, limit });
    }

    if (target.includes('sim-pool')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const analytics = await getSimPoolAnalytics();
      return json(analytics);
    }

    if (target.includes('audit-logs')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const limit = parseInt(url.searchParams.get('limit') || '50', 10);
      const logs = await getAuditLogs(limit);
      return json(logs);
    }

    if (target.includes('simulate/sms')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const body = await request.json().catch(() => ({}));
      const { deviceId, provider, amount, trxId, senderNumber, rawMessage, simSlot } = body;
      const device = await prisma.adminDevice.findUnique({ where: { id: deviceId } });
      if (!device) return json({ error: 'Device not found' }, 404);

      const payload = {
        simSlot: simSlot || 0,
        provider: provider || 'BKASH',
        amount: Number(amount) || 1000,
        trxId: trxId || `TX${Date.now().toString(36).toUpperCase()}`,
        senderNumber: senderNumber || '01711223344',
        rawMessage: rawMessage || `You have received Tk ${amount || 1000} from 01711223344. Fee Tk 0.00. Balance Tk 15420.00. TrxID ${trxId}`,
        receivedAt: Date.now(),
      };

      const result = await reconcileIncomingSms(device, payload as any);
      return json({ success: true, result, generatedPayload: payload });
    }

    if (target.includes('simulate/heartbeat')) {
      if (!(await checkAdminAuth(request.headers, url))) return json({ error: 'Unauthorized: Admin key required' }, 401);
      const body = await request.json().catch(() => ({}));
      const { deviceKey, batteryLevel, isCharging, networkType } = body;
      const result = await processHeartbeat(deviceKey, {
        batteryLevel: batteryLevel ?? 95,
        isCharging: isCharging ?? true,
        networkType: networkType ?? 'WIFI (Fiber 5G)',
        simStates: [],
      });
      return json({ success: true, result });
    }

    // ---------------- DEVICE CLIENT ROUTES ----------------
    if (target.includes('pair-confirm') || target.includes('handshake')) {
      const body = await request.json().catch(() => ({}));

      let token = body.pairingToken || body.token || body.ephemeralToken || '';
      if (typeof token === 'string' && token.startsWith('{')) {
        try {
          const inner = JSON.parse(token);
          token = inner.pairingToken || inner.token || token;
        } catch {}
      }

      const payload = {
        pairingToken: token || (typeof body === 'string' ? body : ''),
        deviceModel: body.deviceModel || body.model || 'Android Device',
        osVersion: body.osVersion || body.os || 'Android',
      };

      const parsed = PairConfirmSchema.safeParse(payload);
      if (!parsed.success) return json({ error: 'Invalid pairing request', details: parsed.error.format() }, 400);
      const result = await confirmPairDevice(parsed.data);
      return json({
        success: true,
        status: 'PAIRED',
        deviceKey: result.deviceKey,
        deviceSecret: result.deviceSecret,
        publicKey: result.deviceKey,
        secretKey: result.deviceSecret,
        xDeviceKey: result.deviceKey,
        deviceId: result.deviceId,
        deviceName: result.deviceName,
        message: 'Handshake completed successfully',
      });
    }

    if (target.includes('heartbeat')) {
      const body = await request.json().catch(() => ({}));
      const auth = await authenticateDeviceHmac(
        {
          deviceKey: request.headers.get('x-device-key') || '',
          timestamp: request.headers.get('x-timestamp') || '',
          nonce: request.headers.get('x-nonce') || '',
          signature: request.headers.get('x-signature') || '',
        },
        body
      );
      if (!auth.ok) return json({ error: auth.error }, auth.status);

      const parsed = HeartbeatSchema.safeParse(body);
      if (!parsed.success) return json({ error: 'Invalid heartbeat payload', details: parsed.error.format() }, 400);
      const result = await processHeartbeat(auth.device.deviceKey, parsed.data);
      return json({ status: result.status, serverTime: result.serverTime });
    }

    if (target.includes('sync-sms')) {
      const body = await request.json().catch(() => ({}));
      const auth = await authenticateDeviceHmac(
        {
          deviceKey: request.headers.get('x-device-key') || '',
          timestamp: request.headers.get('x-timestamp') || '',
          nonce: request.headers.get('x-nonce') || '',
          signature: request.headers.get('x-signature') || '',
        },
        body
      );
      if (!auth.ok) return json({ error: auth.error }, auth.status);

      const parsed = SyncSmsSchema.safeParse(body);
      if (!parsed.success) return json({ error: 'Invalid SMS payload', details: parsed.error.format() }, 400);
      const result = await reconcileIncomingSms(auth.device, parsed.data);
      return json({
        success: result.success,
        reconciliationStatus: result.status,
        matchedDepositId: result.depositId || null,
        message: result.message,
      });
    }

    // ---------------- USER DEPOSIT ROUTES ----------------
    if (target.includes('active-channel')) {
      const provider = (url.searchParams.get('provider') as any) || 'BKASH';
      const channel = await getActiveChannelForUser(provider);
      return json(channel);
    }

    if (target.includes('submit-claim')) {
      const body = await request.json().catch(() => ({}));
      const parsed = SubmitClaimSchema.safeParse(body);
      if (!parsed.success) return json({ error: 'Invalid deposit claim', details: parsed.error.format() }, 400);
      const userId = parsed.data.userId || request.headers.get('x-user-id') || 'user-1';
      const result = await reconcileUserClaim(userId, parsed.data);
      return json({
        depositId: result.depositId,
        status: result.status,
        message: result.message,
      });
    }

    return json({ error: `Unknown gateway endpoint or action: ${rawTarget}` }, 404);
  } catch (err: any) {
    console.error('[gateway endpoint error]', err);
    return json({ error: err.message || 'Gateway internal error' }, 500);
  }
}
