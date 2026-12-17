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
    dailyLimit: number;
    dailyReceived: number;
    percentage: number;
    txCount: number;
    txMax: number;
    isActive: boolean;
    deviceKey: string;
    deviceName: string;
    isOnline: boolean;
  }>;
  totalDailyReceived: number;
  totalDailyLimit: number;
  totalPercentage: number;
  resetInSeconds: number;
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
  const key = localStorage.getItem('apex_admin_key') || '';
  return {
    'Content-Type': 'application/json',
    ...(key ? { 'x-admin-key': key } : {}),
  };
};

/**
 * Robust API fetcher supporting both direct paths and Vercel serverless /api/gateway fallback.
 * Prevents "Unexpected token 'T', The page could not be found" syntax errors.
 */
async function fetchGateway<T>(endpoint: string, options: RequestInit = {}, useAdmin = true): Promise<T> {
  const baseHeaders = useAdmin ? getAdminHeaders() : { 'Content-Type': 'application/json' };
  const headers = { ...baseHeaders, ...(options.headers as Record<string, string> || {}) };

  let res: Response;
  try {
    res = await fetch(endpoint, { ...options, headers });
    // If endpoint returns 404 (e.g. Vercel deployment where direct route wasn't mapped), fallback to /api/gateway
    if (res.status === 404 && !endpoint.startsWith('/api/gateway')) {
      const fallbackUrl = `/api/gateway?endpoint=${encodeURIComponent(endpoint)}`;
      const fallbackRes = await fetch(fallbackUrl, { ...options, headers });
      if (fallbackRes.ok || fallbackRes.status !== 404) {
        res = fallbackRes;
      }
    }
  } catch (err) {
    const fallbackUrl = `/api/gateway?endpoint=${encodeURIComponent(endpoint)}`;
    res = await fetch(fallbackUrl, { ...options, headers });
  }

  const text = await res.text().catch(() => '');
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    const cleaned = text.replace(/<[^>]*>?/gm, '').trim().slice(0, 120);
    throw new Error(cleaned || `Server error (${res.status})`);
  }

  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Request failed (${res.status})`);
  }

  return data as T;
}

export const gatewayApi = {
  async initPairDevice(data: {
    deviceName: string;
    provider: 'BKASH' | 'NAGAD' | 'ROCKET';
    simSlot: number;
    phoneNumber: string;
    channelType: 'PERSONAL' | 'PRI' | 'AGENT';
    dailyLimit: number;
  }) {
    return fetchGateway<{
      pairingToken: string;
      qrPayload: string;
      qrCodeDataUrl: string;
      expiresInSeconds: number;
      expiresAt: number;
      deviceInfo: { deviceName: string; provider: string; phoneNumber: string };
    }>('/api/admin/gateway/devices/init-pair', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async listDevices(): Promise<AdminDeviceDto[]> {
    return fetchGateway<AdminDeviceDto[]>('/api/admin/gateway/devices');
  },

  async toggleChannel(channelId: string, isActive: boolean) {
    return fetchGateway('/api/admin/gateway/devices/toggle-channel', {
      method: 'POST',
      body: JSON.stringify({ channelId, isActive }),
    });
  },

  async revokeDevice(deviceId: string) {
    return fetchGateway('/api/admin/gateway/devices/revoke', {
      method: 'POST',
      body: JSON.stringify({ deviceId }),
    });
  },

  async regenerateSecret(deviceId: string) {
    return fetchGateway<{ deviceSecret: string; deviceSecretHash: string }>('/api/admin/gateway/devices/regenerate-secret', {
      method: 'POST',
      body: JSON.stringify({ deviceId }),
    });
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

    return fetchGateway<{ items: SmsTransactionDto[]; total: number; pages: number; page: number }>(
      `/api/admin/gateway/transactions?${q.toString()}`
    );
  },

  async getPendingDeposits(): Promise<UserDepositDto[]> {
    return fetchGateway<UserDepositDto[]>('/api/admin/gateway/deposits/pending');
  },

  async manualMatch(data: { smsTransactionId: string; userDepositId: string; adminNote: string }) {
    return fetchGateway('/api/admin/gateway/transactions/manual-match', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async rejectDeposit(depositId: string, reason: string) {
    return fetchGateway('/api/admin/gateway/deposits/reject', {
      method: 'POST',
      body: JSON.stringify({ depositId, reason }),
    });
  },

  async getSimPoolAnalytics(): Promise<SimPoolAnalyticsDto> {
    return fetchGateway<SimPoolAnalyticsDto>('/api/admin/gateway/sim-pool');
  },

  async getAuditLogs(limit = 50): Promise<AuditLogDto[]> {
    return fetchGateway<AuditLogDto[]>(`/api/admin/gateway/audit-logs?limit=${limit}`);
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
    return fetchGateway<{ success: boolean; result: { status: string; message?: string } }>('/api/admin/gateway/simulate/sms', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async simulateHeartbeat(data: {
    deviceKey: string;
    batteryLevel?: number;
    isCharging?: boolean;
    networkType?: string;
  }) {
    return fetchGateway('/api/admin/gateway/simulate/heartbeat', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async confirmPairClient(pairingToken: string, deviceModel: string, osVersion: string) {
    return fetchGateway<{ deviceKey: string; deviceSecret: string }>('/api/v1/gateway/pair-confirm', {
      method: 'POST',
      body: JSON.stringify({ pairingToken, deviceModel, osVersion }),
    }, false);
  },

  async submitUserClaim(data: {
    provider: 'BKASH' | 'NAGAD' | 'ROCKET';
    targetNumber: string;
    amount: number;
    trxId: string;
    senderNumber?: string;
    userId?: string;
  }) {
    return fetchGateway<{ depositId: string; status: string; message: string }>('/api/v1/deposits/submit-claim', {
      method: 'POST',
      body: JSON.stringify(data),
    }, false);
  },
};
