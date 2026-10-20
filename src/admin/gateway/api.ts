export interface AdminDeviceDto {
  id: string;
  name: string;
  deviceKey: string;
  deviceSecretHash: string;
  isActive: boolean;
  batteryLevel: number | null;
  isCharging: boolean;
  networkType: string | null;
  lastHeartbeat: string | null;
  diffSeconds: number;
  isOnline: boolean;
  channels: PaymentChannelDto[];
  totalSmsCount: number;
  createdAt: string;
}

export interface PaymentChannelDto {
  id: string;
  deviceId: string;
  simSlot: number;
  phoneNumber: string;
  provider: 'BKASH' | 'NAGAD' | 'ROCKET';
  channelType: 'PERSONAL' | 'PRI' | 'AGENT';
  dailyLimit: number;
  dailyReceived: number;
  dailyTxCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface SmsTransactionDto {
  id: string;
  deviceId: string;
  provider: 'BKASH' | 'NAGAD' | 'ROCKET';
  simSlot: number;
  trxId: string;
  amount: number;
  senderNumber: string;
  rawMessage: string;
  status: 'UNCLAIMED' | 'MATCHED' | 'FLAGGED';
  matchedDepositId: string | null;
  receivedAt: string;
  createdAt: string;
  device?: {
    name: string;
    deviceKey: string;
  };
  matchedDeposit?: UserDepositDto | null;
}

export interface UserDepositDto {
  id: string;
  userId: string;
  orderId?: string | null;
  provider: string;
  targetNumber: string;
  submittedTrxId: string;
  expectedAmount: number;
  senderNumber?: string | null;
  status: 'WAITING_FOR_SMS' | 'COMPLETED' | 'REJECTED';
  createdAt: string;
  expiresAt: string;
}

export interface SimPoolAnalyticsDto {
  items: Array<{
    channelId: string;
    phoneNumber: string;
    provider: 'BKASH' | 'NAGAD' | 'ROCKET';
    channelType: string;
    simSlot: number;
    deviceName: string;
    deviceKey: string;
    isActive: boolean;
    dailyLimit: number;
    dailyReceived: number;
    percentage: number;
    txCount: number;
    txMax: number;
  }>;
  resetInSeconds: number;
  resetTimeUtcString: string;
}

export interface AuditLogDto {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  adminNote: string | null;
  performedBy: string;
  createdAt: string;
}

const getAdminHeaders = (): Record<string, string> => {
  const key = localStorage.getItem('apex_admin_key') || 'apex-secret-key';
  return {
    'Content-Type': 'application/json',
    'x-admin-key': key,
  };
};

export const gatewayApi = {
  async initPairDevice(data: {
    deviceName: string;
    provider: 'BKASH' | 'NAGAD' | 'ROCKET';
    simSlot: number;
    phoneNumber: string;
    channelType: 'PERSONAL' | 'PRI' | 'AGENT';
    dailyLimit: number;
  }) {
    const res = await fetch('/api/admin/gateway/devices/init-pair', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to initialize pairing');
    return res.json();
  },

  async listDevices(): Promise<AdminDeviceDto[]> {
    const res = await fetch('/api/admin/gateway/devices', {
      headers: getAdminHeaders(),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to list devices');
    return res.json();
  },

  async toggleChannel(channelId: string, isActive: boolean) {
    const res = await fetch('/api/admin/gateway/devices/toggle-channel', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ channelId, isActive }),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to toggle channel');
    return res.json();
  },

  async revokeDevice(deviceId: string) {
    const res = await fetch('/api/admin/gateway/devices/revoke', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ deviceId }),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to revoke device');
    return res.json();
  },

  async regenerateSecret(deviceId: string) {
    const res = await fetch('/api/admin/gateway/devices/regenerate-secret', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ deviceId }),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to regenerate secret');
    return res.json();
  },

  async getTransactions(params?: {
    page?: number;
    limit?: number;
    status?: string;
    provider?: string;
    search?: string;
  }): Promise<{ items: SmsTransactionDto[]; total: number; pages: number; page: number }> {
    const q = new URLSearchParams();
    if (params?.page) q.set('page', String(params.page));
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.status) q.set('status', params.status);
    if (params?.provider) q.set('provider', params.provider);
    if (params?.search) q.set('search', params.search);

    const res = await fetch(`/api/admin/gateway/transactions?${q.toString()}`, {
      headers: getAdminHeaders(),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to get transactions');
    return res.json();
  },

  async getPendingDeposits(): Promise<UserDepositDto[]> {
    const res = await fetch('/api/admin/gateway/deposits/pending', {
      headers: getAdminHeaders(),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to get pending deposits');
    return res.json();
  },

  async manualMatch(data: { smsTransactionId: string; userDepositId: string; adminNote: string }) {
    const res = await fetch('/api/admin/gateway/transactions/manual-match', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to manual match');
    return res.json();
  },

  async rejectDeposit(depositId: string, reason: string) {
    const res = await fetch('/api/admin/gateway/deposits/reject', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ depositId, reason }),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to reject deposit');
    return res.json();
  },

  async getSimPoolAnalytics(): Promise<SimPoolAnalyticsDto> {
    const res = await fetch('/api/admin/gateway/sim-pool', {
      headers: getAdminHeaders(),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to get SIM pool analytics');
    return res.json();
  },

  async getAuditLogs(limit = 50): Promise<AuditLogDto[]> {
    const res = await fetch(`/api/admin/gateway/audit-logs?limit=${limit}`, {
      headers: getAdminHeaders(),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to get audit logs');
    return res.json();
  },

  // Simulator Endpoints
  async simulateSms(data: {
    deviceId: string;
    provider: 'BKASH' | 'NAGAD' | 'ROCKET';
    amount: number;
    trxId?: string;
    senderNumber?: string;
    rawMessage?: string;
    simSlot?: number;
  }) {
    const res = await fetch('/api/admin/gateway/simulate/sms', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to simulate SMS');
    return res.json();
  },

  async simulateHeartbeat(data: {
    deviceKey: string;
    batteryLevel?: number;
    isCharging?: boolean;
    networkType?: string;
  }) {
    const res = await fetch('/api/admin/gateway/simulate/heartbeat', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to simulate heartbeat');
    return res.json();
  },

  async confirmPairClient(pairingToken: string, deviceModel: string, osVersion: string) {
    const res = await fetch('/api/v1/gateway/pair-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingToken, deviceModel, osVersion }),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to confirm pairing');
    return res.json();
  },

  async submitUserClaim(data: {
    provider: 'BKASH' | 'NAGAD' | 'ROCKET';
    targetNumber: string;
    amount: number;
    trxId: string;
    senderNumber?: string;
    userId?: string;
  }) {
    const res = await fetch('/api/v1/deposits/submit-claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to submit claim');
    return res.json();
  },
};
