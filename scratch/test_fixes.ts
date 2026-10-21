import { prisma } from '../src/lib/prisma.js';
import { getStore } from '../api/_store.js';
import { handleDeposit } from '../api/deposit.js';
import { reconcileIncomingSms, reconcileUserClaim, rejectUserDeposit } from '../src/gateway/reconciliation.js';
import assert from 'assert';

async function runFixVerification() {
  console.log('=== STARTING TARGETED BUG FIX VERIFICATION ===\n');

  const { kv } = await getStore();
  const testUserId = `user-fix-${Date.now()}`;
  const otherUserId = `user-other-${Date.now()}`;
  const testTrx = `TRXFIX${Date.now().toString().slice(-6)}`;

  // 1. Create a device and channel for test
  const device = await prisma.adminDevice.create({
    data: {
      name: 'Fix Test Phone',
      deviceKey: `DEV-FIX-${Date.now()}`,
      deviceSecretHash: 'dummy',
      isActive: true,
    },
  });

  const channel = await txOrPrisma(prisma, async (p) => {
    return await p.paymentChannel.create({
      data: {
        deviceId: device.id,
        simSlot: 1,
        phoneNumber: '01700998877',
        provider: 'BKASH',
        channelType: 'PERSONAL',
        dailyLimit: 25000,
        dailyReceived: 0,
        dailyTxCount: 0,
        isActive: true,
      },
    });
  });

  // 2. Test Cross-user claim hijacking prevention
  console.log('1. Testing Cross-User Claim Hijacking Prevention...');
  const claim1 = await reconcileUserClaim(testUserId, {
    provider: 'BKASH',
    targetNumber: '01700998877',
    amount: 500,
    trxId: testTrx,
    senderNumber: '01711112222',
    userId: testUserId,
  });
  assert.strictEqual(claim1.status, 'WAITING_FOR_SMS');
  console.log('✔ User 1 submitted claim in WAITING_FOR_SMS status');

  // Attempt hijacking by User 2
  let hijackBlocked = false;
  try {
    await reconcileUserClaim(otherUserId, {
      provider: 'BKASH',
      targetNumber: '01700998877',
      amount: 500,
      trxId: testTrx,
      senderNumber: '01711112222',
      userId: otherUserId,
    });
  } catch (err: any) {
    if (err.message.includes('claimed by another user')) {
      hijackBlocked = true;
    }
  }
  assert.strictEqual(hijackBlocked, true, 'User 2 should be blocked from claiming User 1 TrxID');
  console.log('✔ Cross-user hijacking successfully rejected!');

  // 3. Test Admin Reject and KV sync
  console.log('\n2. Testing Admin Reject & Site Wallet Sync...');
  const rejectRes = await rejectUserDeposit(claim1.depositId!, 'Invalid TrxID');
  assert.strictEqual(rejectRes.success, true);

  const updatedDeposit = await prisma.userDeposit.findUnique({
    where: { id: claim1.depositId! },
  });
  assert.strictEqual(updatedDeposit?.status, 'REJECTED');
  console.log('✔ Deposit status updated to REJECTED in Prisma');

  // Verify re-claiming a rejected deposit throws error
  let rejectedBlocked = false;
  try {
    await reconcileUserClaim(testUserId, {
      provider: 'BKASH',
      targetNumber: '01700998877',
      amount: 500,
      trxId: testTrx,
      senderNumber: '01711112222',
      userId: testUserId,
    });
  } catch (err: any) {
    if (err.message.includes('previously reviewed and rejected')) {
      rejectedBlocked = true;
    }
  }
  assert.strictEqual(rejectedBlocked, true, 'Re-claiming rejected deposit blocked');
  console.log('✔ Rejected deposit protected against re-submission spam');

  // 4. Test Immediate SMS Match & Pending Claim Pool (`dep:p:${userId}`)
  console.log('\n3. Testing Immediate SMS Match & Pending Claim Pool...');
  const matchTrx = `TRXMATCH${Date.now().toString().slice(-6)}`;
  // SMS arrives first
  await reconcileIncomingSms(device, {
    simSlot: 1,
    provider: 'BKASH',
    trxId: matchTrx,
    amount: 1200,
    senderNumber: '01722334455',
    rawMessage: `You have received Tk 1,200.00 from 01722334455. TrxID ${matchTrx}`,
    receivedAt: Date.now(),
  });

  // User submits claim
  const matchClaim = await reconcileUserClaim(testUserId, {
    provider: 'BKASH',
    targetNumber: '01700998877',
    amount: 1200,
    trxId: matchTrx,
    senderNumber: '01722334455',
    userId: testUserId,
  });
  assert.strictEqual(matchClaim.status, 'CLAIMED');

  // Check pending claim pool in KV
  const pendingTaka = Number(await kv.get(`dep:p:${testUserId}`)) || 0;
  assert(pendingTaka >= 1200, `Expected pending pool >= 1200, got ${pendingTaka}`);
  console.log(`✔ User pending claim pool properly incremented to: ৳${pendingTaka}`);

  console.log('\n===============================================');
  console.log('🎉 ALL TARGETED FIX VERIFICATIONS PASSED!');
  console.log('===============================================');
}

async function txOrPrisma<T>(p: typeof prisma, fn: (tx: any) => Promise<T>): Promise<T> {
  return await fn(p);
}

runFixVerification().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
