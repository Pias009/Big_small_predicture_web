import { getStore, type KV } from '../../api/_store.js';
import { credit as walletCredit, balanceOf } from '../../api/_wallet.js';
import { bumpStat, getProfile, track } from '../../api/_users.js';
import { emitDepositEvent, type DepositRequest } from '../../api/deposit.js';
import { readReferralConfig } from '../../api/referral.js';
import { getGatewayIO } from './socket.js';

let engineSyncCallback: ((userId: string, balance: number) => void) | null = null;

export function registerEngineSync(cb: (userId: string, balance: number) => void) {
  engineSyncCallback = cb;
}

/**
 * Synchronizes balance credits from the MFS Gateway into the host website:
 * 1. Credits player's wallet in KV store
 * 2. Updates user deposited stats (in cents)
 * 3. Approves matching DepositRequest in the legacy queue
 * 4. Increments user's pending claim pool so client celebrates deposit
 * 5. Evaluates affiliate/referral dual-sided deposit bonuses
 * 6. Notifies GameEngine & Socket.IO for instant live balance update
 */
export async function syncBalanceToSiteWallet(
  userId: string,
  amount: number,
  trxId: string,
  provider: string,
  depositId?: string
) {
  try {
    const { kv } = await getStore();

    // 1. Credit wallet in KV
    const cleanTrx = trxId.trim().toUpperCase();
    const newBal = await walletCredit(
      kv,
      userId,
      amount,
      'deposit',
      cleanTrx,
      `MFS ${provider} deposit verified (TrxID: ${cleanTrx})`
    );

    // 2. Bump user deposited statistic (amount in cents)
    await bumpStat(kv, userId, 'deposited', Math.round(amount * 100));

    // 3. Mark pending claim pool so frontend claim sheet celebrates and picks it up
    await kv.incrby(`dep:p:${userId}`, amount);

    // 4. Find and update matching DepositRequest in KV
    let matchedLegacyReq: DepositRequest | null = null;
    try {
      const mineKeys = await kv.lrange(`dep:u:${userId}`, -20);
      for (const reqId of mineKeys) {
        const raw = await kv.get(`dep:r:${reqId}`);
        if (!raw) continue;
        try {
          const req: DepositRequest = JSON.parse(raw);
          if (
            req.status === 'pending' &&
            req.trxId.trim().toUpperCase() === cleanTrx
          ) {
            req.status = 'approved';
            req.credited = amount;
            req.reviewedAt = new Date().toISOString();
            req.note = `Auto-matched via MFS ${provider} Gateway SMS`;
            await kv.set(`dep:r:${reqId}`, JSON.stringify(req));
            await kv.set(`dep:rv:${reqId}`, 'approved');
            matchedLegacyReq = req;
          }
        } catch {
          // Ignore JSON parse error on legacy item
        }
      }
    } catch (err) {
      console.warn('Could not update legacy deposit request in KV:', err);
    }

    // 5. Dual-Sided Affiliate Deposit Bonus
    try {
      const refConfig = await readReferralConfig(kv);
      if (refConfig.bonusEnabled && amount >= refConfig.minDepositForBonus) {
        const bonusKey = `ref:depbonused:${userId}`;
        if (await kv.setnx(bonusKey, '1')) {
          let inviterId: string | null = null;
          const userProf = await getProfile(kv, userId);
          if (userProf?.referredBy) {
            inviterId = userProf.referredBy;
          } else {
            const memRaw = await kv.get(`ref:m:${userId}`);
            const mem = memRaw ? JSON.parse(memRaw) : null;
            if (mem?.referredBy) inviterId = mem.referredBy;
          }

          if (inviterId && inviterId !== userId) {
            const inviterProf = await getProfile(kv, inviterId);
            const inviterMemRaw = await kv.get(`ref:m:${inviterId}`);
            const inviterMem = inviterMemRaw ? JSON.parse(inviterMemRaw) : null;
            const inviterName = inviterProf?.username || inviterMem?.username || 'Referrer';
            const username = userProf?.username || matchedLegacyReq?.username || 'Player';

            // 1) Referee bonus
            if (refConfig.refereeBonus > 0) {
              await walletCredit(
                kv,
                userId,
                refConfig.refereeBonus,
                'referral_deposit_bonus',
                depositId || cleanTrx,
                `Deposit bonus ৳${refConfig.refereeBonus} (Deposit ৳${amount})`
              );
              await kv.incrby(`ref:p:${userId}`, refConfig.refereeBonus);
              await kv.incrby(`dep:p:${userId}`, refConfig.refereeBonus);
              await kv.rpush(
                `ref:rw:${userId}`,
                JSON.stringify({
                  amount: refConfig.refereeBonus,
                  kind: 'welcome',
                  from: inviterName,
                  at: new Date().toISOString(),
                })
              );
              await track(
                kv,
                userId,
                username,
                'referral',
                `First deposit bonus ৳${refConfig.refereeBonus} (Deposit ৳${amount} via ${inviterName})`
              );
            }

            // 2) Referrer commission
            if (refConfig.referrerBonus > 0) {
              await walletCredit(
                kv,
                inviterId,
                refConfig.referrerBonus,
                'referral_deposit_commission',
                depositId || cleanTrx,
                `Affiliate commission from ${username}'s deposit of ৳${amount}`
              );
              await kv.incrby(`ref:p:${inviterId}`, refConfig.referrerBonus);
              await kv.incrby(`dep:p:${inviterId}`, refConfig.referrerBonus);
              await kv.rpush(
                `ref:rw:${inviterId}`,
                JSON.stringify({
                  amount: refConfig.referrerBonus,
                  kind: 'invite',
                  from: username,
                  at: new Date().toISOString(),
                })
              );
              await track(
                kv,
                inviterId,
                inviterName,
                'referral',
                `Affiliate commission ৳${refConfig.referrerBonus} from ${username}'s ৳${amount} deposit`
              );
            }
          }
        }
      }
    } catch (refErr) {
      console.warn('Referral bonus processing error in gateway bridge:', refErr);
    }

    // 6. Emit deposit event for real-time notification
    emitDepositEvent({
      action: 'deposit_reviewed',
      id: depositId || matchedLegacyReq?.id,
      userId,
      amount,
      status: 'approved',
      credited: amount,
    });

    // 7. Update GameEngine memory and broadcast state sync
    if (engineSyncCallback) {
      engineSyncCallback(userId, newBal);
    }

    const io = getGatewayIO();
    if (io) {
      io.emit('USER_BALANCE_UPDATED', { userId, balance: newBal });
      io.emit('REQUESTS_UPDATED', {
        action: 'deposit_reviewed',
        userId,
        amount,
        status: 'approved',
        credited: amount,
      });
    }

    return newBal;
  } catch (err) {
    console.error('syncBalanceToSiteWallet error:', err);
    return null;
  }
}

