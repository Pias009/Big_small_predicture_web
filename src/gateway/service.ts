import crypto from 'crypto';
import QRCode from 'qrcode';
import { prisma } from '../lib/prisma.js';
import { gatewayEvents } from './socket.js';
import { getStore } from '../../api/_store.js';
import { mongoSyncDevice, mongoSyncChannel, mongoSyncAudit } from './mongoSync.js';
import type {
  InitPairDeviceInput,
  PairConfirmInput,
  HeartbeatInput,
} from './schemas.js';

interface PendingPairing {
  token: string;
  deviceName: string;
  provider: 'BKASH' | 'NAGAD' | 'ROCKET';
  simSlot: number;
  phoneNumber: string;
  channelType: 'PERSONAL' | 'PRI' | 'AGENT';
  dailyLimit: number;
  expiresAt: number;
}

// In-memory cache for pending pairing tokens (10m TTL)
const pendingPairings = new Map<string, PendingPairing>();

function cleanupExpiredPairings() {
  const now = Date.now();
  for (const [token, pairing] of pendingPairings.entries()) {
    if (pairing.expiresAt <= now) {
      pendingPairings.delete(token);
    }
  }
}
setInterval(cleanupExpiredPairings, 60_000).unref();

export async function initPairDevice(input: InitPairDeviceInput, hostUrl: string) {
  const token = crypto.randomBytes(24).toString('hex');
  const expiresInSeconds = 600;
  const expiresAt = Date.now() + expiresInSeconds * 1000;

  const pairing: PendingPairing = {
    token,
    deviceName: input.deviceName,
    provider: input.provider,
    simSlot: input.simSlot,
    phoneNumber: input.phoneNumber,
    channelType: input.channelType,
    dailyLimit: input.dailyLimit,
    expiresAt,
  };

  pendingPairings.set(token, pairing);
  try {
    const { kv } = await getStore();
    await kv.set(`gw:pair:${token}`, JSON.stringify(pairing), expiresInSeconds);
  } catch {
    // ignore
  }

  const qrData = {
    host: hostUrl,
    pairingToken: token,
    deviceName: input.deviceName,
    provider: input.provider,
    phoneNumber: input.phoneNumber,
    expiresInSeconds,
    expiresAt,
  };

  const qrPayload = JSON.stringify(qrData);
  const qrCodeDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 280,
    margin: 2,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });

  return {
    pairingToken: token,
    qrPayload,
    qrCodeDataUrl,
    expiresInSeconds,
    expiresAt,
    deviceInfo: {
      deviceName: input.deviceName,
      provider: input.provider,
      phoneNumber: input.phoneNumber,
    },
  };
}

