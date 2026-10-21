import React, { useState, useEffect, useCallback, useRef } from 'react';
import { io as createSocket, Socket } from 'socket.io-client';
import {
  Smartphone,
  MessageSquare,
  ArrowLeftRight,
  PieChart,
  RefreshCw,
  Plus,
  Zap,
  Volume2,
  VolumeX,
  Activity,
  Layers,
  Sparkles,
  ShieldAlert,
  CheckCircle2,
} from 'lucide-react';
import {
  type AdminDeviceDto,
  type SmsTransactionDto,
  type UserDepositDto,
  type SimPoolAnalyticsDto,
  type AuditLogDto,
  gatewayApi,
} from './api';
import { soundManager } from './sound';
import { DeviceManagementTab } from './DeviceManagementTab';
import { LiveSmsStreamTab } from './LiveSmsStreamTab';
import { ReconciliationHubTab } from './ReconciliationHubTab';
import { PoolLimitsTab } from './PoolLimitsTab';
import { RegisterDeviceModal } from './RegisterDeviceModal';
import { DeviceSimulatorModal } from './DeviceSimulatorModal';

export type GatewaySubSection =
  | 'device_api_management'
  | 'live_sms_stream'
  | 'matching_reconciliation_hub'
  | 'pool_limits_analytics';

