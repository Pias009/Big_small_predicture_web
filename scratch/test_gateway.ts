import crypto from 'crypto';
import { prisma } from '../src/lib/prisma.js';
import {
  initPairDevice,
  confirmPairDevice,
  processHeartbeat,
  getActiveChannelForUser,
  getSimPoolAnalytics,
} from '../src/gateway/service.js';
import {
  reconcileIncomingSms,
  reconcileUserClaim,
  manualMatchTransaction,
  rejectUserDeposit,
} from '../src/gateway/reconciliation.js';
import { computeHmacSignature } from '../src/gateway/hmac.js';

async function runGatewayTests() {
  console.log('=== STARTING MFS SMS GATEWAY TESTS ===\n');

  // Test 1: Initialize Pairing
  console.log('1. Testing initPairDevice...');
  const pairInit = await initPairDevice(
    {
      deviceName: 'Samsung Galaxy A54 - Test Gateway',
      provider: 'BKASH',
      simSlot: 0,
      phoneNumber: '01711223344',
      channelType: 'PERSONAL',
      dailyLimit: 25000,
    },
    'http://localhost:3000'
  );
  console.log('✔ Pairing initialized. Token:', pairInit.pairingToken.slice(0, 12) + '...');
  console.log('✔ QR Data URL length:', pairInit.qrCodeDataUrl.length);

  // Test 2: Confirm Pairing
  console.log('\n2. Testing confirmPairDevice...');
  const pairResult = await confirmPairDevice({
    pairingToken: pairInit.pairingToken,
    deviceModel: 'Samsung SM-A546E',
    osVersion: 'Android 14',
  });
  console.log('✔ Device paired. Key:', pairResult.deviceKey);
  console.log('✔ Device Secret:', pairResult.deviceSecret.slice(0, 12) + '...');

  // Test 3: Device Heartbeat
  console.log('\n3. Testing processHeartbeat...');
  const hbResult = await processHeartbeat(pairResult.deviceKey, {
    batteryLevel: 94,
    isCharging: true,
    networkType: 'WIFI (High Speed)',
    simStates: [{ slot: 0, carrier: 'Grameenphone', phoneNumber: '01711223344' }],
  });
  console.log('✔ Heartbeat acknowledged:', hbResult.status);

  // Test 4: HMAC Calculation
  console.log('\n4. Testing HMAC signature helper...');
  const testPayload = { test: true };
  const ts = Date.now();
  const nonce = crypto.randomBytes(8).toString('hex');
  const signature = computeHmacSignature(pairResult.deviceSecret, testPayload, ts, nonce);
  console.log('✔ Signature generated:', signature.slice(0, 16) + '...');

  // Test 5: Inbound SMS (Case A: SMS arrives first -> UNCLAIMED)
  console.log('\n5. Testing Inbound SMS (Unclaimed first)...');
  const trx1 = `BK${Date.now().toString(36).toUpperCase()}X`;
  const smsResult1 = await reconcileIncomingSms(
    { id: pairResult.deviceId },
    {
      simSlot: 0,
      provider: 'BKASH',
      amount: 1500,
      trxId: trx1,
      senderNumber: '01799887766',
      rawMessage: `You have received Tk 1500.00 from 01799887766. Fee Tk 0.00. Balance Tk 35000.00. TrxID ${trx1}`,
      receivedAt: Date.now(),
    }
  );
  console.log('✔ Inbound SMS status:', smsResult1.status);
  if (smsResult1.status !== 'UNCLAIMED') throw new Error('Expected UNCLAIMED status');

  // Test 6: User Claim matching the already received SMS -> Instant MATCHED
  console.log('\n6. Testing User Claim against existing unclaimed SMS...');
  const claimResult1 = await reconcileUserClaim('test-user-1', {
    provider: 'BKASH',
    targetNumber: '01711223344',
    amount: 1500,
    trxId: trx1,
    senderNumber: '01799887766',
  });
  console.log('✔ User claim result:', claimResult1.status, claimResult1.message);
  if (claimResult1.status !== 'CLAIMED') throw new Error('Expected CLAIMED status for matching SMS');

  // Verify user balance incremented
  const user1 = await prisma.user.findUnique({ where: { id: 'test-user-1' } });
  console.log('✔ User balance after match:', user1?.balance);
  if ((user1?.balance ?? 0) < 1500) throw new Error('Balance was not incremented');

  // Test 7: Duplicate TrxID prevention (Anti Double-Spending)
  console.log('\n7. Testing Double-Spending / Duplicate TrxID prevention...');
  const duplicateSms = await reconcileIncomingSms(
    { id: pairResult.deviceId },
    {
      simSlot: 0,
      provider: 'BKASH',
      amount: 1500,
      trxId: trx1,
      senderNumber: '01799887766',
      rawMessage: 'Duplicate attempt',
      receivedAt: Date.now(),
    }
  );
  console.log('✔ Duplicate SMS rejected with:', duplicateSms.status);
  if (duplicateSms.status !== 'DUPLICATE_ACKNOWLEDGED') throw new Error('Double spending was not blocked');

  // Test 8: Case B: User submits claim first (WAITING_FOR_SMS), then SMS arrives -> Auto Match
  console.log('\n8. Testing User Claim first, then SMS arrival...');
  const trx2 = `NG${Date.now().toString(36).toUpperCase()}Y`;
  const claimResult2 = await reconcileUserClaim('test-user-2', {
    provider: 'BKASH',
    targetNumber: '01711223344',
    amount: 2500,
    trxId: trx2,
    senderNumber: '01811223344',
  });
  console.log('✔ User claim registered in state:', claimResult2.status);
  if (claimResult2.status !== 'WAITING_FOR_SMS') throw new Error('Expected WAITING_FOR_SMS');

  const smsResult2 = await reconcileIncomingSms(
    { id: pairResult.deviceId },
    {
      simSlot: 0,
      provider: 'BKASH',
      amount: 2500,
      trxId: trx2,
      senderNumber: '01811223344',
      rawMessage: `You have received Tk 2500.00 from 01811223344. TrxID ${trx2}`,
      receivedAt: Date.now(),
    }
  );
  console.log('✔ SMS arrived, reconciled state:', smsResult2.status);
  if (smsResult2.status !== 'CLAIMED') throw new Error('Expected auto match CLAIMED');

  const user2 = await prisma.user.findUnique({ where: { id: 'test-user-2' } });
  console.log('✔ User 2 balance after match:', user2?.balance);

  // Test 9: Case C: Manual Force Match
  console.log('\n9. Testing Manual Force Match...');
  const trx3Sms = `TX${Date.now().toString(36).toUpperCase()}Z`;
  const trx3TypoClaim = trx3Sms + '_TYPO';

  // SMS arrives
  const smsResult3 = await reconcileIncomingSms(
    { id: pairResult.deviceId },
    {
      simSlot: 0,
      provider: 'BKASH',
      amount: 500,
      trxId: trx3Sms,
      senderNumber: '01911223344',
      rawMessage: `You have received Tk 500.00 from 01911223344. TrxID ${trx3Sms}`,
      receivedAt: Date.now(),
    }
  );

  // User submits with typo
  const claimResult3 = await reconcileUserClaim('test-user-3', {
    provider: 'BKASH',
    targetNumber: '01711223344',
    amount: 500,
    trxId: trx3TypoClaim,
    senderNumber: '01911223344',
  });

  // Admin executes manual match
  const manualMatchResult = await manualMatchTransaction(
    {
      smsTransactionId: smsResult3.smsId!,
      userDepositId: claimResult3.depositId!,
      adminNote: 'User made typo adding _TYPO to TrxID. Verified and approved.',
    },
    'SuperAdmin'
  );
  console.log('✔ Manual match executed:', manualMatchResult.success, 'Credited:', manualMatchResult.creditedAmount);

  // Test 10: SIM Pool Analytics
  console.log('\n10. Testing SIM Pool Analytics...');
  const analytics = await getSimPoolAnalytics();
  console.log('✔ Pool items count:', analytics.items.length);
  console.log('✔ Reset in seconds (BST):', analytics.resetInSeconds);
  console.log('✔ Total daily volume on SIM 1:', analytics.items[0]?.dailyReceived);

  // Test 11: Active Channel Load Balancer
  console.log('\n11. Testing getActiveChannelForUser...');
  const activeChannel = await getActiveChannelForUser('BKASH');
  console.log('✔ Active channel assigned:', activeChannel.phoneNumber, `(${activeChannel.provider})`);

  console.log('\n========================================');
  console.log('🎉 ALL 11 GATEWAY TESTS PASSED PERFECTLY!');
  console.log('========================================');
}

runGatewayTests()
  .catch((err) => {
    console.error('❌ Test failed with error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
