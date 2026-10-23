import { prisma } from '../lib/prisma.js';
import { gatewayEvents } from './socket.js';
import type { SyncSmsInput, ManualMatchInput, SubmitClaimInput } from './schemas.js';
import { syncBalanceToSiteWallet, syncRejectToSiteWallet } from './bridge.js';
import { mongoSyncSms, mongoSyncDeposit, mongoSyncUser, mongoSyncAudit } from './mongoSync.js';

// Redlock-style mutex map for serializing balance updates per user and per TrxId
const activeLocks = new Map<string, Promise<void>>();

async function acquireLock(key: string): Promise<() => void> {
  while (activeLocks.has(key)) {
    try {
      await activeLocks.get(key);
    } catch {
      // Continue if previous lock holder failed
    }
  }
  let unlock: () => void = () => {};
  const lockPromise = new Promise<void>((resolve) => {
    unlock = () => {
      activeLocks.delete(key);
      resolve();
    };
  });
  activeLocks.set(key, lockPromise);
  return unlock;
}

export interface ReconcileResult {
  success: boolean;
  status: 'CLAIMED' | 'UNCLAIMED' | 'DUPLICATE_ACKNOWLEDGED' | 'WAITING_FOR_SMS' | 'ERROR';
  depositId?: string | null;
  smsId?: string;
  creditedAmount?: number;
  message?: string;
}

/**
 * Sync user model in Prisma so user exists for relations / balance updates
 */
async function ensureUserExists(tx: any, userId: string) {
  const existing = await tx.user.findUnique({ where: { id: userId } });
  if (!existing) {
    await tx.user.create({
      data: {
        id: userId,
        username: userId,
        balance: 0.0,
      },
    });
  }
}

/**
 * 1. Process SMS sent by device gateway (HMAC authenticated)
 */
export async function reconcileIncomingSms(device: { id: string }, payload: SyncSmsInput): Promise<ReconcileResult> {
  const { provider, amount, trxId, senderNumber, rawMessage, receivedAt, simSlot } = payload;
  const cleanTrx = trxId.trim().toUpperCase();

  const releaseTrxLock = await acquireLock(`trx:${cleanTrx}`);

  try {
    return await prisma.$transaction(async (tx) => {
      // 1. Check existing SMS
      const existing = await tx.smsTransaction.findUnique({ where: { trxId: cleanTrx } });
      if (existing) {
        return {
          success: true,
          status: 'DUPLICATE_ACKNOWLEDGED',
          message: 'SMS with this TrxID has already been received.',
          smsId: existing.id,
          depositId: existing.matchedDepositId,
        };
      }

      // 2. Check pending user submissions (WAITING_FOR_SMS)
      const pending = await tx.userDeposit.findFirst({
        where: {
          submittedTrxId: cleanTrx,
          provider,
          status: 'WAITING_FOR_SMS',
        },
      });

      const parsedReceivedAt = typeof receivedAt === 'number' ? new Date(receivedAt) : new Date(receivedAt);

      if (pending && Math.abs(Number(pending.expectedAmount) - Number(amount)) < 0.01) {
        // Double-check user lock
        const releaseUserLock = await acquireLock(`user:${pending.userId}`);
        try {
          await ensureUserExists(tx, pending.userId);

          // Match found -> Create SMS as MATCHED
          const sms = await tx.smsTransaction.create({
            data: {
              deviceId: device.id,
              provider,
              simSlot,
              trxId: cleanTrx,
              amount,
              senderNumber,
              rawMessage,
              receivedAt: parsedReceivedAt,
              status: 'MATCHED',
              matchedDepositId: pending.id,
            },
          });

          // Update deposit status to COMPLETED
          await tx.userDeposit.update({
            where: { id: pending.id },
            data: { status: 'COMPLETED' },
          });

          mongoSyncSms(sms);
          mongoSyncDeposit({ ...pending, status: 'COMPLETED' });

          // Atomically update user balance
          const updatedUser = await tx.user.update({
            where: { id: pending.userId },
            data: { balance: { increment: amount } },
          });

          // Sync balance to site wallet and legacy queue
          await syncBalanceToSiteWallet(pending.userId, amount, cleanTrx, provider, pending.id);

          // Update channel stats (daily volume + tx count)
          const channel = await tx.paymentChannel.findFirst({
            where: { deviceId: device.id, simSlot },
          });
          if (channel) {
            await tx.paymentChannel.update({
              where: { id: channel.id },
              data: {
                dailyReceived: { increment: amount },
                dailyTxCount: { increment: 1 },
              },
            });
          }

          // Real-time broadcast to admin stream
          gatewayEvents.emitNewSms({
            trxId: cleanTrx,
            provider: provider as any,
            amount,
            senderNumber,
            simSlot,
            rawMessage,
            receivedAt: parsedReceivedAt.toISOString(),
            status: 'MATCHED',
          });

          gatewayEvents.emitTransactionMatched({
            trxId: cleanTrx,
            depositId: pending.id,
            userId: pending.userId,
            amount,
            provider,
            matchedAt: new Date().toISOString(),
            matchType: 'AUTOMATIC',
          });

          return {
            success: true,
            status: 'CLAIMED',
            depositId: pending.id,
            smsId: sms.id,
            creditedAmount: amount,
            message: `Payment of ৳${amount} matched automatically with user submission.`,
          };
        } finally {
          releaseUserLock();
        }
      }

      // No match found -> Store as UNCLAIMED
      const unclaimed = await tx.smsTransaction.create({
        data: {
          deviceId: device.id,
          provider,
          simSlot,
          trxId: cleanTrx,
          amount,
          senderNumber,
          rawMessage,
          receivedAt: parsedReceivedAt,
          status: 'UNCLAIMED',
        },
      });

      mongoSyncSms(unclaimed);

      // Update channel daily volume + tx count
      const channel = await tx.paymentChannel.findFirst({
        where: { deviceId: device.id, simSlot },
      });
      if (channel) {
        await tx.paymentChannel.update({
          where: { id: channel.id },
          data: {
            dailyReceived: { increment: amount },
            dailyTxCount: { increment: 1 },
          },
        });
      }

      // Broadcast to admin stream
      gatewayEvents.emitNewSms({
        trxId: cleanTrx,
        provider: provider as any,
        amount,
        senderNumber,
        simSlot,
        rawMessage,
        receivedAt: parsedReceivedAt.toISOString(),
        status: 'UNCLAIMED',
      });

      return {
        success: true,
        status: 'UNCLAIMED',
        smsId: unclaimed.id,
        message: 'SMS received and recorded as UNCLAIMED in pool.',
      };
    });
  } finally {
    releaseTrxLock();
  }
}

