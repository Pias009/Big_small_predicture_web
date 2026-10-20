import React, { useState } from 'react';
import {
  Smartphone,
  Plus,
  Battery,
  BatteryCharging,
  Wifi,
  Signal,
  Copy,
  Check,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Trash2,
  KeyRound,
  ShieldCheck,
  AlertTriangle,
  Zap,
} from 'lucide-react';
import { type AdminDeviceDto, gatewayApi } from './api';

interface DeviceManagementTabProps {
  devices: AdminDeviceDto[];
  loading: boolean;
  onRefresh: () => void;
  onOpenRegisterModal: () => void;
  onOpenSimulator: () => void;
}

export const DeviceManagementTab: React.FC<DeviceManagementTabProps> = ({
  devices,
  loading,
  onRefresh,
  onOpenRegisterModal,
  onOpenSimulator,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [revokeConfirmId, setRevokeConfirmId] = useState<string | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<{ id: string; secret: string } | null>(null);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleToggleChannel = async (channelId: string, currentStatus: boolean) => {
    setActionLoading(channelId);
    try {
      await gatewayApi.toggleChannel(channelId, !currentStatus);
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'Failed to toggle channel');
    } finally {
      setActionLoading(null);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setActionLoading(deviceId);
    try {
      await gatewayApi.revokeDevice(deviceId);
      setRevokeConfirmId(null);
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'Failed to revoke device');
    } finally {
      setActionLoading(null);
    }
  };

  const handleRegenerateSecret = async (deviceId: string) => {
    if (!confirm('Regenerating the secret will disconnect this device until the new secret is configured on the phone. Continue?')) {
      return;
    }
    setActionLoading(deviceId);
    try {
      const res = await gatewayApi.regenerateSecret(deviceId);
      setRevealedSecret({ id: deviceId, secret: res.deviceSecret });
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'Failed to regenerate secret');
    } finally {
      setActionLoading(null);
    }
  };

  const providerColor = (provider: string) => {
    switch (provider?.toUpperCase()) {
      case 'BKASH':
        return 'bg-[#E2136E]/15 text-[#E2136E] border-[#E2136E]/30';
      case 'NAGAD':
        return 'bg-[#F7941D]/15 text-[#F7941D] border-[#F7941D]/30';
      case 'ROCKET':
        return 'bg-[#8C3494]/15 text-[#C084FC] border-[#8C3494]/30';
      default:
        return 'bg-slate-800 text-slate-300 border-slate-700';
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span>Registered MFS Gateway Phones</span>
            <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-400 border border-amber-500/20">
              {devices.length} Total
            </span>
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Dedicated physical Android devices listening for carrier SMS and securely forwarding to the gateway core.
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <button
            onClick={onOpenSimulator}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 active:scale-95 transition-all"
          >
            <Zap className="h-4 w-4" />
            <span>Open Simulator</span>
          </button>

          <button
            onClick={onOpenRegisterModal}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 active:scale-95 transition-all"
          >
            <Plus className="h-4 w-4" />
            <span>Register New Phone</span>
          </button>
        </div>
      </div>

      {/* Secret Reveal Banner (if newly regenerated) */}
      {revealedSecret && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
          <div className="flex items-center justify-between font-semibold mb-1">
            <span className="flex items-center gap-1.5">
              <KeyRound className="h-4 w-4 text-amber-400" />
              New Device Secret Generated (Save Now — Will Not Be Shown Again!)
            </span>
            <button
              onClick={() => setRevealedSecret(null)}
              className="text-amber-400 hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <div className="flex items-center gap-2 bg-slate-950 p-2.5 rounded-xl border border-slate-800 font-mono text-xs select-all break-all">
            <span className="flex-1 text-slate-100">{revealedSecret.secret}</span>
            <button
              onClick={() => handleCopy(revealedSecret.secret, 'new-secret')}
              className="flex items-center gap-1 text-amber-400 hover:text-amber-300 shrink-0"
            >
              {copiedKey === 'new-secret' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'new-secret' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Devices List Table */}
      {devices.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/30 p-12 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-800 text-slate-400 mb-4">
            <Smartphone className="h-7 w-7" />
          </div>
          <h3 className="text-base font-semibold text-white">No Gateway Phones Registered</h3>
          <p className="mt-1.5 max-w-sm text-xs text-slate-400">
            Click "Register New Phone" to generate a pairing QR code, or use the Simulator to generate a test phone.
          </p>
          <div className="mt-5 flex items-center gap-3">
            <button
              onClick={onOpenRegisterModal}
              className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
            >
              Register Phone
            </button>
            <button
              onClick={onOpenSimulator}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
            >
              Test with Simulator
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="border-b border-slate-800 bg-slate-950/60 uppercase tracking-wider text-[11px] font-semibold text-slate-400">
              <tr>
                <th className="px-5 py-3.5">Device & Network</th>
                <th className="px-5 py-3.5">Assigned SIM / Channels</th>
                <th className="px-5 py-3.5">Battery & Power</th>
                <th className="px-5 py-3.5">Ping Status</th>
                <th className="px-5 py-3.5">API Credentials</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {devices.map((device) => {
                const isOnline = device.isOnline;
                return (
                  <tr key={device.id} className="hover:bg-slate-800/30 transition-colors">
                    {/* Device & Network */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="relative">
                          <span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-800 text-slate-200 border border-slate-700">
                            <Smartphone className="h-5 w-5" />
                          </span>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-slate-900 ${
                              isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
                            }`}
                          />
                        </div>
                        <div>
                          <p className="font-semibold text-white">{device.name}</p>
                          <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                            <Wifi className="h-3 w-3 text-slate-500" />
                            <span>{device.networkType || 'Unknown Device OS'}</span>
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Assigned SIMs */}
                    <td className="px-5 py-4">
                      <div className="space-y-1.5">
                        {device.channels?.map((ch) => (
                          <div key={ch.id} className="flex items-center gap-2">
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${providerColor(
                                ch.provider
                              )}`}
                            >
                              {ch.provider}
                            </span>
                            <span className="font-mono text-slate-200 text-xs">
                              {ch.phoneNumber}
                            </span>
                            <span className="text-[10px] text-slate-500 uppercase">
                              Slot {ch.simSlot} • {ch.channelType}
                            </span>
                            <button
                              onClick={() => handleToggleChannel(ch.id, ch.isActive)}
                              disabled={actionLoading === ch.id}
                              title={ch.isActive ? 'Pause Acceptance' : 'Resume Acceptance'}
                              className={`ml-1 text-[11px] font-medium flex items-center gap-1 transition-colors ${
                                ch.isActive
                                  ? 'text-emerald-400 hover:text-emerald-300'
                                  : 'text-amber-400 hover:text-amber-300'
                              }`}
                            >
                              {ch.isActive ? (
                                <>
                                  <PlayCircle className="h-3.5 w-3.5" />
                                  <span>Active</span>
                                </>
                              ) : (
                                <>
                                  <PauseCircle className="h-3.5 w-3.5" />
                                  <span>Paused</span>
                                </>
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    </td>

                    {/* Battery */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        {device.isCharging ? (
                          <BatteryCharging className="h-5 w-5 text-emerald-400 animate-pulse" />
                        ) : (
                          <Battery
                            className={`h-5 w-5 ${
                              (device.batteryLevel ?? 0) > 20 ? 'text-slate-300' : 'text-rose-400'
                            }`}
                          />
                        )}
                        <div>
                          <p className="font-medium text-slate-200">
                            {device.batteryLevel !== null ? `${device.batteryLevel}%` : 'N/A'}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {device.isCharging ? 'Fast Charging' : 'On Battery'}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Ping Status */}
                    <td className="px-5 py-4">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              isOnline ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-rose-500'
                            }`}
                          />
                          <span
                            className={`font-semibold ${
                              isOnline ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {isOnline ? 'ONLINE' : 'OFFLINE'}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {device.lastHeartbeat
                            ? `Last ping: ${
                                device.diffSeconds < 60
                                  ? `${device.diffSeconds}s ago`
                                  : `${Math.round(device.diffSeconds / 60)}m ago`
                              }`
                            : 'No ping recorded yet'}
                        </p>
                      </div>
                    </td>

                    {/* API Credentials */}
                    <td className="px-5 py-4">
                      <div className="space-y-1 font-mono text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-500 text-[10px]">KEY:</span>
                          <span className="text-slate-200">{device.deviceKey}</span>
                          <button
                            onClick={() => handleCopy(device.deviceKey, `key-${device.id}`)}
                            className="text-slate-400 hover:text-white"
                            title="Copy Device Key"
                          >
                            {copiedKey === `key-${device.id}` ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-500 text-[10px]">SECRET:</span>
                          <span className="text-slate-400">
                            {device.deviceSecretHash?.slice(0, 10)}...
                          </span>
                          <button
                            onClick={() => handleRegenerateSecret(device.id)}
                            className="text-slate-400 hover:text-amber-400"
                            title="Regenerate Secret"
                          >
                            <RefreshCw className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-4 text-right">
                      {revokeConfirmId === device.id ? (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => handleRevokeDevice(device.id)}
                            disabled={actionLoading === device.id}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
                          >
                            Confirm Revoke
                          </button>
                          <button
                            onClick={() => setRevokeConfirmId(null)}
                            className="rounded-lg bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => setRevokeConfirmId(device.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors"
                            title="Revoke Device"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
