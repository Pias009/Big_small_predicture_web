import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { prisma } from '../lib/prisma.js';

// Nonce cache for replay attack prevention (nonces kept for 5 minutes)
const seenNonces = new Map<string, number>();

function cleanupNonces() {
  const now = Date.now();
  for (const [nonce, expiresAt] of seenNonces.entries()) {
    if (expiresAt <= now) {
      seenNonces.delete(nonce);
    }
  }
}
setInterval(cleanupNonces, 60_000).unref();

export interface AuthenticatedDeviceRequest extends Request {
  device: {
    id: string;
    name: string;
    deviceKey: string;
    deviceSecretHash: string;
    isActive: boolean;
  };
}

export function computeHmacSignature(secret: string, body: any, timestamp: string | number, nonce: string): string {
  const payload = JSON.stringify(body) + String(timestamp) + nonce;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export async function verifyDeviceHmac(req: Request, res: Response, next: NextFunction) {
  const deviceKey = (req.headers['x-device-key'] as string) || '';
  const timestamp = (req.headers['x-timestamp'] as string) || '';
  const nonce = (req.headers['x-nonce'] as string) || '';
  const clientSignature = (req.headers['x-signature'] as string) || '';

  if (!deviceKey || !timestamp || !nonce || !clientSignature) {
    return res.status(401).json({
      error: 'Missing security headers (required: X-Device-Key, X-Timestamp, X-Nonce, X-Signature)',
    });
  }

  const parsedTime = parseInt(timestamp, 10);
  if (isNaN(parsedTime)) {
    return res.status(401).json({ error: 'Invalid X-Timestamp header' });
  }

  const now = Date.now();
  // 5 minute max skew
  if (Math.abs(now - parsedTime) > 300_000) {
    return res.status(401).json({ error: 'Timestamp skew exceeded (5m window allowed)' });
  }

  // Nonce replay check
  const nonceKey = `${deviceKey}:${nonce}`;
  if (seenNonces.has(nonceKey)) {
    return res.status(401).json({ error: 'Nonce already used (replay detected)' });
  }
  seenNonces.set(nonceKey, now + 300_000);

  try {
    const device = await prisma.adminDevice.findUnique({
      where: { deviceKey },
      select: {
        id: true,
        name: true,
        deviceKey: true,
        deviceSecretHash: true,
        isActive: true,
      },
    });

    if (!device || !device.isActive) {
      return res.status(403).json({ error: 'Device unauthorized or inactive' });
    }

    const payload = JSON.stringify(req.body) + timestamp + nonce;
    const expected1 = crypto.createHmac('sha256', device.deviceSecretHash).update(payload).digest('hex');
    const secretHash = crypto.createHash('sha256').update(device.deviceSecretHash).digest('hex');
    const expected2 = crypto.createHmac('sha256', secretHash).update(payload).digest('hex');

    const clientBuf = Buffer.from(clientSignature);
    const expectedBuf1 = Buffer.from(expected1);
    const expectedBuf2 = Buffer.from(expected2);

    const match1 = clientBuf.length === expectedBuf1.length && crypto.timingSafeEqual(clientBuf, expectedBuf1);
    const match2 = clientBuf.length === expectedBuf2.length && crypto.timingSafeEqual(clientBuf, expectedBuf2);

    if (!match1 && !match2) {
      return res.status(401).json({ error: 'Invalid HMAC signature' });
    }

    (req as AuthenticatedDeviceRequest).device = device;
    next();
  } catch (err: any) {
    console.error('HMAC verification error:', err);
    return res.status(500).json({ error: 'Internal security verification error' });
  }
}