/**
 * Synchronizes deposit rejection from the MFS Gateway into the host KV store:
 * 1. Updates matching DepositRequest status to 'rejected'
 * 2. Clears the submitted transaction ID lock (so user can retry if typo)
 * 3. Emits deposit event
 */
export async function syncRejectToSiteWallet(
  userId: string,
  trxId: string,
  reason: string
) {
  try {
    const { kv } = await getStore();
    const cleanTrx = trxId.trim().toUpperCase();

    const mineKeys = await kv.lrange(`dep:u:${userId}`, -20);
    for (const reqId of mineKeys) {
      const raw = await kv.get(`dep:r:${reqId}`);
      if (!raw) continue;
      try {
        const req: DepositRequest = JSON.parse(raw);
        if (
          req.status === 'pending' &&
          req.trxId.trim().toUpperCase() === cleanTrx
        ) {
          req.status = 'rejected';
          req.credited = 0;
          req.reviewedAt = new Date().toISOString();
          req.note = reason;
          await kv.set(`dep:r:${reqId}`, JSON.stringify(req));
          await kv.set(`dep:rv:${reqId}`, 'rejected');
          // Release TrxID lock so player can resubmit
          await kv.del(`dep:trx:${req.method}:${cleanTrx}`);
          await track(kv, userId, req.username, 'deposit_rejected', `${req.method} ৳${req.amount} · ${reason}`);

          emitDepositEvent({
            action: 'deposit_reviewed',
            id: req.id,
            userId,
            username: req.username,
            amount: req.amount,
            status: 'rejected',
            credited: 0,
          });
        }
      } catch {
        // Ignore parse error
      }
    }
  } catch (err) {
    console.warn('syncRejectToSiteWallet error:', err);
  }
}