export async function confirmPairDevice(input: PairConfirmInput) {
  let pairing = pendingPairings.get(input.pairingToken);
  if (!pairing) {
    try {
      const { kv } = await getStore();
      const raw = await kv.get(`gw:pair:${input.pairingToken}`);
      if (raw) pairing = JSON.parse(raw);
    } catch {
      // ignore
    }
  }

  if (!pairing) {
    throw new Error('Invalid or expired pairing token. Please initiate a new pairing from the Admin panel.');
  }

  if (Date.now() > pairing.expiresAt) {
    pendingPairings.delete(input.pairingToken);
    try {
      const { kv } = await getStore();
      await kv.del(`gw:pair:${input.pairingToken}`);
    } catch {
      // ignore
    }
    throw new Error('Pairing token has expired. Please initiate a new pairing from the Admin panel.');
  }

  // Generate unique Device Key and Secret
  const deviceKey = `DEV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const deviceSecret = crypto.randomBytes(32).toString('hex');
  const deviceSecretHash = crypto.createHash('sha256').update(deviceSecret).digest('hex');

  // Create device and channel in a transaction
  let result: any = null;
  try {
    result = await prisma.$transaction(async (tx) => {
      const device = await tx.adminDevice.create({
        data: {
          name: pairing.deviceName,
          deviceKey,
          deviceSecretHash,
          isActive: true,
          networkType: `${input.deviceModel} (${input.osVersion})`,
          lastHeartbeat: new Date(),
        },
      });

      const channel = await tx.paymentChannel.create({
        data: {
          deviceId: device.id,
          simSlot: pairing.simSlot,
          phoneNumber: pairing.phoneNumber,
          provider: pairing.provider,
          channelType: pairing.channelType,
          dailyLimit: pairing.dailyLimit,
          dailyReceived: 0.0,
          dailyTxCount: 0,
          isActive: true,
        },
      });

      return { device, channel };
    });
  } catch (err) {
    console.warn('[gateway] Prisma transaction fallback:', err);
  }

  // Persist device to KV store and MongoDB as durable fallback
  try {
    if (result?.device) mongoSyncDevice(result.device);
    if (result?.channel) mongoSyncChannel(result.channel);

    const { kv } = getStore();
    await kv.set(
      `gw:dev:${deviceKey}`,
      JSON.stringify({
        id: result?.device?.id || deviceKey,
        name: pairing.deviceName,
        deviceKey,
        deviceSecretHash,
        isActive: true,
      })
    );
  } catch {}

  // Invalidate token
  pendingPairings.delete(input.pairingToken);
  try {
    const { kv } = getStore();
    await kv.del(`gw:pair:${input.pairingToken}`);
  } catch {
    // ignore
  }

  return {
    deviceKey,
    deviceSecret: deviceSecretHash,
    deviceSecretHash,
    deviceId: result.device.id,
    deviceName: result.device.name,
    channelId: result.channel.id,
    provider: result.channel.provider,
    phoneNumber: result.channel.phoneNumber,
  };
}

export async function processHeartbeat(deviceKey: string, input: HeartbeatInput) {
  const now = new Date();

  const device = await prisma.adminDevice.findUnique({
    where: { deviceKey },
  });

  if (!device) {
    throw new Error(`Device with key ${deviceKey} not found.`);
  }

  const updated = await prisma.adminDevice.update({
    where: { deviceKey },
    data: {
      batteryLevel: input.batteryLevel,
      isCharging: input.isCharging,
      networkType: input.networkType,
      lastHeartbeat: now,
    },
  });

  mongoSyncDevice(updated);

  // Real-time broadcast
  gatewayEvents.emitDeviceHeartbeat({
    deviceKey,
    batteryLevel: input.batteryLevel,
    isCharging: input.isCharging,
    networkType: input.networkType,
    lastHeartbeat: now.toISOString(),
    isOnline: true,
  });

  return {
    status: 'ACK',
    serverTime: now.getTime(),
    deviceId: device.id,
  };
}

export async function getActiveChannelForUser(provider: string) {
  const normProvider = provider.trim().toUpperCase();

  // Find all active channels for this provider where the device is active
  const channels = await prisma.paymentChannel.findMany({
    where: {
      provider: normProvider,
      isActive: true,
      device: {
        isActive: true,
      },
    },
    include: {
      device: true,
    },
  });

  if (!channels || channels.length === 0) {
    // Fallback search across any active channel if provider exact match empty
    const anyChannel = await prisma.paymentChannel.findFirst({
      where: { isActive: true },
      include: { device: true },
    });
    if (!anyChannel) {
      throw new Error(`No active payment channel currently available for ${normProvider}. Please contact support.`);
    }
    return {
      channelId: anyChannel.id,
      provider: anyChannel.provider,
      accountType: anyChannel.channelType,
      phoneNumber: anyChannel.phoneNumber,
    };
  }

  // Load balancing algorithm:
  // 1. Check if device heartbeat was within last 300 seconds (5 min)
  const now = Date.now();
  const onlineChannels = channels.filter((c) => {
    if (!c.device.lastHeartbeat) return true; // allow newly registered
    const diff = (now - new Date(c.device.lastHeartbeat).getTime()) / 1000;
    return diff <= 360; // 6 mins window
  });

  const candidates = onlineChannels.length > 0 ? onlineChannels : channels;

  // Filter channels that haven't hit daily limit
  const available = candidates.filter((c) => {
    return Number(c.dailyReceived) < Number(c.dailyLimit) && c.dailyTxCount < 50;
  });

  const pool = available.length > 0 ? available : candidates;

  // Pick channel with lowest daily received volume (load balancing)
  pool.sort((a, b) => Number(a.dailyReceived) - Number(b.dailyReceived));

  const selected = pool[0];

  return {
    channelId: selected.id,
    provider: selected.provider,
    accountType: selected.channelType,
    phoneNumber: selected.phoneNumber,
  };
}

export async function listAdminDevices() {
  const devices = await prisma.adminDevice.findMany({
    include: {
      channels: true,
      _count: {
        select: {
          smsLogs: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const now = Date.now();

  return devices.map((d) => {
    const lastHb = d.lastHeartbeat ? new Date(d.lastHeartbeat).getTime() : 0;
    const diffSeconds = lastHb ? Math.round((now - lastHb) / 1000) : 999999;
    const isOnline = d.isActive && diffSeconds < 300; // < 5 mins

    return {
      id: d.id,
      name: d.name,
      deviceKey: d.deviceKey,
      deviceSecretHash: d.deviceSecretHash,
      isActive: d.isActive,
      batteryLevel: d.batteryLevel,
      isCharging: d.isCharging,
      networkType: d.networkType,
      lastHeartbeat: d.lastHeartbeat,
      diffSeconds,
      isOnline,
      channels: d.channels,
      totalSmsCount: d._count.smsLogs,
      createdAt: d.createdAt,
    };
  });
}

export async function toggleChannelStatus(channelId: string, isActive: boolean) {
  return await prisma.paymentChannel.update({
    where: { id: channelId },
    data: { isActive },
  });
}

export async function revokeDevice(deviceId: string) {
  return await prisma.$transaction(async (tx) => {
    await tx.paymentChannel.deleteMany({
      where: { deviceId },
    });
    return await tx.adminDevice.delete({
      where: { id: deviceId },
    });
  });
}

export async function regenerateDeviceSecret(deviceId: string) {
  const newSecret = crypto.randomBytes(32).toString('hex');
  const newSecretHash = crypto.createHash('sha256').update(newSecret).digest('hex');

  await prisma.adminDevice.update({
    where: { id: deviceId },
    data: { deviceSecretHash: newSecretHash },
  });

  return { deviceSecret: newSecretHash, deviceSecretHash: newSecretHash };
}

export async function getSimPoolAnalytics() {
  const channels = await prisma.paymentChannel.findMany({
    include: {
      device: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  // Calculate BST (UTC+6) reset countdown
  // Daily reset happens at 00:00:01 AM BST
  const nowUtc = new Date();
  const bstOffsetMs = 6 * 60 * 60 * 1000;
  const nowBst = new Date(nowUtc.getTime() + bstOffsetMs);

  const nextResetBst = new Date(nowBst);
  nextResetBst.setUTCHours(24, 0, 1, 0); // Next midnight BST
  const secondsUntilReset = Math.max(0, Math.floor((nextResetBst.getTime() - nowBst.getTime()) / 1000));

  const stats = channels.map((c) => {
    const dailyLimit = Number(c.dailyLimit) || 25000;
    const dailyReceived = Number(c.dailyReceived) || 0;
    const percentage = Math.min(100, Math.round((dailyReceived / dailyLimit) * 100));
    const txCount = c.dailyTxCount || 0;
    const txMax = 50;

    return {
      channelId: c.id,
      phoneNumber: c.phoneNumber,
      provider: c.provider,
      channelType: c.channelType,
      simSlot: c.simSlot,
      deviceName: c.device?.name || 'Unknown',
      deviceKey: c.device?.deviceKey,
      isActive: c.isActive,
      dailyLimit,
      dailyReceived,
      percentage,
      txCount,
      txMax,
    };
  });

  return {
    items: stats,
    resetInSeconds: secondsUntilReset,
    resetTimeUtcString: nextResetBst.toISOString(),
  };
}

export async function getAuditLogs(limit = 50) {
  return await prisma.adminAuditLog.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
  });
}
