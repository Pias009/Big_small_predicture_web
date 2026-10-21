import React, { useState, useEffect } from 'react';
import {
  X,
  QrCode,
  Copy,
  Check,
  Smartphone,
  ShieldCheck,
  Clock,
  Sparkles,
  AlertCircle,
  Zap,
} from 'lucide-react';
import { gatewayApi } from './api';

interface RegisterDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onOpenSimulatorForToken?: (token: string) => void;
}

export const RegisterDeviceModal: React.FC<RegisterDeviceModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  onOpenSimulatorForToken,
}) => {
  const [step, setStep] = useState<'form' | 'qr'>('form');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form State
  const [deviceName, setDeviceName] = useState('');
  const [provider, setProvider] = useState<'BKASH' | 'NAGAD' | 'ROCKET'>('BKASH');
  const [simSlot, setSimSlot] = useState(0);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [channelType, setChannelType] = useState<'PERSONAL' | 'PRI' | 'AGENT'>('PERSONAL');
  const [dailyLimit, setDailyLimit] = useState(25000);

  // QR result
  const [pairData, setPairData] = useState<{
    pairingToken: string;
    qrPayload: string;
    qrCodeDataUrl: string;
    expiresInSeconds: number;
    expiresAt: number;
  } | null>(null);

  const [copied, setCopied] = useState(false);
  const [timeLeft, setTimeLeft] = useState(600);

  useEffect(() => {
    if (!isOpen) {
      setStep('form');
      setError(null);
      setPairData(null);
      setDeviceName('');
      setPhoneNumber('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (step !== 'qr' || !pairData) return;
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.floor((pairData.expiresAt - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining === 0) {
        clearInterval(interval);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [step, pairData]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await gatewayApi.initPairDevice({
        deviceName: deviceName.trim(),
        provider,
        simSlot: Number(simSlot),
        phoneNumber: phoneNumber.trim(),
        channelType,
        dailyLimit: Number(dailyLimit),
      });

      setPairData(res);
      setTimeLeft(res.expiresInSeconds || 600);
      setStep('qr');
    } catch (err: any) {
      setError(err.message || 'Failed to initiate device pairing');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formatSeconds = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-500/15 text-amber-400">
              <Smartphone className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-white">
                {step === 'form' ? 'Pair New MFS Android Phone' : 'Scan Pairing QR Code'}
              </h3>
              <p className="text-xs text-slate-400">
                {step === 'form'
                  ? 'Connect an automated SMS receiver device'
                  : 'Open the Android Gateway App to scan'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mx-6 mt-4 flex items-center gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Step 1: Form */}
        {step === 'form' ? (
          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Device Name / Label <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g., Galaxy A14 - bKash SIM 1"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  MFS Provider <span className="text-rose-400">*</span>
                </label>
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
                >
                  <option value="BKASH">bKash</option>
                  <option value="NAGAD">Nagad</option>
                  <option value="ROCKET">Rocket</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  SIM Slot <span className="text-rose-400">*</span>
                </label>
                <select
                  value={simSlot}
                  onChange={(e) => setSimSlot(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
                >
                  <option value={0}>SIM 1 (Slot 0)</option>
                  <option value={1}>SIM 2 (Slot 1)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Phone Number <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="017XXXXXXXX"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Channel Type
                </label>
                <select
                  value={channelType}
                  onChange={(e) => setChannelType(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
                >
                  <option value="PERSONAL">Personal (Send Money)</option>
                  <option value="PRI">PRI (Personal Retail)</option>
                  <option value="AGENT">Agent (Cash In / Out)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Daily Limit (BDT)
              </label>
              <input
                type="number"
                min={1000}
                max={500000}
                step={500}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-slate-100 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500 font-mono"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Automatic load balancer stops assigning this SIM when daily volume reaches limit.
              </p>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2.5 text-sm text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all"
              >
                {loading ? (
                  <span>Generating QR...</span>
                ) : (
                  <>
                    <QrCode className="h-4 w-4" />
                    <span>Generate Pairing Token</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          /* Step 2: QR & Token */
          <div className="p-6 space-y-5 text-center">
            {pairData && (
              <>
                <div className="flex justify-center">
                  <div className="relative p-3 rounded-2xl bg-white shadow-xl">
                    <img
                      src={pairData.qrCodeDataUrl}
                      alt="Pairing QR Code"
                      className="w-56 h-56 rounded-lg"
                    />
                    <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-slate-900 border border-slate-700 px-3 py-1 text-[11px] font-mono text-amber-400 shadow-md">
                      <Clock className="h-3 w-3" />
                      <span>Expires in {formatSeconds(timeLeft)}</span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-left space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                      <span className="font-medium">1. Server Base URL</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(window.location.origin)}
                        className="flex items-center gap-1 text-amber-400 hover:text-amber-300"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy URL</span>
                      </button>
                    </div>
                    <p className="font-mono text-xs text-amber-300 break-all select-all bg-slate-900 p-2 rounded-lg border border-slate-800">
                      {window.location.origin}
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                      <span className="font-medium">2. Ephemeral Pairing Token</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(pairData.pairingToken)}
                        className="flex items-center gap-1 text-amber-400 hover:text-amber-300"
                      >
                        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copied ? 'Copied' : 'Copy Token'}</span>
                      </button>
                    </div>
                    <p className="font-mono text-xs text-slate-200 break-all select-all bg-slate-900 p-2 rounded-lg border border-slate-800">
                      {pairData.pairingToken}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 text-left text-xs text-amber-200">
                  <Sparkles className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>
                    In the Android app, enter the <strong>Server Base URL</strong> and paste the <strong>Pairing Token</strong> (or scan the QR), then tap <strong>Execute Handshake</strong>.
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-800">
                  {onOpenSimulatorForToken && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSimulatorForToken(pairData.pairingToken);
                      }}
                      className="flex items-center gap-1.5 text-xs text-cyan-400 hover:text-cyan-300 font-medium"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      <span>Test with Simulator</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onSuccess();
                      onClose();
                    }}
                    className="w-full sm:w-auto rounded-xl bg-slate-800 hover:bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
                  >
                    Done
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
