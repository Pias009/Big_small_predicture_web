import express, { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { getStore } from '../../api/_store.js';
import { authorizeAdmin } from '../../api/_adminAuth.js';
import {
  InitPairDeviceSchema,
  PairConfirmSchema,
  HeartbeatSchema,
  SyncSmsSchema,
  ManualMatchSchema,
  SubmitClaimSchema,
  ToggleChannelSchema,
  RejectDepositSchema,
} from './schemas.js';
import { verifyDeviceHmac, computeHmacSignature, type AuthenticatedDeviceRequest } from './hmac.js';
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
} from './service.js';
import {
  reconcileIncomingSms,
  reconcileUserClaim,
  manualMatchTransaction,
  rejectUserDeposit,
} from './reconciliation.js';

export const gatewayRouter = express.Router();

// Admin Authentication Middleware (supports Master Key and Role-Based Admin Tokens with 'gateway' permission)
async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const adminKey = (req.headers['x-admin-key'] as string) || (req.query.adminKey as string) || '';
  const authHeader = req.headers['authorization'] || '';
  const token = adminKey || (authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '');
  const expectedKey = process.env.ADMIN_KEY || 'apex-secret-key';

  if (token && token === expectedKey) {
    return next();
  }

  if (token && token.startsWith('adm_')) {
    const auth = await authorizeAdmin(getStore().kv, token, ['gateway'], true);
    if (auth.ok) return next();
    return res.status(auth.status).json({ error: auth.error });
  }

  if (process.env.NODE_ENV !== 'production' && !token) {
    return next();
  }

  return res.status(401).json({ error: 'Unauthorized: Admin authentication required' });
}

/* ========================================================================== */
/* ADMIN ROUTES (/api/admin/gateway/...)                                      */
/* ========================================================================== */

// 1. Initialize Device Pairing (Generates Token & QR Code)
gatewayRouter.post('/api/admin/gateway/devices/init-pair', requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = InitPairDeviceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation error', details: parsed.error.format() });
    }

    const hostUrl = `${req.protocol}://${req.get('host')}`;
    const result = await initPairDevice(parsed.data, hostUrl);
    return res.json(result);
  } catch (err: any) {
    console.error('Init pair error:', err);
    return res.status(500).json({ error: err.message || 'Failed to initialize pairing' });
  }
});

// 2. List all registered devices
gatewayRouter.get('/api/admin/gateway/devices', requireAdmin, async (req: Request, res: Response) => {
  try {
    const devices = await listAdminDevices();
    return res.json(devices);
  } catch (err: any) {
    console.error('List devices error:', err);
    return res.status(500).json({ error: err.message || 'Failed to list devices' });
  }
});

// 3. Toggle channel active/paused
gatewayRouter.post('/api/admin/gateway/devices/toggle-channel', requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = ToggleChannelSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation error', details: parsed.error.format() });
    }
    const updated = await toggleChannelStatus(parsed.data.channelId, parsed.data.isActive);
    return res.json({ success: true, channel: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to toggle channel' });
  }
});

// 4. Revoke/delete device
gatewayRouter.post('/api/admin/gateway/devices/revoke', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { deviceId } = req.body;
    if (!deviceId) return res.status(400).json({ error: 'deviceId is required' });
    await revokeDevice(deviceId);
    return res.json({ success: true, message: 'Device revoked successfully' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to revoke device' });
  }
});

// 5. Regenerate device secret
gatewayRouter.post('/api/admin/gateway/devices/regenerate-secret', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { deviceId } = req.body;
    if (!deviceId) return res.status(400).json({ error: 'deviceId is required' });
    const result = await regenerateDeviceSecret(deviceId);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to regenerate secret' });
  }
});

// 6. Get SMS Transactions (with filters: page, limit, status, provider, search)
gatewayRouter.get('/api/admin/gateway/transactions', requireAdmin, async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
    const skip = (page - 1) * limit;

    const status = req.query.status as string;
    const provider = req.query.provider as string;
    const search = req.query.search as string;

    const where: any = {};
    if (status && status !== 'ALL') {
      where.status = status;
    }
    if (provider && provider !== 'ALL') {
      where.provider = provider.toUpperCase();
    }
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

    return res.json({ items, total, pages, page, limit });
  } catch (err: any) {
    console.error('Get transactions error:', err);
    return res.status(500).json({ error: err.message || 'Failed to get transactions' });
  }
});

// 7. Get Pending User Deposits for Reconciliation Hub
gatewayRouter.get('/api/admin/gateway/deposits/pending', requireAdmin, async (req: Request, res: Response) => {
  try {
    const pendingDeposits = await prisma.userDeposit.findMany({
      where: { status: 'WAITING_FOR_SMS' },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json(pendingDeposits);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to get pending deposits' });
  }
});

// 8. Manual Force Match
gatewayRouter.post('/api/admin/gateway/transactions/manual-match', requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = ManualMatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation error', details: parsed.error.format() });
    }

    const adminUser = (req.headers['x-admin-user'] as string) || 'Admin';
    const result = await manualMatchTransaction(parsed.data, adminUser);
    return res.json(result);
  } catch (err: any) {
    console.error('Manual match error:', err);
    return res.status(400).json({ error: err.message || 'Manual match failed' });
  }
});

