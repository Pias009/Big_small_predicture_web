import React, { useState } from 'react';
import {
  X,
  Zap,
  Activity,
  MessageSquare,
  QrCode,
  CheckCircle2,
  AlertCircle,
  Smartphone,
  Send,
  UserCheck,
} from 'lucide-react';
import { gatewayApi, type AdminDeviceDto } from './api';

interface DeviceSimulatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  devices: AdminDeviceDto[];
  onTriggerRefresh: () => void;
  initialToken?: string;
}

export const DeviceSimulatorModal: React.FC<DeviceSimulatorModalProps> = ({
  isOpen,
  onClose,
  devices,
  onTriggerRefresh,
  initialToken = '',
}) => {
  const [activeTab, setActiveTab] = useState<'sms' | 'heartbeat' | 'pair' | 'user_claim'>('sms');
  const [loading, setLoading] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Simulation State: SMS
  const [selectedDeviceId, setSelectedDeviceId] = useState(devices[0]?.id || '');
  const [smsProvider, setSmsProvider] = useState<'BKASH' | 'NAGAD' | 'ROCKET'>('BKASH');
  const [smsAmount, setSmsAmount] = useState('1500');
  const [smsTrxId, setSmsTrxId] = useState(`TX${Date.now().toString(36).toUpperCase()}`);
  const [smsSender, setSmsSender] = useState('01712345678');
  const [simSlot, setSimSlot] = useState(0);

  // Simulation State: Heartbeat
  const [hbDeviceKey, setHbDeviceKey] = useState(devices[0]?.deviceKey || '');
  const [hbBattery, setHbBattery] = useState(88);
  const [hbCharging, setHbCharging] = useState(true);
  const [hbNetwork, setHbNetwork] = useState('4G (Grameenphone)');

  // Simulation State: Pair Confirm
  const [pairToken, setPairToken] = useState(initialToken);
  const [pairModel, setPairModel] = useState('Pixel 8 Pro');
  const [pairOs, setPairOs] = useState('Android 14 (API 34)');

  // Simulation State: User Claim
  const [claimProvider, setClaimProvider] = useState<'BKASH' | 'NAGAD' | 'ROCKET'>('BKASH');
  const [claimTarget, setClaimTarget] = useState('01700000000');
  const [claimAmount, setClaimAmount] = useState('1500');
  const [claimTrxId, setClaimTrxId] = useState(smsTrxId);
  const [claimUserId, setClaimUserId] = useState('user-1');

  React.useEffect(() => {
    if (devices.length > 0) {
      if (!selectedDeviceId || !devices.some((d) => d.id === selectedDeviceId)) {
        setSelectedDeviceId(devices[0].id);
      }
      if (!hbDeviceKey || !devices.some((d) => d.deviceKey === hbDeviceKey)) {
        setHbDeviceKey(devices[0].deviceKey);
      }
    }
  }, [devices, selectedDeviceId, hbDeviceKey]);

  React.useEffect(() => {
    if (initialToken) {
      setPairToken(initialToken);
      setActiveTab('pair');
    }
  }, [initialToken]);

  if (!isOpen) return null;

  const currentDevice = devices.find((d) => d.id === selectedDeviceId) || devices[0];

  const handleSimulateSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeviceId) {
      setResultMsg({ type: 'error', text: 'Please select a registered device first.' });
      return;
    }
    setLoading(true);
    setResultMsg(null);
    try {
      const rawMessage =
        smsProvider === 'BKASH'
          ? `You have received Tk ${smsAmount}.00 from ${smsSender}. Fee Tk 0.00. Balance Tk 45,210.00. TrxID ${smsTrxId}`
          : smsProvider === 'NAGAD'
          ? `Cash In Tk ${smsAmount}.00 from ${smsSender} successful. Fee Tk 0.00. Balance Tk 32,800.00. TrxID ${smsTrxId}`
          : `Rocket received Tk ${smsAmount}.00 from ${smsSender}. TxnId ${smsTrxId}. Balance Tk 18,900.00`;

      const res = await gatewayApi.simulateSms({
        deviceId: selectedDeviceId,
        provider: smsProvider,
        amount: Number(smsAmount),
        trxId: smsTrxId.trim().toUpperCase(),
        senderNumber: smsSender.trim(),
        rawMessage,
        simSlot,
      });

      setResultMsg({
        type: 'success',
        text: `SMS simulated! Result: ${res.result.status}. ${res.result.message || ''}`,
      });
      // Generate a new unique TrxID for next time
      setSmsTrxId(`TX${Date.now().toString(36).toUpperCase()}`);
      onTriggerRefresh();
    } catch (err: any) {
      setResultMsg({ type: 'error', text: err.message || 'SMS simulation failed.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSimulateHeartbeat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hbDeviceKey) {
      setResultMsg({ type: 'error', text: 'Please enter or select a Device Key.' });
      return;
    }
    setLoading(true);
    setResultMsg(null);
    try {
      await gatewayApi.simulateHeartbeat({
        deviceKey: hbDeviceKey,
        batteryLevel: Number(hbBattery),
        isCharging: hbCharging,
        networkType: hbNetwork,
      });
      setResultMsg({
        type: 'success',
        text: `Heartbeat acknowledged! Device status updated to online.`,
      });
      onTriggerRefresh();
    } catch (err: any) {
      setResultMsg({ type: 'error', text: err.message || 'Heartbeat simulation failed.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSimulatePairConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairToken) {
      setResultMsg({ type: 'error', text: 'Pairing token is required.' });
      return;
    }
    setLoading(true);
    setResultMsg(null);
    try {
      const res = await gatewayApi.confirmPairClient(pairToken.trim(), pairModel, pairOs);
      setResultMsg({
        type: 'success',
        text: `Device successfully paired! Assigned Key: ${res.deviceKey}`,
      });
      onTriggerRefresh();
    } catch (err: any) {
      setResultMsg({ type: 'error', text: err.message || 'Pairing confirmation failed.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSimulateUserClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setResultMsg(null);
    try {
      const res = await gatewayApi.submitUserClaim({
        provider: claimProvider,
        targetNumber: claimTarget,
        amount: Number(claimAmount),
        trxId: claimTrxId.trim().toUpperCase(),
        userId: claimUserId,
      });
      setResultMsg({
        type: 'success',
        text: `Deposit Claim Submitted! Status: ${res.status}. ${res.message || ''}`,
      });
      onTriggerRefresh();
    } catch (err: any) {
      setResultMsg({ type: 'error', text: err.message || 'Deposit claim submission failed.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-cyan-500/15 text-cyan-400">
              <Zap className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-white">MFS Gateway Simulator</h3>
              <p className="text-xs text-slate-400">Test real-time webhooks, SMS sync, and match pipelines</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex border-b border-slate-800 px-6 bg-slate-950/40">
          <button
            onClick={() => {
              setActiveTab('sms');
              setResultMsg(null);
            }}
            className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'sms'
                ? 'border-amber-500 text-amber-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>Incoming SMS</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('heartbeat');
              setResultMsg(null);
            }}
            className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'heartbeat'
                ? 'border-emerald-500 text-emerald-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="h-4 w-4" />
            <span>Device Heartbeat</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('user_claim');
              setResultMsg(null);
            }}
            className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'user_claim'
                ? 'border-indigo-500 text-indigo-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <UserCheck className="h-4 w-4" />
            <span>Player Claim</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('pair');
              setResultMsg(null);
            }}
            className={`flex items-center gap-2 py-3 px-3 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'pair'
                ? 'border-cyan-500 text-cyan-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <QrCode className="h-4 w-4" />
            <span>Pair Confirm</span>
          </button>
        </div>

        {/* Feedback message */}
        {resultMsg && (
          <div
            className={`mx-6 mt-4 flex items-center gap-2.5 rounded-xl border p-3 text-xs ${
              resultMsg.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {resultMsg.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{resultMsg.text}</span>
          </div>
        )}

        <div className="p-6">
          {/* TAB 1: SMS Simulation */}
          {activeTab === 'sms' && (
            <form onSubmit={handleSimulateSms} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Receiver Phone Device
                </label>
                {devices.length === 0 ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
                    No devices registered yet. Please pair a device first using the Pair Confirm tab.
                  </div>
                ) : (
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => setSelectedDeviceId(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    {devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.deviceKey}) — {d.isOnline ? '🟢 Online' : '🔴 Offline'}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Provider</label>
                  <select
                    value={smsProvider}
                    onChange={(e) => setSmsProvider(e.target.value as any)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="BKASH">bKash</option>
                    <option value="NAGAD">Nagad</option>
                    <option value="ROCKET">Rocket</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Amount (BDT)
                  </label>
                  <input
                    type="number"
                    value={smsAmount}
                    onChange={(e) => setSmsAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 font-mono focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">TrxID</label>
                  <input
                    type="text"
                    value={smsTrxId}
                    onChange={(e) => setSmsTrxId(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 font-mono uppercase focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Sender Mobile
                  </label>
                  <input
                    type="text"
                    value={smsSender}
                    onChange={(e) => setSmsSender(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 font-mono focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || devices.length === 0}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all"
              >
                <Send className="h-4 w-4" />
                <span>Simulate Inbound SMS Event</span>
              </button>
            </form>
          )}

          {/* TAB 2: Heartbeat Simulation */}
          {activeTab === 'heartbeat' && (
            <form onSubmit={handleSimulateHeartbeat} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Device</label>
                <select
                  value={hbDeviceKey}
                  onChange={(e) => setHbDeviceKey(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.deviceKey}>
                      {d.name} ({d.deviceKey})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Battery Level ({hbBattery}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={hbBattery}
                    onChange={(e) => setHbBattery(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-2 pt-5">
                  <input
                    type="checkbox"
                    id="chargingCheck"
                    checked={hbCharging}
                    onChange={(e) => setHbCharging(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-emerald-500 focus:ring-emerald-500"
                  />
                  <label htmlFor="chargingCheck" className="text-xs text-slate-300">
                    Phone is Charging
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Network Type</label>
                <input
                  type="text"
                  value={hbNetwork}
                  onChange={(e) => setHbNetwork(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading || !hbDeviceKey}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all"
              >
                <Activity className="h-4 w-4" />
                <span>Dispatch Heartbeat Ping</span>
              </button>
            </form>
          )}

          {/* TAB 3: Player Claim Simulation */}
          {activeTab === 'user_claim' && (
            <form onSubmit={handleSimulateUserClaim} className="space-y-4">
              <p className="text-xs text-slate-400">
                Simulate a player submitting a deposit claim on the frontend. If an unclaimed SMS with
                matching TrxID & Amount already exists, it will auto-match instantly!
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Provider</label>
                  <select
                    value={claimProvider}
                    onChange={(e) => setClaimProvider(e.target.value as any)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="BKASH">bKash</option>
                    <option value="NAGAD">Nagad</option>
                    <option value="ROCKET">Rocket</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Amount (BDT)</label>
                  <input
                    type="number"
                    value={claimAmount}
                    onChange={(e) => setClaimAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 font-mono focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Submitted TrxID</label>
                  <input
                    type="text"
                    value={claimTrxId}
                    onChange={(e) => setClaimTrxId(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 font-mono uppercase focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">User ID</label>
                  <input
                    type="text"
                    value={claimUserId}
                    onChange={(e) => setClaimUserId(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all"
              >
                <UserCheck className="h-4 w-4" />
                <span>Submit Player Claim</span>
              </button>
            </form>
          )}

          {/* TAB 4: Pair Confirm Simulation */}
          {activeTab === 'pair' && (
            <form onSubmit={handleSimulatePairConfirm} className="space-y-4">
              <p className="text-xs text-slate-400">
                Simulates the Android phone app scanning the QR code and calling{' '}
                <code className="text-cyan-300 font-mono">/api/v1/gateway/pair-confirm</code> to get its
                secret key.
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Pairing Token <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Paste pairing token here..."
                  value={pairToken}
                  onChange={(e) => setPairToken(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs text-slate-100 font-mono focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Device Model</label>
                  <input
                    type="text"
                    value={pairModel}
                    onChange={(e) => setPairModel(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">OS Version</label>
                  <input
                    type="text"
                    value={pairOs}
                    onChange={(e) => setPairOs(e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || !pairToken.trim()}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-500 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all"
              >
                <Smartphone className="h-4 w-4" />
                <span>Confirm Android Device Pairing</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
