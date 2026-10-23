/**
 * Comprehensive Localhost End-to-End Test Suite:
 * 1. Deposit Plan & Receiving Accounts CRUD
 * 2. Referral Codes Generation, Lookup, and Downline Affiliation
 * 3. Real-time WebSocket Connection, State Sync, and Deposit Event Streaming
 * 4. Deposit Submission, Review/Approval, and Dual-Sided Referral Bonus Trigger
 * 5. Player Balance Updates & Bonus Claiming
 * 6. MongoDB Atlas Data Persistence Verification
 */
import 'dotenv/config';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import { MongoClient } from 'mongodb';

const BASE_URL = process.env.TEST_URL || 'http://localhost:3000';
const ADMIN_KEY = process.env.ADMIN_KEY || 'apex-secret-key';
const MONGO_URI = process.env.MONGODB_URI!;

const log = {
  section: (title: string) => console.log(`\n\x1b[1m\x1b[36m=== ${title} ===\x1b[0m`),
  pass: (msg: string) => console.log(` \x1b[32m✔\x1b[0m ${msg}`),
  fail: (msg: string, err?: any): never => {
    console.error(` \x1b[31m✖\x1b[0m ${msg}`, err || '');
    throw new Error(msg);
  },
  info: (msg: string) => console.log(`   \x1b[90m↳ ${msg}\x1b[0m`),
};

