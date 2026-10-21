import { z } from 'zod';

export const ProviderEnum = z.enum(['BKASH', 'NAGAD', 'ROCKET']);
export type ProviderType = z.infer<typeof ProviderEnum>;

export const ChannelTypeEnum = z.enum(['PERSONAL', 'PRI', 'AGENT']);
export type ChannelType = z.infer<typeof ChannelTypeEnum>;

export const InitPairDeviceSchema = z.object({
  deviceName: z.string().min(2).max(64),
  provider: ProviderEnum,
  simSlot: z.number().int().min(0).max(3).default(0),
  phoneNumber: z.string().regex(/^01[3-9]\d{8}$/, 'Must be a valid 11-digit Bangladeshi mobile number (e.g., 01712345678)'),
  channelType: ChannelTypeEnum.default('PERSONAL'),
  dailyLimit: z.number().positive().default(25000.0),
});
export type InitPairDeviceInput = z.infer<typeof InitPairDeviceSchema>;

export const PairConfirmSchema = z.object({
  pairingToken: z.string().min(10),
  deviceModel: z.string().max(100).optional().default('Android Device'),
  osVersion: z.string().max(50).optional().default('Android'),
});
export type PairConfirmInput = z.infer<typeof PairConfirmSchema>;

export const HeartbeatSimStateSchema = z
  .object({
    slot: z.number().int().min(0).max(3).optional(),
    simSlot: z.number().int().min(0).max(3).optional(),
    carrier: z.string().max(50).optional(),
    provider: z.string().max(50).optional(),
    phoneNumber: z.string().max(30).optional(),
    signalLevel: z.number().optional(),
    state: z.string().max(30).optional(),
  })
  .passthrough();

export const HeartbeatSchema = z.object({
  batteryLevel: z.number().min(0).max(100),
  isCharging: z.boolean(),
  networkType: z.string().max(100).default('WIFI'),
  simStates: z.array(HeartbeatSimStateSchema).optional().default([]),
});
export type HeartbeatInput = z.infer<typeof HeartbeatSchema>;

export const SyncSmsSchema = z.object({
  simSlot: z.number().int().min(0).max(3).default(0),
  provider: ProviderEnum,
  amount: z.number().positive(),
  trxId: z.string().min(4).max(64),
  senderNumber: z.string().min(6).max(30),
  rawMessage: z.string().min(5).max(2000),
  receivedAt: z.union([z.number(), z.string()]),
});
export type SyncSmsInput = z.infer<typeof SyncSmsSchema>;

export const ManualMatchSchema = z.object({
  smsTransactionId: z.string().min(1),
  userDepositId: z.string().min(1),
  adminNote: z.string().min(3).max(255),
});
export type ManualMatchInput = z.infer<typeof ManualMatchSchema>;

export const SubmitClaimSchema = z.object({
  provider: ProviderEnum,
  targetNumber: z.string().min(8).max(20),
  amount: z.number().positive(),
  trxId: z.string().min(4).max(32),
  senderNumber: z.string().min(6).max(20).optional(),
  userId: z.string().optional(),
});
export type SubmitClaimInput = z.infer<typeof SubmitClaimSchema>;

export const ToggleChannelSchema = z.object({
  channelId: z.string().min(1),
  isActive: z.boolean(),
});
export type ToggleChannelInput = z.infer<typeof ToggleChannelSchema>;

export const RejectDepositSchema = z.object({
  depositId: z.string().min(1),
  reason: z.string().min(3).max(255),
});
export type RejectDepositInput = z.infer<typeof RejectDepositSchema>;
