import React, { useState } from 'react';
import {
  ArrowLeftRight,
  ShieldCheck,
  AlertOctagon,
  CheckCircle,
  Copy,
  Check,
  Clock,
  Sparkles,
  History,
  FileText,
  User,
  X,
  Send,
  Zap,
} from 'lucide-react';
import {
  type UserDepositDto,
  type SmsTransactionDto,
  type AuditLogDto,
  gatewayApi,
} from './api';
import { soundManager } from './sound';

interface ReconciliationHubTabProps {
  pendingDeposits: UserDepositDto[];
  unclaimedSms: SmsTransactionDto[];
  auditLogs: AuditLogDto[];
  loading: boolean;
  onRefresh: () => void;
}

export const ReconciliationHubTab: React.FC<ReconciliationHubTabProps> = ({
  pendingDeposits,
  unclaimedSms,
  auditLogs,
  loading,
  onRefresh,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Manual Force Match modal state
  const [selectedDeposit, setSelectedDeposit] = useState<UserDepositDto | null>(null);
  const [selectedSms, setSelectedSms] = useState<SmsTransactionDto | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  // Reject modal state
  const [rejectDepositId, setRejectDepositId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('Typo in TrxID / No matching SMS received after timeout');
  const [rejectLoading, setRejectLoading] = useState(false);

  // Show audit logs drawer
  const [showAuditDrawer, setShowAuditDrawer] = useState(false);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleExecuteManualMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeposit || !selectedSms) return;
    setMatchLoading(true);
    setMatchError(null);

    try {
      await gatewayApi.manualMatch({
        smsTransactionId: selectedSms.id,
        userDepositId: selectedDeposit.id,
        adminNote: adminNote.trim() || 'Manual force match approved by admin',
      });
      soundManager.playSuccessChime();
      setSelectedDeposit(null);
      setSelectedSms(null);
      setAdminNote('');
      onRefresh();
    } catch (err: any) {
      setMatchError(err.message || 'Manual match failed.');
    } finally {
      setMatchLoading(false);
    }
  };

  const handleExecuteReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectDepositId) return;
    setRejectLoading(true);

    try {
      await gatewayApi.rejectDeposit(rejectDepositId, rejectReason);
      setRejectDepositId(null);
      onRefresh();
    } catch (err: any) {
      alert(err.message || 'Reject failed');
    } finally {
      setRejectLoading(false);
    }
  };

  // Helper to detect if a pair has an amount or TrxID similarity match
  const isCandidateMatch = (deposit: UserDepositDto, sms: SmsTransactionDto) => {
    const trx1 = deposit.submittedTrxId.toUpperCase().trim();
    const trx2 = sms.trxId.toUpperCase().trim();
    const amountMatch = Math.abs(deposit.expectedAmount - Number(sms.amount)) < 0.01;
    const trxMatch = trx1 === trx2;
    // Fuzzy Trx: if last 6 chars match or contains
    const fuzzyTrx = trx1.slice(-6) === trx2.slice(-6) || trx1.includes(trx2) || trx2.includes(trx1);
    return trxMatch || (amountMatch && fuzzyTrx);
  };

  return (
    <div className="space-y-6">
      {/* Hub Header & Audit Trail Button */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <span>Deposit Matching & Conflict Resolver</span>
            <span className="rounded-full bg-cyan-500/10 px-2.5 py-0.5 text-xs font-semibold text-cyan-400 border border-cyan-500/20">
              Dual Reconciliation Engine
            </span>
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Split-screen comparator matching pending player claims against unclaimed operator SMS logs.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setShowAuditDrawer(true)}
            className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
          >
            <History className="h-4 w-4 text-slate-400" />
            <span>Audit Trail ({auditLogs.length})</span>
          </button>
        </div>
      </div>

      {/* Split-Screen Hub */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* LEFT COLUMN: Pending User Submissions */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
              <h3 className="text-sm font-bold text-white">Pending User Submissions</h3>
              <span className="rounded-md bg-amber-500/15 text-amber-300 px-2 py-0.5 text-[10px] font-mono font-bold">
                {pendingDeposits.length} WAITING
              </span>
            </div>
            <span className="text-[11px] text-slate-500">Player submitted claims</span>
          </div>

          <div className="divide-y divide-slate-800/60 p-3 space-y-2 flex-1 max-h-[600px] overflow-y-auto">
            {pendingDeposits.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-xs">
                No user deposit claims currently waiting for SMS confirmation.
              </div>
            ) : (
              pendingDeposits.map((dep) => {
                const hasMatch = unclaimedSms.some((sms) => isCandidateMatch(dep, sms));
                const isSelected = selectedDeposit?.id === dep.id;

                return (
                  <div
                    key={dep.id}
                    className={`rounded-xl border p-4 transition-all ${
                      isSelected
                        ? 'border-cyan-500 bg-cyan-950/20 ring-1 ring-cyan-500'
                        : hasMatch
                        ? 'border-amber-500/50 bg-amber-950/10 shadow-[0_0_12px_rgba(245,158,11,0.1)]'
                        : 'border-slate-800/80 bg-slate-950/40 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base font-bold text-amber-400">
                            ৳{Number(dep.expectedAmount).toLocaleString()}
                          </span>
                          <span className="rounded px-1.5 py-0.5 text-[10px] font-bold border border-slate-700 bg-slate-800 text-slate-300">
                            {dep.provider}
                          </span>
                          {hasMatch && (
                            <span className="flex items-center gap-1 text-[10px] text-emerald-400 font-semibold bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded">
                              <Sparkles className="h-3 w-3" />
                              Match Found
                            </span>
                          )}
                        </div>

                        <p className="mt-1 text-xs text-slate-400 flex items-center gap-1 font-mono">
                          <span>Trx:</span>
                          <span className="font-bold text-slate-200">{dep.submittedTrxId}</span>
                          <button
                            onClick={() => handleCopy(dep.submittedTrxId, dep.id)}
                            className="text-slate-500 hover:text-white"
                          >
                            {copiedId === dep.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                          </button>
                        </p>

                        <p className="text-[11px] text-slate-500 mt-1">
                          User ID: <span className="text-slate-300 font-mono">{dep.userId}</span> • Target:{' '}
                          <span className="text-slate-300 font-mono">{dep.targetNumber}</span>
                        </p>
                      </div>

                      <div className="flex flex-col items-end gap-2">
                        <button
                          onClick={() => setSelectedDeposit(isSelected ? null : dep)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                            isSelected
                              ? 'bg-cyan-500 text-slate-950'
                              : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Select'}
                        </button>

                        <button
                          onClick={() => setRejectDepositId(dep.id)}
                          className="text-[11px] text-rose-400 hover:text-rose-300 font-medium"
                        >
                          Reject / Flag
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Unclaimed Operator SMS */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-cyan-400" />
              <h3 className="text-sm font-bold text-white">Unclaimed Operator SMS</h3>
              <span className="rounded-md bg-cyan-500/15 text-cyan-300 px-2 py-0.5 text-[10px] font-mono font-bold">
                {unclaimedSms.length} IN POOL
              </span>
            </div>
            <span className="text-[11px] text-slate-500">Device verified messages</span>
          </div>

          <div className="divide-y divide-slate-800/60 p-3 space-y-2 flex-1 max-h-[600px] overflow-y-auto">
            {unclaimedSms.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-xs">
                No unclaimed operator SMS in the pool. All incoming transactions have been reconciled!
              </div>
            ) : (
              unclaimedSms.map((sms) => {
                const isSelected = selectedSms?.id === sms.id;
                const matchesCurrentDeposit =
                  selectedDeposit && isCandidateMatch(selectedDeposit, sms);

                return (
                  <div
                    key={sms.id}
                    className={`rounded-xl border p-4 transition-all ${
                      isSelected
                        ? 'border-emerald-500 bg-emerald-950/20 ring-1 ring-emerald-500'
                        : matchesCurrentDeposit
                        ? 'border-emerald-500/60 bg-emerald-950/10 shadow-[0_0_12px_rgba(16,185,129,0.15)] animate-pulse'
                        : 'border-slate-800/80 bg-slate-950/40 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base font-bold text-emerald-400">
                            ৳{Number(sms.amount).toLocaleString()}
                          </span>
                          <span className="rounded px-1.5 py-0.5 text-[10px] font-bold border border-slate-700 bg-slate-800 text-slate-300">
                            {sms.provider}
                          </span>
                          {matchesCurrentDeposit && (
                            <span className="text-[10px] text-emerald-300 font-semibold bg-emerald-500/20 px-1.5 py-0.5 rounded">
                              Target Match
                            </span>
                          )}
                        </div>

                        <p className="mt-1 text-xs text-slate-400 flex items-center gap-1 font-mono">
                          <span>Trx:</span>
                          <span className="font-bold text-slate-200">{sms.trxId}</span>
                          <button
                            onClick={() => handleCopy(sms.trxId, sms.id)}
                            className="text-slate-500 hover:text-white"
                          >
                            {copiedId === sms.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                          </button>
                        </p>

                        <p className="text-[11px] text-slate-500 mt-1">
                          From: <span className="text-slate-300 font-mono">{sms.senderNumber}</span> •{' '}
                          {new Date(sms.receivedAt).toLocaleTimeString()}
                        </p>
                      </div>

                      <div>
                        <button
                          onClick={() => setSelectedSms(isSelected ? null : sms)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                            isSelected
                              ? 'bg-emerald-500 text-slate-950'
                              : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Select'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Manual Force Match Bottom Action Dock */}
      {selectedDeposit && selectedSms && (
        <div className="sticky bottom-4 z-20 rounded-2xl border border-amber-500/40 bg-slate-900/95 p-5 shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom duration-200">
          <form onSubmit={handleExecuteManualMatch} className="flex flex-col lg:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/15 text-amber-400">
                <ArrowLeftRight className="h-5 w-5" />
              </span>
              <div>
                <p className="text-xs font-bold text-white flex items-center gap-2">
                  <span>Reconcile & Force Match:</span>
                  <span className="text-amber-400 font-mono">
                    User Deposit ({selectedDeposit.submittedTrxId}) ↔ SMS ({selectedSms.trxId})
                  </span>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Will credit <strong>৳{Number(selectedSms.amount).toLocaleString()}</strong> to user{' '}
                  <span className="font-mono text-slate-200">{selectedDeposit.userId}</span> inside an atomic database transaction.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 w-full lg:w-auto">
              <input
                type="text"
                placeholder="Reason / Admin audit note (e.g., User made typo in last digit)..."
                required
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                className="flex-1 lg:w-80 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />

              <button
                type="submit"
                disabled={matchLoading}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110 active:scale-95 disabled:opacity-50 transition-all shrink-0"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{matchLoading ? 'Executing...' : 'Approve & Credit Balance'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedDeposit(null);
                  setSelectedSms(null);
                }}
                className="rounded-xl border border-slate-700 bg-slate-800 p-2 text-slate-400 hover:text-white"
                title="Cancel match selection"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </form>

          {matchError && (
            <p className="mt-2 text-xs text-rose-400 font-medium">{matchError}</p>
          )}
        </div>
      )}

      {/* Reject Modal */}
      {rejectDepositId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <form
            onSubmit={handleExecuteReject}
            className="relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <AlertOctagon className="h-5 w-5 text-rose-400" />
                <span>Reject & Flag Deposit Claim</span>
              </h3>
              <button
                type="button"
                onClick={() => setRejectDepositId(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Rejection Reason (Audit Logged)
              </label>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200 focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRejectDepositId(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-400 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={rejectLoading}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 px-5 py-2 text-xs font-bold text-white transition-colors"
              >
                {rejectLoading ? 'Rejecting...' : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audit Trail Drawer Modal */}
      {showAuditDrawer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl flex flex-col max-h-[80vh]">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-amber-400" />
                <h3 className="text-base font-bold text-white">Reconciliation Audit Trail</h3>
              </div>
              <button
                onClick={() => setShowAuditDrawer(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-3 flex-1">
              {auditLogs.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">No audit logs recorded yet.</p>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-amber-400">{log.action}</span>
                      <span className="text-[10px] text-slate-500">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-300">{log.adminNote || 'No description'}</p>
                    <p className="text-[10px] text-slate-500">
                      Performed by: <strong className="text-slate-400">{log.performedBy}</strong> • Target:{' '}
                      <span className="font-mono text-slate-400">{log.targetId}</span>
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