/**
 * 2. Process User Deposit Claim (Player submitting TrxID on site)
 */
export async function reconcileUserClaim(userId: string, input: SubmitClaimInput): Promise<ReconcileResult> {
  const { provider, targetNumber, amount, trxId, senderNumber } = input;
  const cleanTrx = trxId.trim().toUpperCase();

  const releaseTrxLock = await acquireLock(`trx:${cleanTrx}`);
  const releaseUserLock = await acquireLock(`user:${userId}`);

  try {
    return await prisma.$transaction(async (tx) => {
      await ensureUserExists(tx, userId);

      // Check if this deposit claim was already submitted
      const existingDeposit = await tx.userDeposit.findFirst({
        where: {
          submittedTrxId: cleanTrx,
          provider,
        },
      });

      if (existingDeposit) {
        if (existingDeposit.userId !== userId) {
          throw new Error('This transaction ID has already been claimed by another user.');
        }
        if (existingDeposit.status === 'COMPLETED') {
          return {
            success: true,
            status: 'CLAIMED',
            depositId: existingDeposit.id,
            creditedAmount: existingDeposit.expectedAmount,
            message: 'This deposit has already been verified and credited.',
          };
        }
        if (existingDeposit.status === 'REJECTED') {
          throw new Error('This transaction ID was previously reviewed and rejected. Please contact customer support.');
        }
        return {
          success: true,
          status: 'WAITING_FOR_SMS',
          depositId: existingDeposit.id,
          message: 'Your claim is already registered and waiting for SMS confirmation from operator.',
        };
      }

      // Check if an UNCLAIMED SMS is already waiting in the pool!
      const unclaimedSms = await tx.smsTransaction.findFirst({
        where: {
          trxId: cleanTrx,
          provider,
          status: 'UNCLAIMED',
        },
      });

      const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 mins window

      if (unclaimedSms && Math.abs(Number(unclaimedSms.amount) - Number(amount)) < 0.01) {
        // Immediate Match!
        const deposit = await tx.userDeposit.create({
          data: {
            userId,
            provider,
            targetNumber,
            submittedTrxId: cleanTrx,
            expectedAmount: amount,
            senderNumber: senderNumber || unclaimedSms.senderNumber,
            status: 'COMPLETED',
            expiresAt,
          },
        });

        // Link SMS to deposit
        await tx.smsTransaction.update({
          where: { id: unclaimedSms.id },
          data: {
            status: 'MATCHED',
            matchedDepositId: deposit.id,
          },
        });

        mongoSyncDeposit(deposit);
        mongoSyncSms({ ...unclaimedSms, status: 'MATCHED', matchedDepositId: deposit.id });

        // Credit user balance
        await tx.user.update({
          where: { id: userId },
          data: { balance: { increment: amount } },
        });

        // Sync balance to site wallet and legacy queue
        await syncBalanceToSiteWallet(userId, amount, cleanTrx, provider, deposit.id);

        // Emit realtime events
        gatewayEvents.emitTransactionMatched({
          trxId: cleanTrx,
          depositId: deposit.id,
          userId,
          amount,
          provider,
          matchedAt: new Date().toISOString(),
          matchType: 'AUTOMATIC',
        });

        return {
          success: true,
          status: 'CLAIMED',
          depositId: deposit.id,
          smsId: unclaimedSms.id,
          creditedAmount: amount,
          message: `Deposit verified immediately! ৳${amount} credited to your balance.`,
        };
      }

      // Otherwise create deposit in WAITING_FOR_SMS status
      const deposit = await tx.userDeposit.create({
        data: {
          userId,
          provider,
          targetNumber,
          submittedTrxId: cleanTrx,
          expectedAmount: amount,
          senderNumber: senderNumber || null,
          status: 'WAITING_FOR_SMS',
          expiresAt,
        },
      });

      mongoSyncDeposit(deposit);

      return {
        success: true,
        status: 'WAITING_FOR_SMS',
        depositId: deposit.id,
        message: 'Deposit submission accepted. Waiting for SMS receipt confirmation.',
      };
    });
  } finally {
    releaseUserLock();
    releaseTrxLock();
  }
}