export const GatewayPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<GatewaySubSection>('device_api_management');
  const [loading, setLoading] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(soundManager.isEnabled());

  // Data states
  const [devices, setDevices] = useState<AdminDeviceDto[]>([]);
  const [transactions, setTransactions] = useState<SmsTransactionDto[]>([]);
  const [totalTx, setTotalTx] = useState(0);
  const [pendingDeposits, setPendingDeposits] = useState<UserDepositDto[]>([]);
  const [poolAnalytics, setPoolAnalytics] = useState<SimPoolAnalyticsDto | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);

  // Modals
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [simulatorModalOpen, setSimulatorModalOpen] = useState(false);
  const [simulatorInitialToken, setSimulatorInitialToken] = useState('');

  const socketRef = useRef<Socket | null>(null);

  // Fetch all gateway data
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [devs, txData, pending, pool, logs] = await Promise.all([
        gatewayApi.listDevices().catch(() => []),
        gatewayApi.getTransactions({ limit: 50 }).catch(() => ({ items: [], total: 0 })),
        gatewayApi.getPendingDeposits().catch(() => []),
        gatewayApi.getSimPoolAnalytics().catch(() => null),
        gatewayApi.getAuditLogs().catch(() => []),
      ]);

      setDevices(devs);
      setTransactions(txData.items || []);
      setTotalTx(txData.total || 0);
      setPendingDeposits(pending || []);
      setPoolAnalytics(pool);
      setAuditLogs(logs || []);
    } catch (err) {
      console.error('Failed to load gateway data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Connect to WebSocket and join admin room
  useEffect(() => {
    const socket = createSocket({
      path: '/socket.io',
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('gateway:admin:join', { token: 'admin' });
    });

    // Real-time Event 1: New SMS Received
    socket.on('sms:new_received', (newSms: any) => {
      soundManager.playAlertChime();
      setTransactions((prev) => [
        {
          id: `temp-${Date.now()}`,
          deviceId: '',
          provider: newSms.provider,
          simSlot: newSms.simSlot,
          trxId: newSms.trxId,
          amount: newSms.amount,
          senderNumber: newSms.senderNumber,
          rawMessage: newSms.rawMessage,
          status: newSms.status,
          matchedDepositId: null,
          receivedAt: newSms.receivedAt,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setTotalTx((t) => t + 1);
      loadData();
    });

    // Real-time Event 2: Device Heartbeat Update
    socket.on('device:heartbeat_update', (hb: any) => {
      setDevices((prev) =>
        prev.map((d) => {
          if (d.deviceKey === hb.deviceKey) {
            return {
              ...d,
              batteryLevel: hb.batteryLevel,
              isCharging: hb.isCharging,
              networkType: hb.networkType,
              lastHeartbeat: hb.lastHeartbeat,
              diffSeconds: 0,
              isOnline: true,
            };
          }
          return d;
        })
      );
    });

    // Real-time Event 3: Transaction Matched
    socket.on('transaction:matched', (matched: any) => {
      soundManager.playSuccessChime();
      setTransactions((prev) =>
        prev.map((tx) => {
          if (tx.trxId.toUpperCase() === matched.trxId.toUpperCase()) {
            return {
              ...tx,
              status: 'MATCHED',
              matchedDepositId: matched.depositId,
            };
          }
          return tx;
        })
      );
      // Remove from pending deposits
      setPendingDeposits((prev) => prev.filter((d) => d.id !== matched.depositId));
      loadData();
    });

    return () => {
      socket.disconnect();
    };
  }, [loadData]);

  const handleToggleSound = () => {
    const next = soundManager.toggle();
    setSoundEnabled(next);
  };

  const handleOpenSimulatorForToken = (token: string) => {
    setSimulatorInitialToken(token);
    setSimulatorModalOpen(true);
  };

  // Unclaimed SMS list for reconciliation hub
  const unclaimedSms = transactions.filter((tx) => tx.status === 'UNCLAIMED');
  const onlineDevicesCount = devices.filter((d) => d.isOnline).length;

  return (
    <div className="space-y-6">
      {/* Overview Top Stats Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Stat 1 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span className="font-semibold uppercase tracking-wider">Gateway Phones</span>
            <Smartphone className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-white font-mono">{onlineDevicesCount}</span>
            <span className="text-xs text-slate-400">/ {devices.length} Online</span>
          </div>
        </div>

        {/* Stat 2 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span className="font-semibold uppercase tracking-wider">Unclaimed SMS</span>
            <MessageSquare className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-cyan-400 font-mono">
              {unclaimedSms.length}
            </span>
            <span className="text-xs text-slate-400">in pool</span>
          </div>
        </div>

        {/* Stat 3 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span className="font-semibold uppercase tracking-wider">Pending Claims</span>
            <ArrowLeftRight className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-amber-400 font-mono">
              {pendingDeposits.length}
            </span>
            <span className="text-xs text-slate-400">players waiting</span>
          </div>
        </div>

        {/* Stat 4 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span className="font-semibold uppercase tracking-wider">Live WebSocket</span>
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-sm font-bold text-white">Connected</span>
          </div>
        </div>
      </div>

      {/* Navigation Sub-section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Tab 1 */}
          <button
            onClick={() => setActiveTab('device_api_management')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all ${
              activeTab === 'device_api_management'
                ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-800'
            }`}
          >
            <Smartphone className="h-4 w-4" />
            <span>Devices & API Keys</span>
            <span className="rounded-full bg-slate-950/30 px-2 py-0.5 text-[10px]">
              {devices.length}
            </span>
          </button>

          {/* Tab 2 */}
          <button
            onClick={() => setActiveTab('live_sms_stream')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all ${
              activeTab === 'live_sms_stream'
                ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-800'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>Targeted Transaction Messages</span>
            <span className="rounded-full bg-slate-950/30 px-2 py-0.5 text-[10px]">
              {totalTx}
            </span>
          </button>

          {/* Tab 3 */}
          <button
            onClick={() => setActiveTab('matching_reconciliation_hub')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all ${
              activeTab === 'matching_reconciliation_hub'
                ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-800'
            }`}
          >
            <ArrowLeftRight className="h-4 w-4" />
            <span>Matching & Conflict Resolver</span>
            {pendingDeposits.length > 0 && (
              <span className="rounded-full bg-rose-500 text-white px-2 py-0.5 text-[10px] font-bold animate-pulse">
                {pendingDeposits.length}
              </span>
            )}
          </button>

          {/* Tab 4 */}
          <button
            onClick={() => setActiveTab('pool_limits_analytics')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-all ${
              activeTab === 'pool_limits_analytics'
                ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-800'
            }`}
          >
            <PieChart className="h-4 w-4" />
            <span>SIM Pool & Limit Balancer</span>
          </button>
        </div>

        {/* Global Toolbar buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleToggleSound}
            className={`p-2.5 rounded-xl border transition-colors ${
              soundEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
            }`}
            title={`Chime alerts ${soundEnabled ? 'Enabled' : 'Disabled'}`}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          <button
            onClick={loadData}
            disabled={loading}
            className="p-2.5 rounded-xl border border-slate-800 bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Refresh All"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Tab View */}
      {activeTab === 'device_api_management' && (
        <DeviceManagementTab
          devices={devices}
          loading={loading}
          onRefresh={loadData}
          onOpenRegisterModal={() => setRegisterModalOpen(true)}
          onOpenSimulator={() => setSimulatorModalOpen(true)}
        />
      )}

      {activeTab === 'live_sms_stream' && (
        <LiveSmsStreamTab
          transactions={transactions}
          total={totalTx}
          loading={loading}
          onRefresh={loadData}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
        />
      )}

      {activeTab === 'matching_reconciliation_hub' && (
        <ReconciliationHubTab
          pendingDeposits={pendingDeposits}
          unclaimedSms={unclaimedSms}
          auditLogs={auditLogs}
          loading={loading}
          onRefresh={loadData}
        />
      )}

      {activeTab === 'pool_limits_analytics' && (
        <PoolLimitsTab
          analytics={poolAnalytics}
          loading={loading}
          onRefresh={loadData}
        />
      )}

      {/* Modals */}
      <RegisterDeviceModal
        isOpen={registerModalOpen}
        onClose={() => setRegisterModalOpen(false)}
        onSuccess={loadData}
        onOpenSimulatorForToken={handleOpenSimulatorForToken}
      />

      <DeviceSimulatorModal
        isOpen={simulatorModalOpen}
        onClose={() => {
          setSimulatorModalOpen(false);
          setSimulatorInitialToken('');
        }}
        devices={devices}
        onTriggerRefresh={loadData}
        initialToken={simulatorInitialToken}
      />
    </div>
  );
};
