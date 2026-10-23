/**
 * Mirror / Persistence layer for MFS Gateway data to MongoDB Atlas.
 * Ensures all devices, channels, SMS logs, user deposits, users, and audit logs
 * are securely and permanently stored in MongoDB.
 */
import { getMongoDb } from '../../api/_store.js';

export async function mongoSyncDevice(device: any): Promise<void> {
  try {
    const db = await getMongoDb();
    if (!db || !device?.id) return;
    const { channels, smsLogs, ...doc } = device;
    await db.collection('admin_devices').updateOne({ _id: doc.id }, { $set: doc }, { upsert: true });
  } catch (err: any) {
    console.warn('[mongoSync] Device sync warning:', err?.message);
  }
}

export async function mongoSyncChannel(channel: any): Promise<void> {
  try {
    const db = await getMongoDb();
    if (!db || !channel?.id) return;
    const { device, ...doc } = channel;
    await db.collection('payment_channels').updateOne({ _id: doc.id }, { $set: doc }, { upsert: true });
  } catch (err: any) {
    console.warn('[mongoSync] Channel sync warning:', err?.message);
  }
}

export async function mongoSyncSms(sms: any): Promise<void> {
  try {
    const db = await getMongoDb();
    if (!db || !sms?.id) return;
    const { device, matchedDeposit, ...doc } = sms;
    await db.collection('sms_transactions').updateOne({ _id: doc.id }, { $set: doc }, { upsert: true });
  } catch (err: any) {
    console.warn('[mongoSync] SMS sync warning:', err?.message);
  }
}

export async function mongoSyncDeposit(deposit: any): Promise<void> {
  try {
    const db = await getMongoDb();
    if (!db || !deposit?.id) return;
    const { matchedSms, ...doc } = deposit;
    await db.collection('user_deposits').updateOne({ _id: doc.id }, { $set: doc }, { upsert: true });
  } catch (err: any) {
    console.warn('[mongoSync] Deposit sync warning:', err?.message);
  }
}

export async function mongoSyncUser(user: any): Promise<void> {
  try {
    const db = await getMongoDb();
    if (!db || !user?.id) return;
    await db.collection('gateway_users').updateOne({ _id: user.id }, { $set: user }, { upsert: true });
  } catch (err: any) {
    console.warn('[mongoSync] User sync warning:', err?.message);
  }
}

export async function mongoSyncAudit(audit: any): Promise<void> {
  try {
    const db = await getMongoDb();
    if (!db || !audit?.id) return;
    await db.collection('admin_audit_logs').updateOne({ _id: audit.id }, { $set: audit }, { upsert: true });
  } catch (err: any) {
    console.warn('[mongoSync] Audit sync warning:', err?.message);
  }
}