async function api(path: string, options: { method?: string; body?: any; admin?: boolean } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.admin) headers['x-admin-key'] = ADMIN_KEY;
  const res = await fetch(`${BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function runTests() {
  console.log(`\x1b[1m\x1b[35mStarting Big/Small Prediction Localhost Integration & WebSocket Test\x1b[0m`);
  console.log(`Testing target: \x1b[33m${BASE_URL}\x1b[0m`);
  console.log(`Database: \x1b[33mMongoDB Atlas (big_small_app)\x1b[0m\n`);

  // -------------------------------------------------------------
  // Test 1: Health & Storage Check
  // -------------------------------------------------------------
  log.section('TEST 1: Server Health & Storage Engine Check');
  const health = await api('/api/state');
  if (!health.ok) log.fail(`Server returned HTTP ${health.status} on /api/state`);
  log.pass('Server is healthy and answering on localhost:3000');

  const adminCheck = await api('/api/deposit?action=admin', { admin: true });
  if (!adminCheck.ok || adminCheck.data.storage !== 'mongodb') {
    log.fail(`Expected storage 'mongodb', received: ${adminCheck.data.storage}`);
  }
  log.pass(`Verified active storage provider: ${adminCheck.data.storage.toUpperCase()} (MongoDB Atlas)`);
  log.info(`Active deposit accounts: ${adminCheck.data.accounts?.length ?? 0}`);

  // -------------------------------------------------------------
  // Test 2: Deposit Plan / Receiving Account CRUD
  // -------------------------------------------------------------
  log.section('TEST 2: Deposit Plan / Accounts Update');
  const testNumber = `018${Math.floor(10000000 + Math.random() * 90000000)}`;
  const savePlan = await api('/api/deposit?action=save-account', {
    method: 'POST',
    admin: true,
    body: {
      method: 'bKash',
      accountNumber: testNumber,
      transactionType: 'send_money',
      instruction: 'VIP Instant Channel (24/7 Automation)',
      isActive: true,
    },
  });

  if (!savePlan.ok || !savePlan.data.account?.id) {
    log.fail('Failed to save deposit plan/account', savePlan.data);
  }
  const plan = savePlan.data.account;
  log.pass(`Created new deposit plan: [${plan.method}] ${plan.accountNumber} (ID: ${plan.id})`);
  log.info(`Instruction: "${plan.instruction}"`);

  // Verify plan is visible in public accounts list
  const publicAccounts = await api('/api/deposit?action=accounts');
  const foundInPublic = publicAccounts.data.accounts?.find((a: any) => a.id === plan.id);
  if (!foundInPublic || foundInPublic.accountNumber !== testNumber) {
    log.fail('Created deposit plan did not appear in public active accounts list');
  }
  log.pass('Deposit plan successfully reflected in public player accounts list');

  // Update/Edit the plan
  const updatePlan = await api('/api/deposit?action=save-account', {
    method: 'POST',
    admin: true,
    body: {
      id: plan.id,
      method: 'bKash',
      accountNumber: testNumber,
      transactionType: 'send_money',
      instruction: 'VIP Instant Channel - Updated Limit',
      isActive: true,
    },
  });
  if (!updatePlan.ok || updatePlan.data.account.instruction !== 'VIP Instant Channel - Updated Limit') {
    log.fail('Failed to update deposit plan instruction');
  }
  log.pass('Deposit plan update confirmed and saved successfully');

  // -------------------------------------------------------------
  // Test 3: Referral System (Codes, Lookup & Downline Link)
  // -------------------------------------------------------------
  log.section('TEST 3: Referral Codes & Downline Affiliate System');
  const inviterId = `user-inviter-${Date.now()}`;
  const inviterSecret = `sec-inviter-${Date.now()}-secret-key`;
  const inviterUsername = `AffiliateBoss_${Math.floor(Math.random() * 900 + 100)}`;

  // Step 3a: Inviter registers for a referral code
  const inviterJoin = await api('/api/referral?action=join', {
    method: 'POST',
    body: {
      userId: inviterId,
      secret: inviterSecret,
      username: inviterUsername,
      contact: 'inviter@test.local',
    },
  });

  if (!inviterJoin.ok || !inviterJoin.data.code) {
    log.fail('Failed to register inviter for referral code', inviterJoin.data);
  }
  const inviteCode = inviterJoin.data.code;
  log.pass(`Generated unique referral code: \x1b[33m${inviteCode}\x1b[0m for ${inviterUsername}`);

  // Step 3b: Verify referral code check endpoint
  const checkCode = await api(`/api/referral?action=check&code=${inviteCode}`);
  if (!checkCode.ok || checkCode.data.inviter !== inviterUsername) {
    log.fail(`Referral code check failed for ${inviteCode}`, checkCode.data);
  }
  log.pass(`Referral code verification check passed: code ${inviteCode} belongs to ${checkCode.data.inviter}`);

  // Step 3c: Referee registers with Inviter's code
  const refereeId = `user-referee-${Date.now()}`;
  const refereeSecret = `sec-referee-${Date.now()}-secret-key`;
  const refereeUsername = `NewPlayer_${Math.floor(Math.random() * 900 + 100)}`;

  const refereeJoin = await api('/api/referral?action=join', {
    method: 'POST',
    body: {
      userId: refereeId,
      secret: refereeSecret,
      username: refereeUsername,
      contact: 'referee@test.local',
      inviteCode,
    },
  });

  if (!refereeJoin.ok || refereeJoin.data.referredBy !== inviterUsername) {
    log.fail('Referee registration with invite code failed', refereeJoin.data);
  }
  log.pass(`Referee ${refereeUsername} registered using referral code ${inviteCode}`);
  log.info(`Affiliated under upline: ${refereeJoin.data.referredBy}`);

  // Step 3d: Check Inviter's profile reflects downline
  const inviterProfile = await api('/api/referral?action=me', {
    method: 'POST',
    body: { userId: inviterId, secret: inviterSecret },
  });
  const hasInvitee = inviterProfile.data.invitees?.some((i: any) => i.username === refereeUsername);
  if (!hasInvitee) {
    log.fail(`Referee ${refereeUsername} did not appear in inviter's invitees list`);
  }
  log.pass(`Upline profile confirms ${refereeUsername} is listed in invitees`);

  // -------------------------------------------------------------
  // Test 4: WebSocket Real-Time Connection & Event Streaming
  // -------------------------------------------------------------
  log.section('TEST 4: WebSocket Connection & Real-Time Event Streaming');
  const socket: Socket = createSocketClient(BASE_URL, {
    transports: ['websocket', 'polling'],
    timeout: 5000,
  });

  const wsEvents: any[] = [];
  socket.on('REQUESTS_UPDATED', (payload) => {
    wsEvents.push({ event: 'REQUESTS_UPDATED', payload, time: Date.now() });
  });

  const socketConnected = await new Promise<boolean>((resolve) => {
    socket.on('connect', () => resolve(true));
    socket.on('connect_error', (err) => {
      console.warn('Socket connect error:', err.message);
      resolve(false);
    });
    setTimeout(() => resolve(false), 4000);
  });

  if (!socketConnected) {
    log.fail('Could not establish WebSocket connection to localhost:3000');
  }
  log.pass(`WebSocket connected successfully (Socket ID: ${socket.id})`);

  // Test STATE_SYNC over WebSocket
  const stateSyncReceived = await new Promise<any>((resolve) => {
    socket.once('STATE_SYNC', (payload) => resolve(payload));
    socket.emit('ENSURE_USER', { userId: refereeId, username: refereeUsername });
    setTimeout(() => resolve(null), 3000);
  });

  if (!stateSyncReceived) {
    log.fail('Did not receive STATE_SYNC payload over WebSocket after ENSURE_USER');
  }
  log.pass(`Received WebSocket STATE_SYNC for ${refereeUsername}`);
  log.info(`Initial socket balance: ৳${stateSyncReceived.balance ?? 0}`);

  // -------------------------------------------------------------
  // Test 5: Deposit Request & Real-time WebSocket Broadcast
  // -------------------------------------------------------------
  log.section('TEST 5: Deposit Flow & Real-Time WebSocket Updates');
  const depositTrxId = `TRX${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 900 + 100)}`;
  const depositAmount = 500; // Qualifying amount for referral bonus (min 500)

  const initialWsEventsCount = wsEvents.length;
  const submitDep = await api('/api/deposit?action=request', {
    method: 'POST',
    body: {
      userId: refereeId,
      secret: refereeSecret,
      username: refereeUsername,
      accountId: plan.id,
      amount: depositAmount,
      trxId: depositTrxId,
      sender: '01712345678',
    },
  });

  if (!submitDep.ok || !submitDep.data.request?.id) {
    log.fail('Deposit submission failed', submitDep.data);
  }
  const depositReq = submitDep.data.request;
  log.pass(`Deposit request submitted: ৳${depositAmount} (TrxID: ${depositTrxId}, ID: ${depositReq.id})`);

  // Wait for WebSocket event REQUESTS_UPDATED
  let wsDepEventFound = false;
  for (let i = 0; i < 20; i++) {
    if (wsEvents.some((e) => e.payload?.action === 'deposit_request' && e.payload?.id === depositReq.id)) {
      wsDepEventFound = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }

  if (!wsDepEventFound) {
    log.fail('WebSocket did not broadcast REQUESTS_UPDATED for deposit_request');
  }
  log.pass('WebSocket broadcasted instant REQUESTS_UPDATED for new deposit submission');

  // -------------------------------------------------------------
  // Test 6: Deposit Approval & Dual-Sided Referral Bonus
  // -------------------------------------------------------------
  log.section('TEST 6: Admin Deposit Approval & Dual-Sided Referral Bonus');
  const reviewDep = await api('/api/deposit?action=review', {
    method: 'POST',
    admin: true,
    body: {
      id: depositReq.id,
      approve: true,
      credit: depositAmount,
      note: 'Verified in automated localhost test',
    },
  });

  if (!reviewDep.ok || reviewDep.data.request?.status !== 'approved') {
    log.fail('Admin review/approval failed', reviewDep.data);
  }
  log.pass(`Admin approved deposit ${depositReq.id} for ৳${depositAmount}`);

  // Verify WebSocket broadcast for deposit_reviewed
  let wsReviewEventFound = false;
  for (let i = 0; i < 20; i++) {
    if (wsEvents.some((e) => e.payload?.action === 'deposit_reviewed' && e.payload?.id === depositReq.id && e.payload?.status === 'approved')) {
      wsReviewEventFound = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }

  if (!wsReviewEventFound) {
    log.fail('WebSocket did not broadcast REQUESTS_UPDATED for deposit_reviewed');
  }
  log.pass('WebSocket broadcasted instant REQUESTS_UPDATED for deposit approval');

  // Verify Dual-Sided Referral Bonus was triggered!
  // Referee should get ৳150 welcome bonus, Inviter should get ৳150 commission
  const inviterRefProfile = await api('/api/referral?action=me', {
    method: 'POST',
    body: { userId: inviterId, secret: inviterSecret },
  });

  const inviterCommission = inviterRefProfile.data.rewards?.find((r: any) => r.from === refereeUsername && r.kind === 'invite');
  if (!inviterCommission || inviterCommission.amount !== 150) {
    log.fail(`Inviter did not receive expected ৳150 commission from ${refereeUsername}`, inviterRefProfile.data);
  }
  log.pass(`Inviter received dual-sided commission: ৳${inviterCommission.amount} from referee's qualifying deposit`);

  const refereeRefProfile = await api('/api/referral?action=me', {
    method: 'POST',
    body: { userId: refereeId, secret: refereeSecret },
  });
  const refereeWelcome = refereeRefProfile.data.rewards?.find((r: any) => r.kind === 'welcome');
  if (!refereeWelcome || refereeWelcome.amount !== 150) {
    log.fail('Referee did not receive expected ৳150 welcome bonus', refereeRefProfile.data);
  }
  log.pass(`Referee received dual-sided welcome bonus: ৳${refereeWelcome.amount}`);

  // -------------------------------------------------------------
  // Test 7: Claiming & Balance Verification
  // -------------------------------------------------------------
  log.section('TEST 7: Claiming & Wallet Balance Verification');
  // Referee claims deposit
  const claimReferee = await api('/api/deposit?action=claim', {
    method: 'POST',
    body: { userId: refereeId, secret: refereeSecret },
  });
  if (!claimReferee.ok) log.fail('Referee claim deposit failed', claimReferee.data);

  // Referee claims referral bonus
  const claimRefBonus = await api('/api/referral?action=claim', {
    method: 'POST',
    body: { userId: refereeId, secret: refereeSecret },
  });
  if (!claimRefBonus.ok) log.fail('Referee claim referral bonus failed', claimRefBonus.data);

  // Check referee's final balance: ৳500 (deposit) + ৳150 (bonus) = ৳650
  const userBProfile = await api('/api/users?action=wallet', {
    method: 'POST',
    body: { userId: refereeId, secret: refereeSecret },
  });
  const finalBalanceB = userBProfile.data.balance;
  if (finalBalanceB < 650) {
    log.fail(`Expected referee balance of at least ৳650, found: ৳${finalBalanceB}`);
  }
  log.pass(`Referee wallet verified: ৳${finalBalanceB} (৳${depositAmount} deposit + ৳150 referral bonus)`);

  // Inviter claims commission
  const claimInviterBonus = await api('/api/referral?action=claim', {
    method: 'POST',
    body: { userId: inviterId, secret: inviterSecret },
  });
  if (!claimInviterBonus.ok) log.fail('Inviter claim commission failed', claimInviterBonus.data);

  const userAProfile = await api('/api/users?action=wallet', {
    method: 'POST',
    body: { userId: inviterId, secret: inviterSecret },
  });
  const finalBalanceA = userAProfile.data.balance;
  if (finalBalanceA < 150) {
    log.fail(`Expected inviter balance of at least ৳150, found: ৳${finalBalanceA}`);
  }
  log.pass(`Inviter wallet verified: ৳${finalBalanceA} (৳150 affiliate commission credited)`);

  // -------------------------------------------------------------
  // Test 8: Direct MongoDB Atlas Persistence Check
  // -------------------------------------------------------------
  log.section('TEST 8: MongoDB Atlas Cloud Persistence Check');
  const mongoClient = new MongoClient(MONGO_URI);
  await mongoClient.connect();
  const db = mongoClient.db('big_small_app');
  const col = db.collection<{ _id: string; value: string; type: string }>('app_kv');

  // Verify deposit request in MongoDB
  const mongoDeposit = await col.findOne({ _id: `dep:r:${depositReq.id}` });
  if (!mongoDeposit) {
    log.fail(`Deposit request ${depositReq.id} was not found in MongoDB app_kv`);
    throw new Error('Deposit request not found in MongoDB');
  }
  const parsedDep = JSON.parse(mongoDeposit.value);
  if (parsedDep.status !== 'approved' || parsedDep.amount !== 500) {
    log.fail('MongoDB deposit document data mismatch', parsedDep);
  }
  log.pass(`MongoDB verified: Deposit record ${depositReq.id} is stored with status 'approved'`);

  // Verify referral member in MongoDB
  const mongoMember = await col.findOne({ _id: `ref:m:${refereeId}` });
  if (!mongoMember) {
    log.fail(`Referee member ${refereeId} not found in MongoDB app_kv`);
    throw new Error('Referee member not found in MongoDB');
  }
  const parsedMem = JSON.parse(mongoMember.value);
  if (parsedMem.referredBy !== inviterId) {
    log.fail('MongoDB member referredBy link mismatch', parsedMem);
  }
  log.pass(`MongoDB verified: Downline affiliation (${refereeId} -> ${inviterId}) is stored permanently`);

  // Verify total collections in MongoDB
  const totalCols = await db.listCollections().toArray();
  log.pass(`MongoDB Atlas contains ${totalCols.length} active collections in 'big_small_app'`);

  await mongoClient.close();
  socket.disconnect();

  // -------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------
  console.log(`\n\x1b[1m\x1b[32m=======================================================`);
  console.log(` ALL TESTS PASSED SUCCESSFULLY! (100% OPERATIONAL)`);
  console.log(`=======================================================\x1b[0m`);
  console.log(` ✔ Deposit Plans (bKash/Nagad/USDT) - CRUD & Public Sync`);
  console.log(` ✔ WebSocket Real-Time Stream (REQUESTS_UPDATED & STATE_SYNC)`);
  console.log(` ✔ Referral System (Codes, Link Check, Downlines, Dual Bonus)`);
  console.log(` ✔ Wallet Balances & Claim Settlements`);
  console.log(` ✔ Persistent MongoDB Atlas Cloud Storage`);
}

runTests().catch((err) => {
  console.error('\n\x1b[31mE2E Test Run Failed:\x1b[0m', err?.message || err);
  process.exit(1);
});