// 9. Reject / Flag Deposit Claim
gatewayRouter.post('/api/admin/gateway/deposits/reject', requireAdmin, async (req: Request, res: Response) => {
  try {
    const parsed = RejectDepositSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation error', details: parsed.error.format() });
    }

    const adminUser = (req.headers['x-admin-user'] as string) || 'Admin';
    const result = await rejectUserDeposit(parsed.data.depositId, parsed.data.reason, adminUser);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Reject deposit failed' });
  }
});

// 10. SIM Pool Limits & Analytics
gatewayRouter.get('/api/admin/gateway/sim-pool', requireAdmin, async (_req: Request, res: Response) => {
  try {
    const analytics = await getSimPoolAnalytics();
    return res.json(analytics);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to get pool analytics' });
  }
});

// 11. Audit Logs
gatewayRouter.get('/api/admin/gateway/audit-logs', requireAdmin, async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string, 10) || 50;
    const logs = await getAuditLogs(limit);
    return res.json(logs);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to get audit logs' });
  }
});

// 12. Simulation Helper: Test SMS directly from UI
gatewayRouter.post('/api/admin/gateway/simulate/sms', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { deviceId, provider, amount, trxId, senderNumber, rawMessage, simSlot } = req.body;
    const device = await prisma.adminDevice.findUnique({
      where: { id: deviceId },
    });
    if (!device) {
      return res.status(404).json({ error: 'Device not found' });
    }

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
    return res.json({ success: true, result, generatedPayload: payload });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Simulation failed' });
  }
});

// 13. Simulation Helper: Test Heartbeat directly from UI
gatewayRouter.post('/api/admin/gateway/simulate/heartbeat', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { deviceKey, batteryLevel, isCharging, networkType } = req.body;
    const result = await processHeartbeat(deviceKey, {
      batteryLevel: batteryLevel ?? 95,
      isCharging: isCharging ?? true,
      networkType: networkType ?? 'WIFI (Fiber 5G)',
      simStates: [],
    });
    return res.json({ success: true, result });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Heartbeat simulation failed' });
  }
});

/* ========================================================================== */
/* DEVICE CLIENT ROUTES (/api/v1/gateway/...)                                 */
/* ========================================================================== */

// 1. Confirm Pairing / Handshake (Device exchanges Pairing Token for Key & Secret)
gatewayRouter.post(['/api/v1/gateway/pair-confirm', '/api/v1/gateway/handshake'], async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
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
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid pairing request', details: parsed.error.format() });
    }

    const result = await confirmPairDevice(parsed.data);
    return res.json({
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
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Pairing confirmation failed' });
  }
});

// 2. Device Heartbeat (HMAC-SHA256 Authenticated)
gatewayRouter.post(
  '/api/v1/gateway/heartbeat',
  verifyDeviceHmac,
  async (req: Request, res: Response) => {
    try {
      const parsed = HeartbeatSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid heartbeat payload', details: parsed.error.format() });
      }

      const device = (req as AuthenticatedDeviceRequest).device;
      const result = await processHeartbeat(device.deviceKey, parsed.data);
      return res.json({
        status: result.status,
        serverTime: result.serverTime,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Heartbeat processing failed' });
    }
  }
);

// 3. Sync SMS from Device (HMAC-SHA256 Authenticated)
gatewayRouter.post(
  '/api/v1/gateway/sync-sms',
  verifyDeviceHmac,
  async (req: Request, res: Response) => {
    try {
      const parsed = SyncSmsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid SMS payload', details: parsed.error.format() });
      }

      const device = (req as AuthenticatedDeviceRequest).device;
      const result = await reconcileIncomingSms(device, parsed.data);

      return res.json({
        success: result.success,
        reconciliationStatus: result.status,
        matchedDepositId: result.depositId || null,
        message: result.message,
      });
    } catch (err: any) {
      console.error('Sync SMS error:', err);
      return res.status(500).json({ error: err.message || 'Sync SMS failed' });
    }
  }
);

/* ========================================================================== */
/* USER CLIENT ROUTES (/api/v1/deposits/...)                                  */
/* ========================================================================== */

// 1. Get active load-balanced channel for provider
gatewayRouter.get('/api/v1/deposits/active-channel', async (req: Request, res: Response) => {
  try {
    const provider = (req.query.provider as string) || 'BKASH';
    const channel = await getActiveChannelForUser(provider);
    return res.json(channel);
  } catch (err: any) {
    return res.status(404).json({ error: err.message || 'No active channel available' });
  }
});

// 2. Submit user claim
gatewayRouter.post('/api/v1/deposits/submit-claim', async (req: Request, res: Response) => {
  try {
    const parsed = SubmitClaimSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid deposit claim', details: parsed.error.format() });
    }

    const userId = parsed.data.userId || (req.headers['x-user-id'] as string) || 'user-1';
    const result = await reconcileUserClaim(userId, parsed.data);

    return res.json({
      depositId: result.depositId,
      status: result.status,
      message: result.message,
    });
  } catch (err: any) {
    console.error('Submit claim error:', err);
    return res.status(500).json({ error: err.message || 'Submit claim failed' });
  }
});
