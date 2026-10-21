import crypto from 'crypto';
import assert from 'assert';

const BASE_URL = 'http://localhost:3001';
const ADMIN_KEY = 'apex-secret-key';

function computeHmac(secret: string, bodyObj: any, timestamp: string, nonce: string): string {
  const payload = JSON.stringify(bodyObj) + timestamp + nonce;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

async function runMobileAppConnectionTest() {
  console.log('====================================================');
  console.log('📱 TESTING MOBILE APP CONNECTION API (END-TO-END)   ');
  console.log('====================================================\n');

  // STEP 1: Admin generates Pairing Token & QR Code for the phone
  console.log('Step 1: Admin generates Pairing Token & QR Code...');
  const initPairRes = await fetch(`${BASE_URL}/api/admin/gateway/devices/init-pair`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-key': ADMIN_KEY,
    },
    body: JSON.stringify({
      deviceName: 'Mobile App Device 01',
      simSlot: 1,
      phoneNumber: '01719876543',
      provider: 'BKASH',
      channelType: 'PERSONAL',
      dailyLimit: 50000,
    }),
  });

  assert.strictEqual(initPairRes.status, 200, `Init pair failed: ${initPairRes.status}`);
  const initPairData = await initPairRes.json();
  const pairingToken = initPairData.pairingToken;
  console.log(`✔ Pairing QR/Token generated successfully: ${pairingToken.slice(0, 16)}...`);
  console.log(`✔ QR Code Data URL length: ${initPairData.qrCodeDataUrl.length} chars\n`);

  // STEP 2: Mobile App connects and confirms pairing
  console.log('Step 2: Mobile App calls POST /api/v1/gateway/pair-confirm...');
  const pairConfirmRes = await fetch(`${BASE_URL}/api/v1/gateway/pair-confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairingToken,
      deviceModel: 'Samsung Galaxy A54 5G',
      osVersion: 'Android 14 (OneUI 6.0)',
    }),
  });

  assert.strictEqual(pairConfirmRes.status, 200, `Pair confirm failed: ${pairConfirmRes.status}`);
  const pairConfirmData = await pairConfirmRes.json();
  const { deviceKey, deviceSecret } = pairConfirmData;
  console.log(`✔ Mobile App Paired Successfully!`);
  console.log(`   Device Key:    ${deviceKey}`);
  console.log(`   Device Secret: ${deviceSecret.slice(0, 16)}...`);
  assert(deviceKey && deviceSecret, 'Missing device credentials');

  // STEP 3: Mobile App sends Heartbeat with HMAC-SHA256 authentication
  console.log('\nStep 3: Mobile App sends Heartbeat via POST /api/v1/gateway/heartbeat...');
  const hbBody = {
    batteryLevel: 92,
    isCharging: true,
    networkType: 'WiFi (5GHz Fiber)',
    simStates: [
      {
        simSlot: 1,
        provider: 'BKASH',
        phoneNumber: '01719876543',
        signalLevel: 4,
        state: 'READY',
      },
    ],
  };

  const hbTimestamp = Date.now().toString();
  const hbNonce = crypto.randomUUID();
  const hbSignature = computeHmac(deviceSecret, hbBody, hbTimestamp, hbNonce);

  const hbRes = await fetch(`${BASE_URL}/api/v1/gateway/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Key': deviceKey,
      'X-Timestamp': hbTimestamp,
      'X-Nonce': hbNonce,
      'X-Signature': hbSignature,
    },
    body: JSON.stringify(hbBody),
  });

  const hbData = await hbRes.json();
  if (hbRes.status !== 200) {
    console.error('Heartbeat error details:', JSON.stringify(hbData, null, 2));
  }
  assert.strictEqual(hbRes.status, 200, `Heartbeat failed: ${hbRes.status}`);
  console.log(`✔ Heartbeat acknowledged: ${JSON.stringify(hbData)}`);

  // STEP 4: Mobile App forwards an intercepted carrier SMS to the server
  console.log('\nStep 4: Mobile App forwards carrier SMS via POST /api/v1/gateway/sync-sms...');
  const testTrxId = `BKT${Date.now().toString(36).toUpperCase()}`;
  const smsBody = {
    simSlot: 1,
    provider: 'BKASH',
    trxId: testTrxId,
    amount: 1750,
    senderNumber: '01912345678',
    rawMessage: `You have received Tk 1,750.00 from 01912345678. Fee Tk 0.00. Balance Tk 48,250.00. TrxID ${testTrxId} at 21/10/2026 11:15`,
    receivedAt: Date.now(),
  };

  const smsTimestamp = Date.now().toString();
  const smsNonce = crypto.randomUUID();
  const smsSignature = computeHmac(deviceSecret, smsBody, smsTimestamp, smsNonce);

  const smsRes = await fetch(`${BASE_URL}/api/v1/gateway/sync-sms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Key': deviceKey,
      'X-Timestamp': smsTimestamp,
      'X-Nonce': smsNonce,
      'X-Signature': smsSignature,
    },
    body: JSON.stringify(smsBody),
  });

  assert.strictEqual(smsRes.status, 200, `Sync SMS failed: ${smsRes.status}`);
  const smsData = await smsRes.json();
  console.log(`✔ SMS accepted by Gateway:`);
  console.log(`   Status:  ${smsData.reconciliationStatus}`);
  console.log(`   Message: ${smsData.message}`);

  // STEP 5: Website Player submits claim with this TrxID
  console.log('\nStep 5: Player submits matching claim on website...');
  const claimRes = await fetch(`${BASE_URL}/api/v1/deposits/submit-claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: 'BKASH',
      targetNumber: '01719876543',
      amount: 1750,
      trxId: testTrxId,
      senderNumber: '01912345678',
      userId: 'user-app-test-1',
    }),
  });

  assert.strictEqual(claimRes.status, 200, `Claim submission failed: ${claimRes.status}`);
  const claimData = await claimRes.json();
  console.log(`✔ Instant Auto-Match Reconciled!`);
  console.log(`   Status:  ${claimData.status}`);
  console.log(`   Message: ${claimData.message}`);

  // STEP 6: Security Verification - Nonce Replay Protection
  console.log('\nStep 6: Security Check - Testing Nonce Replay Protection...');
  const replayRes = await fetch(`${BASE_URL}/api/v1/gateway/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Key': deviceKey,
      'X-Timestamp': hbTimestamp,
      'X-Nonce': hbNonce, // Reusing previous nonce
      'X-Signature': hbSignature,
    },
    body: JSON.stringify(hbBody),
  });
  assert.strictEqual(replayRes.status, 401, 'Replayed request must be rejected with 401');
  const replayErr = await replayRes.json();
  console.log(`✔ Replay attack successfully rejected: "${replayErr.error}"`);

  // STEP 7: Security Verification - Tampered Signature Protection
  console.log('\nStep 7: Security Check - Testing Tampered Signature Protection...');
  const fakeSig = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
  const badSigRes = await fetch(`${BASE_URL}/api/v1/gateway/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Key': deviceKey,
      'X-Timestamp': Date.now().toString(),
      'X-Nonce': crypto.randomUUID(),
      'X-Signature': fakeSig,
    },
    body: JSON.stringify(hbBody),
  });
  assert.strictEqual(badSigRes.status, 401, 'Tampered signature must be rejected with 401');
  const badSigErr = await badSigRes.json();
  console.log(`✔ Tampered request successfully rejected: "${badSigErr.error}"`);

  // STEP 8: Security Verification - Clock Skew Limit (> 5 mins)
  console.log('\nStep 8: Security Check - Testing Clock Skew Limit (> 5 mins)...');
  const oldTimestamp = (Date.now() - 400_000).toString(); // ~6.6 mins ago
  const oldNonce = crypto.randomUUID();
  const oldSig = computeHmac(deviceSecret, hbBody, oldTimestamp, oldNonce);
  const skewRes = await fetch(`${BASE_URL}/api/v1/gateway/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Key': deviceKey,
      'X-Timestamp': oldTimestamp,
      'X-Nonce': oldNonce,
      'X-Signature': oldSig,
    },
    body: JSON.stringify(hbBody),
  });
  assert.strictEqual(skewRes.status, 401, 'Old timestamp must be rejected with 401');
  const skewErr = await skewRes.json();
  console.log(`✔ Clock skew successfully rejected: "${skewErr.error}"`);

  // STEP 9: Reverse Flow - Player Submits Claim First, Then Phone Syncs SMS
  console.log('\nStep 9: Testing Reverse Flow - Player Claims First, Then Mobile App Syncs SMS...');
  const reverseTrxId = `BKR${Date.now().toString(36).toUpperCase()}`;

  // User submits claim first
  const preClaimRes = await fetch(`${BASE_URL}/api/v1/deposits/submit-claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: 'BKASH',
      targetNumber: '01719876543',
      amount: 3500,
      trxId: reverseTrxId,
      senderNumber: '01899887766',
      userId: 'user-app-test-2',
    }),
  });
  assert.strictEqual(preClaimRes.status, 200);
  const preClaimData = await preClaimRes.json();
  assert.strictEqual(preClaimData.status, 'WAITING_FOR_SMS');
  console.log(`✔ User claim registered in state: WAITING_FOR_SMS`);

  // Phone arrives with matching SMS afterwards
  const lateSmsBody = {
    simSlot: 1,
    provider: 'BKASH',
    trxId: reverseTrxId,
    amount: 3500,
    senderNumber: '01899887766',
    rawMessage: `You have received Tk 3,500.00 from 01899887766. Fee Tk 0.00. Balance Tk 51,750.00. TrxID ${reverseTrxId} at 21/10/2026 11:20`,
    receivedAt: Date.now(),
  };
  const lateTimestamp = Date.now().toString();
  const lateNonce = crypto.randomUUID();
  const lateSignature = computeHmac(deviceSecret, lateSmsBody, lateTimestamp, lateNonce);

  const lateSmsRes = await fetch(`${BASE_URL}/api/v1/gateway/sync-sms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Key': deviceKey,
      'X-Timestamp': lateTimestamp,
      'X-Nonce': lateNonce,
      'X-Signature': lateSignature,
    },
    body: JSON.stringify(lateSmsBody),
  });
  assert.strictEqual(lateSmsRes.status, 200);
  const lateSmsData = await lateSmsRes.json();
  assert.strictEqual(lateSmsData.reconciliationStatus, 'CLAIMED');
  console.log(`✔ Inbound SMS matched waiting claim: status = CLAIMED, matchedDepositId = ${lateSmsData.matchedDepositId}`);

  console.log('\n====================================================');
  console.log('🎉 ALL MOBILE APP CONNECTION APIS TESTED & VERIFIED!');
  console.log('====================================================');
}

runMobileAppConnectionTest().catch((err) => {
  console.error('Mobile app connection test failed:', err);
  process.exit(1);
});
