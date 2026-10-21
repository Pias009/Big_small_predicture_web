import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { prisma } from '../lib/prisma.js';
import { getStore } from '../../api/_store.js';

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

/**
 * Universal HMAC authentication helper supporting both Express and Vercel serverless requests.
 */
export async function authenticateDeviceHmac(
  headers: { deviceKey?: string; timestamp?: string; nonce?: string; signature?: string },
  body: any
): Promise<{ ok: true; device: any } | { ok: false; status: number; error: string }> {
  const { deviceKey, timestamp, nonce, signature: clientSignature } = headers;

  if (!deviceKey || !timestamp || !nonce || !clientSignature) {
    return {
      ok: false,
      status: 401,
      error: 'Missing security headers (required: X-Device-Key, X-Timestamp, X-Nonce, X-Signature)',
    };
  }

  const parsedTime = parseInt(timestamp, 10);
  if (isNaN(parsedTime)) {
    return { ok: false, status: 401, error: 'Invalid X-Timestamp header' };
  }

  const now = Date.now();
  // 5 minute max skew
  if (Math.abs(now - parsedTime) > 300_000) {
    return { ok: false, status: 401, error: 'Timestamp skew exceeded (5m window allowed)' };
  }

  // Nonce replay check
  const nonceKey = `${deviceKey}:${nonce}`;
  if (seenNonces.has(nonceKey)) {
    return { ok: false, status: 401, error: 'Nonce already used (replay detected)' };
  }
  seenNonces.set(nonceKey, now + 300_000);

  try {
    let device: any = null;
    try {
      device = await prisma.adminDevice.findUnique({
        where: { deviceKey },
        select: {
          id: true,
          name: true,
          deviceKey: true,
          deviceSecretHash: true,
          isActive: true,
        },
      });
    } catch (dbErr) {
      console.warn('[hmac] prisma lookup fallback:', dbErr);
    }

    if (!device) {
      try {
        const { kv } = getStore();
        const raw = await kv.get(`gw:dev:${deviceKey}`);
        if (raw) device = JSON.parse(raw);
      } catch {}
    }

    if (!device || !device.isActive) {
      return { ok: false, status: 403, error: 'Device unauthorized or inactive' };
    }

    const payload = JSON.stringify(body) + timestamp + nonce;
    const expected1 = crypto.createHmac('sha256', device.deviceSecretHash).update(payload).digest('hex');
    const secretHash = crypto.createHash('sha256').update(device.deviceSecretHash).digest('hex');
    const expected2 = crypto.createHmac('sha256', secretHash).update(payload).digest('hex');

    const clientBuf = Buffer.from(clientSignature);
    const expectedBuf1 = Buffer.from(expected1);
    const expectedBuf2 = Buffer.from(expected2);

    const match1 = clientBuf.length === expectedBuf1.length && crypto.timingSafeEqual(clientBuf, expectedBuf1);
    const match2 = clientBuf.length === expectedBuf2.length && crypto.timingSafeEqual(clientBuf, expectedBuf2);

    if (!match1 && !match2) {
      return { ok: false, status: 401, error: 'Invalid HMAC signature' };
    }

    return { ok: true, device };
  } catch (err: any) {
    console.error('HMAC verification error:', err);
    return { ok: false, status: 500, error: 'Internal security verification error' };
  }
}

export async function verifyDeviceHmac(req: Request, res: Response, next: NextFunction) {
  const result = await authenticateDeviceHmac(
    {
      deviceKey: (req.headers['x-device-key'] as string) || '',
      timestamp: (req.headers['x-timestamp'] as string) || '',
      nonce: (req.headers['x-nonce'] as string) || '',
      signature: (req.headers['x-signature'] as string) || '',
    },
    req.body
  );

  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }

  (req as AuthenticatedDeviceRequest).device = result.device;
  next();
}