/**
 * 3. Admin Manual Force Match
 */
export async function manualMatchTransaction(input: ManualMatchInput, adminUser: string = 'Admin') {
  const { smsTransactionId, userDepositId, adminNote } = input;

  return await prisma.$transaction(async (tx) => {
    // 1. Fetch SMS
    const sms = await tx.smsTransaction.findUnique({
      where: { id: smsTransactionId },
    });
    if (!sms) {
      throw new Error(`SMS Transaction ${smsTransactionId} not found.`);
    }
    if (sms.status === 'MATCHED') {
      throw new Error(`SMS Transaction ${sms.trxId} is already matched to another deposit.`);
    }

    // 2. Fetch User Deposit
    const deposit = await tx.userDeposit.findUnique({
      where: { id: userDepositId },
    });
    if (!deposit) {
      throw new Error(`User Deposit ${userDepositId} not found.`);
    }
    if (deposit.status === 'COMPLETED') {
      throw new Error(`User Deposit ${deposit.id} is already completed.`);
    }

    const releaseUserLock = await acquireLock(`user:${deposit.userId}`);

    try {
      await ensureUserExists(tx, deposit.userId);

      const creditedAmount = Number(sms.amount);

      // 3. Update SMS
      await tx.smsTransaction.update({
        where: { id: sms.id },
        data: {
          status: 'MATCHED',
          matchedDepositId: deposit.id,
        },
      });

      // 4. Update Deposit
      await tx.userDeposit.update({
        where: { id: deposit.id },
        data: { status: 'COMPLETED' },
      });

      // 5. Credit user balance
      await tx.user.update({
        where: { id: deposit.userId },
        data: { balance: { increment: creditedAmount } },
      });

      // Sync balance to site wallet and legacy queue
      await syncBalanceToSiteWallet(deposit.userId, creditedAmount, sms.trxId, sms.provider, deposit.id);

      // 6. Record Audit Log
      const audit = await tx.adminAuditLog.create({
        data: {
          action: 'MANUAL_FORCE_MATCH',
          targetType: 'DEPOSIT_RECONCILIATION',
          targetId: deposit.id,
          performedBy: adminUser,
          adminNote: `Force matched SMS ${sms.trxId} (৳${creditedAmount}) with deposit ${deposit.id}. Note: ${adminNote}`,
        },
      });

      mongoSyncSms({ ...sms, status: 'MATCHED', matchedDepositId: deposit.id });
      mongoSyncDeposit({ ...deposit, status: 'COMPLETED' });
      mongoSyncAudit(audit);

      // 7. Emit real-time broadcasts
      gatewayEvents.emitTransactionMatched({
        trxId: sms.trxId,
        depositId: deposit.id,
        userId: deposit.userId,
        amount: creditedAmount,
        provider: sms.provider,
        matchedAt: new Date().toISOString(),
        matchType: 'MANUAL_ADMIN',
      });

      return {
        success: true,
        creditedAmount,
        userId: deposit.userId,
        depositId: deposit.id,
        trxId: sms.trxId,
      };
    } finally {
      releaseUserLock();
    }
  });
}

/**
 * 4. Admin Reject / Flag Deposit Claim
 */
export async function rejectUserDeposit(depositId: string, reason: string, adminUser: string = 'Admin') {
  return await prisma.$transaction(async (tx) => {
    const deposit = await tx.userDeposit.findUnique({
      where: { id: depositId },
    });
    if (!deposit) {
      throw new Error('User Deposit not found');
    }
    if (deposit.status === 'COMPLETED') {
      throw new Error('Cannot reject an already completed deposit');
    }

    await tx.userDeposit.update({
      where: { id: depositId },
      data: { status: 'REJECTED' },
    });

    const audit = await tx.adminAuditLog.create({
      data: {
        action: 'REJECT_DEPOSIT_CLAIM',
        targetType: 'USER_DEPOSIT',
        targetId: depositId,
        performedBy: adminUser,
        adminNote: reason,
      },
    });

    mongoSyncDeposit({ ...deposit, status: 'REJECTED' });
    mongoSyncAudit(audit);

    gatewayEvents.emitDepositStatusChanged(depositId, {
      depositId,
      status: 'REJECTED',
      amount: deposit.expectedAmount,
      trxId: deposit.submittedTrxId,
    });

    // Synchronize rejection and unlock transaction ID in legacy KV store
    await syncRejectToSiteWallet(deposit.userId, deposit.submittedTrxId, reason);

    return { success: true, depositId };
  });
}
