import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

import { fileURLToPath } from 'node:url';

if (!process.env.DATABASE_URL || process.env.DATABASE_URL.startsWith('file:')) {
  if (process.env.VERCEL) {
    const tmpDb = '/tmp/dev.db';
    if (!fs.existsSync(tmpDb)) {
      const candidates = [
        path.resolve(process.cwd(), 'prisma/dev.db'),
        path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../prisma/dev.db'),
        path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../prisma/dev.db'),
        '/var/task/prisma/dev.db',
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          try {
            fs.copyFileSync(candidate, tmpDb);
            break;
          } catch (e) {
            console.warn(`Could not copy sqlite db from ${candidate} to /tmp:`, e);
          }
        }
      }
    }
    process.env.DATABASE_URL = `file:${tmpDb}`;
  } else if (!process.env.DATABASE_URL) {
    const sourceDb = path.resolve(process.cwd(), 'prisma/dev.db');
    process.env.DATABASE_URL = `file:${sourceDb}`;
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

function createPrismaClient(): PrismaClient {
  try {
    return new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  } catch (err) {
    console.warn('[prisma] Failed to initialize PrismaClient:', err);
    return new Proxy({} as any, {
      get(_target, prop) {
        if (prop === '$executeRawUnsafe' || prop === '$transaction' || prop === '$connect' || prop === '$disconnect') {
          return async () => {};
        }
        return new Proxy({} as any, {
          get(_t, method) {
            return async () => {
              console.warn(`[prisma proxy] Called ${String(prop)}.${String(method)} but PrismaClient is in fallback mode`);
              if (method === 'findMany') return [];
              if (method === 'count') return 0;
              if (method === 'findUnique' || method === 'findFirst') return null;
              return {};
            };
          },
        });
      },
    });
  }
}

export const prisma: PrismaClient = globalThis.__prisma || createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalThis.__prisma = prisma;
}

let schemaInitialized = false;

export async function ensureSchema(client: PrismaClient = prisma): Promise<void> {
  if (schemaInitialized) return;
  try {
    await client.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "AdminDevice" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "name" TEXT NOT NULL,
        "deviceKey" TEXT NOT NULL,
        "deviceSecretHash" TEXT NOT NULL,
        "isActive" BOOLEAN NOT NULL DEFAULT true,
        "batteryLevel" INTEGER,
        "isCharging" BOOLEAN NOT NULL DEFAULT false,
        "networkType" TEXT,
        "lastHeartbeat" DATETIME,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await client.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "AdminDevice_deviceKey_key" ON "AdminDevice"("deviceKey");
    `);
    await client.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "PaymentChannel" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "deviceId" TEXT NOT NULL,
        "simSlot" INTEGER NOT NULL,
        "phoneNumber" TEXT NOT NULL,
        "provider" TEXT NOT NULL,
        "channelType" TEXT NOT NULL,
        "dailyLimit" REAL NOT NULL DEFAULT 25000,
        "dailyReceived" REAL NOT NULL DEFAULT 0,
        "dailyTxCount" INTEGER NOT NULL DEFAULT 0,
        "isActive" BOOLEAN NOT NULL DEFAULT true,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PaymentChannel_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "AdminDevice" ("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `);
    await client.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "UserDeposit" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "userId" TEXT NOT NULL,
        "orderId" TEXT,
        "provider" TEXT NOT NULL,
        "targetNumber" TEXT NOT NULL,
        "submittedTrxId" TEXT NOT NULL,
        "expectedAmount" REAL NOT NULL,
        "senderNumber" TEXT,
        "status" TEXT NOT NULL,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "expiresAt" DATETIME NOT NULL
      );
    `);
    await client.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "SmsTransaction" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "deviceId" TEXT NOT NULL,
        "provider" TEXT NOT NULL,
        "simSlot" INTEGER NOT NULL,
        "trxId" TEXT NOT NULL,
        "amount" REAL NOT NULL,
        "senderNumber" TEXT NOT NULL,
        "rawMessage" TEXT NOT NULL,
        "status" TEXT NOT NULL,
        "matchedDepositId" TEXT,
        "receivedAt" DATETIME NOT NULL,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "SmsTransaction_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "AdminDevice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "SmsTransaction_matchedDepositId_fkey" FOREIGN KEY ("matchedDepositId") REFERENCES "UserDeposit" ("id") ON DELETE SET NULL ON UPDATE CASCADE
      );
    `);
    await client.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "SmsTransaction_trxId_key" ON "SmsTransaction"("trxId");
    `);
    await client.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "SmsTransaction_matchedDepositId_key" ON "SmsTransaction"("matchedDepositId");
    `);
    await client.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "User" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "username" TEXT,
        "balance" REAL NOT NULL DEFAULT 0,
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await client.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "action" TEXT NOT NULL,
        "targetType" TEXT NOT NULL,
        "targetId" TEXT NOT NULL,
        "adminNote" TEXT,
        "performedBy" TEXT NOT NULL DEFAULT 'Admin',
        "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
    schemaInitialized = true;
  } catch (err) {
    console.warn('[prisma] Schema ensure warning:', err);
  }
}

