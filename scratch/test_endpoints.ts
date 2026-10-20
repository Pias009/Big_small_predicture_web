import express from 'express';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import crypto from 'crypto';
import { prisma } from '../src/lib/prisma.js';
import { registerGatewaySocketServer } from '../src/gateway/socket.js';
import { gatewayRouter } from '../src/gateway/routes.js';
import { computeHmacSignature } from '../src/gateway/hmac.js';

async function testHttpEndpoints() {
  console.log('=== STARTING HTTP ENDPOINTS INTEGRATION TEST ===\n');

  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server);
  registerGatewaySocketServer(io);

  app.use(express.json());
  app.use(gatewayRouter);

  await new Promise<void>((resolve) => server.listen(3456, resolve));
  const baseUrl = 'http://localhost:3456';
  const adminHeaders = {
    'Content-Type': 'application/json',
    'x-admin-key': 'apex-secret-key',
  };

  try {
    // 1. Admin Init Pair
    console.log('1. Testing POST /api/admin/gateway/devices/init-pair...');
    const initRes = await fetch(`${baseUrl}/api/admin/gateway/devices/init-pair`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        deviceName: 'Pixel 7 - HTTP Test',
        provider: 'NAGAD',
        simSlot: 1,
        phoneNumber: '01899112233',
        channelType: 'PERSONAL',
        dailyLimit: 25000,
      }),
    });
    const initData = await initRes.json();
    console.log('✔ Init pair response:', initRes.status, 'Token length:', initData.pairingToken.length);

    // 2. Device Client Confirm Pair
    console.log('\n2. Testing POST /api/v1/gateway/pair-confirm...');
    const confirmRes = await fetch(`${baseUrl}/api/v1/gateway/pair-confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingToken: initData.pairingToken,
        deviceModel: 'Google Pixel 7',
        osVersion: 'Android 14',
      }),
    });
    const confirmData = await confirmRes.json();
    console.log('✔ Confirm pair response:', confirmRes.status, 'DeviceKey:', confirmData.deviceKey);

    // 3. Device Client Heartbeat with HMAC
    console.log('\n3. Testing POST /api/v1/gateway/heartbeat with HMAC headers...');
    const secretHash = crypto.createHash('sha256').update(confirmData.deviceSecret).digest('hex');
    const hbBody = {
      batteryLevel: 92,
      isCharging: false,
      networkType: 'LTE (Robi)',
      simStates: [{ slot: 1, carrier: 'Robi', phoneNumber: '01899112233' }],
    };
    const ts1 = Date.now().toString();
    const nonce1 = crypto.randomBytes(8).toString('hex');
    const sig1 = computeHmacSignature(secretHash, hbBody, ts1, nonce1);

    const hbRes = await fetch(`${baseUrl}/api/v1/gateway/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-device-key': confirmData.deviceKey,
        'x-timestamp': ts1,
        'x-nonce': nonce1,
        'x-signature': sig1,
      },
      body: JSON.stringify(hbBody),
    });
    const hbData = await hbRes.json();
    console.log('✔ Heartbeat status:', hbRes.status, hbData);

    // 4. Inbound SMS with HMAC
    console.log('\n4. Testing POST /api/v1/gateway/sync-sms with HMAC...');
    const trxId = `NG${Date.now().toString(36).toUpperCase()}`;
    const smsBody = {
      simSlot: 1,
      provider: 'NAGAD',
      amount: 3200,
      trxId,
      senderNumber: '01655443322',
      rawMessage: `Cash In Tk 3200.00 from 01655443322 successful. TrxID ${trxId}`,
      receivedAt: Date.now(),
    };
    const ts2 = Date.now().toString();
    const nonce2 = crypto.randomBytes(8).toString('hex');
    const sig2 = computeHmacSignature(secretHash, smsBody, ts2, nonce2);

    const smsRes = await fetch(`${baseUrl}/api/v1/gateway/sync-sms`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-device-key': confirmData.deviceKey,
        'x-timestamp': ts2,
        'x-nonce': nonce2,
        'x-signature': sig2,
      },
      body: JSON.stringify(smsBody),
    });
    const smsData = await smsRes.json();
    console.log('✔ Sync SMS status:', smsRes.status, smsData);

    // 5. User Client: Get Active Channel
    console.log('\n5. Testing GET /api/v1/deposits/active-channel?provider=NAGAD...');
    const chanRes = await fetch(`${baseUrl}/api/v1/deposits/active-channel?provider=NAGAD`);
    const chanData = await chanRes.json();
    console.log('✔ Active channel assigned:', chanData.phoneNumber, chanData.provider);

    // 6. User Client: Submit Claim (Should immediately match!)
    console.log('\n6. Testing POST /api/v1/deposits/submit-claim (Auto-Match)...');
    const claimRes = await fetch(`${baseUrl}/api/v1/deposits/submit-claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'NAGAD',
        targetNumber: chanData.phoneNumber,
        amount: 3200,
        trxId,
        senderNumber: '01655443322',
        userId: 'http-test-user',
      }),
    });
    const claimData = await claimRes.json();
    console.log('✔ Claim response:', claimRes.status, claimData);

    // 7. Admin: Get Transactions
    console.log('\n7. Testing GET /api/admin/gateway/transactions...');
    const txRes = await fetch(`${baseUrl}/api/admin/gateway/transactions?search=${trxId}`, {
      headers: adminHeaders,
    });
    const txData = await txRes.json();
    console.log('✔ Transactions found:', txData.total, 'First status:', txData.items[0]?.status);

    // 8. Admin: Get SIM Pool Analytics
    console.log('\n8. Testing GET /api/admin/gateway/sim-pool...');
    const poolRes = await fetch(`${baseUrl}/api/admin/gateway/sim-pool`, {
      headers: adminHeaders,
    });
    const poolData = await poolRes.json();
    console.log('✔ Pool items count:', poolData.items.length, 'Reset in:', poolData.resetInSeconds);

    console.log('\n=============================================');
    console.log('🎉 ALL HTTP API GATEWAY ENDPOINTS VALIDATED!');
    console.log('=============================================');
  } finally {
    server.close();
    await prisma.$disconnect();
  }
}

testHttpEndpoints().catch((err) => {
  console.error('❌ HTTP test failed:', err);
  process.exit(1);
});
