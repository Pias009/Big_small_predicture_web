import React, { useState, useEffect } from 'react';
import {
  MessageSquare,
  Search,
  Volume2,
  VolumeX,
  Copy,
  Check,
  Eye,
  X,
  Filter,
  RefreshCw,
  ExternalLink,
  Radio,
  FileText,
  Clock,
  Sparkles,
} from 'lucide-react';
import { type SmsTransactionDto, gatewayApi } from './api';
import { soundManager } from './sound';

interface LiveSmsStreamTabProps {
  transactions: SmsTransactionDto[];
  total: number;
  loading: boolean;
  onRefresh: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

export const LiveSmsStreamTab: React.FC<LiveSmsStreamTabProps> = ({
  transactions,
  total,
  loading,
  onRefresh,
  soundEnabled,
  onToggleSound,
}) => {
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedRawSms, setSelectedRawSms] = useState<SmsTransactionDto | null>(null);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const providerBadge = (provider: string) => {
    switch (provider?.toUpperCase()) {
      case 'BKASH':
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-[#E2136E]/40 bg-[#E2136E]/15 px-2 py-0.5 text-xs font-bold text-[#E2136E]">
            bKash
          </span>
        );
      case 'NAGAD':
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-[#F7941D]/40 bg-[#F7941D]/15 px-2 py-0.5 text-xs font-bold text-[#F7941D]">
            Nagad
          </span>
        );
      case 'ROCKET':
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-[#8C3494]/40 bg-[#8C3494]/15 px-2 py-0.5 text-xs font-bold text-[#C084FC]">
            Rocket
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center rounded-md border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-300">
            {provider}
          </span>
        );
    }
  };

  const statusBadge = (status: string) => {
    switch (status?.toUpperCase()) {
      case 'MATCHED':
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            MATCHED
          </span>
        );
      case 'UNCLAIMED':
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-400">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            UNCLAIMED
          </span>
        );
      case 'FLAGGED':
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-rose-400">
            FLAGGED
          </span>
        );
      default:
        return <span className="text-slate-400">{status}</span>;
    }
  };

  // Client-side quick filter
  const filtered = transactions.filter((tx) => {
    if (providerFilter !== 'ALL' && tx.provider !== providerFilter) return false;
    if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        tx.trxId.toLowerCase().includes(q) ||
        tx.senderNumber.includes(q) ||
        tx.rawMessage.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Filters & Audio Control Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          {/* Search Input */}
          <div className="relative min-w-[240px] flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              type="text"
              placeholder="Search by TrxID, sender, or text..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950 pl-10 pr-4 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
          </div>

          {/* Provider Filter */}
          <div className="flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-slate-500" />
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">All Providers</option>
              <option value="BKASH">bKash</option>
              <option value="NAGAD">Nagad</option>
              <option value="ROCKET">Rocket</option>
            </select>
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="UNCLAIMED">Unclaimed Only</option>
            <option value="MATCHED">Matched Only</option>
            <option value="FLAGGED">Flagged</option>
          </select>
        </div>

        {/* Right side: Sound toggle & Live Status */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={onToggleSound}
            className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-all ${
              soundEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle audible chime when new SMS arrives"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span>Alert Chime {soundEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            onClick={() => soundManager.playAlertChime()}
            className="rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-slate-400 hover:text-amber-400 hover:bg-slate-800 transition-colors"
            title="Test sound chime"
          >
            Test
          </button>

          <button
            onClick={onRefresh}
            disabled={loading}
            className="p-2 rounded-xl border border-slate-800 bg-slate-950 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Refresh stream"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Live Stream Banner */}
      <div className="flex items-center justify-between px-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <span className="font-medium text-slate-300">Live WebSocket Stream</span>
          <span className="text-slate-500">• Showing {filtered.length} of {total} messages</span>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
        <table className="w-full text-left text-xs text-slate-300">
          <thead className="border-b border-slate-800 bg-slate-950/60 uppercase tracking-wider text-[11px] font-semibold text-slate-400">
            <tr>
              <th className="px-5 py-3.5">Received Time</th>
              <th className="px-5 py-3.5">Provider</th>
              <th className="px-5 py-3.5">TrxID</th>
              <th className="px-5 py-3.5">Amount (BDT)</th>
              <th className="px-5 py-3.5">Sender Mobile</th>
              <th className="px-5 py-3.5">Status</th>
              <th className="px-5 py-3.5 text-right">Raw SMS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-12 text-center text-slate-500">
                  <div className="flex flex-col items-center justify-center">
                    <MessageSquare className="h-8 w-8 text-slate-700 mb-2" />
                    <p className="font-medium">No SMS transactions found matching filters</p>
                    <p className="text-[11px] mt-1 text-slate-600">
                      Incoming carrier SMS will appear in real-time as they are received.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              filtered.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-800/30 transition-colors">
                  {/* Received Time */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-1.5 text-slate-300">
                      <Clock className="h-3.5 w-3.5 text-slate-500" />
                      <span>{new Date(tx.receivedAt).toLocaleTimeString()}</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      {new Date(tx.receivedAt).toLocaleDateString()}
                    </p>
                  </td>

                  {/* Provider */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    {providerBadge(tx.provider)}
                  </td>

                  {/* TrxID */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <div className="flex items-center gap-1.5 font-mono font-semibold text-slate-100">
                      <span>{tx.trxId}</span>
                      <button
                        onClick={() => handleCopy(tx.trxId, tx.id)}
                        className="p-1 rounded text-slate-500 hover:text-amber-400 hover:bg-slate-800 transition-colors"
                        title="Copy TrxID"
                      >
                        {copiedId === tx.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </td>

                  {/* Amount */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    <span className="font-mono text-sm font-bold text-amber-400">
                      ৳{Number(tx.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </td>

                  {/* Sender Number */}
                  <td className="px-5 py-4 whitespace-nowrap font-mono text-slate-300">
                    {tx.senderNumber}
                  </td>

                  {/* Status */}
                  <td className="px-5 py-4 whitespace-nowrap">
                    {statusBadge(tx.status)}
                  </td>

                  {/* Raw SMS modal trigger */}
                  <td className="px-5 py-4 text-right whitespace-nowrap">
                    <button
                      onClick={() => setSelectedRawSms(tx)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>View Raw</span>
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Raw SMS Modal */}
      {selectedRawSms && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-500/15 text-amber-400">
                  <FileText className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-white">Raw Telecom Carrier SMS</h3>
                  <p className="text-[11px] text-slate-400">TrxID: {selectedRawSms.trxId}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedRawSms(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-200 leading-relaxed break-words">
                {selectedRawSms.rawMessage}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
                  <span className="text-slate-500 text-[10px] block">Provider & SIM Slot</span>
                  <span className="font-semibold text-slate-200">
                    {selectedRawSms.provider} (Slot {selectedRawSms.simSlot})
                  </span>
                </div>
                <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
                  <span className="text-slate-500 text-[10px] block">Received Timestamp</span>
                  <span className="font-semibold text-slate-200">
                    {new Date(selectedRawSms.receivedAt).toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  onClick={() => setSelectedRawSms(null)}
                  className="rounded-xl bg-slate-800 hover:bg-slate-700 px-5 py-2 text-xs font-semibold text-white transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
