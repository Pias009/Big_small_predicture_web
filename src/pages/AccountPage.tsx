import React, { useState } from 'react';
import { ChevronRight, Copy, Gamepad2, UserPlus, Headset, History, LogOut, RefreshCw, ShieldCheck, Wallet, ArrowDownToLine, ArrowUpFromLine, Volume2, VolumeX } from 'lucide-react';
import type { Bet } from '../types/game';
import type { Account } from '../auth/auth';
import { money } from '../ui/format';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { soundManager } from '../utils/audio';

interface AccountPageProps {
  account: Account;
  balance: number;
  bets: Bet[];
  onDeposit: () => void;
  onWithdraw: () => void;
  onRefresh: () => void;
  onPlay: () => void;
  onBetHistory: () => void;
  onSupport: () => void;
  onLogout: () => void;
  onCopied: () => void;
  onInvite: () => void;
  /** Short status for the invite row, e.g. "3 joined". */
  inviteHint?: string;
}

export const AccountPage: React.FC<AccountPageProps> = ({
  account,
  balance,
  bets,
  onDeposit,
  onWithdraw,
  onRefresh,
  onPlay,
  onBetHistory,
  onSupport,
  onLogout,
  onCopied,
  onInvite,
  inviteHint,
}) => {
  const [muted, setMuted] = useState(() => soundManager.getMuted());
  const uid = account.id.replace('acct-', '').slice(0, 8).toUpperCase();
  const settled = bets.filter((b) => b.status === 'won' || b.status === 'lost');
  const wins = settled.filter((b) => b.status === 'won').length;
  const net = settled.reduce((s, b) => s + (b.status === 'won' ? b.payout - b.amount : -b.amount), 0);

  const copyUid = async () => {
    try {
      await navigator.clipboard.writeText(uid);
      onCopied();
    } catch {
      /* clipboard unavailable */
    }
  };

  const rows: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void }[] = [
    { icon: <Gamepad2 className="h-5 w-5" />, label: 'Play WinGo', hint: 'Live now', onClick: onPlay },
    { icon: <History className="h-5 w-5" />, label: 'Bet history', hint: `${bets.length} bets`, onClick: onBetHistory },
    { icon: <UserPlus className="h-5 w-5" />, label: 'Invite friends', hint: inviteHint ?? 'Earn bonus', onClick: onInvite },
    { icon: <Headset className="h-5 w-5" />, label: 'Customer service', onClick: onSupport },
    {
      icon: muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />,
      label: 'Game sounds',
      hint: muted ? 'Off' : 'On',
      onClick: () => setMuted(soundManager.toggleMuted()),
    },
  ];

  return (
    <div className="min-h-screen bg-page pb-28">
      <div className="brand-bar relative overflow-hidden px-4 pb-24 pt-8">
        <span className="absolute -right-12 -top-10 h-44 w-44 rounded-full bg-white/20" />
        <span className="absolute right-24 top-24 h-16 w-16 rounded-full bg-white/15" />
        <div className="relative flex items-center gap-3">
          <span className="grid h-16 w-16 shrink-0 animate-glow place-items-center rounded-full bg-gradient-to-b from-gold-300 to-gold-600 font-display text-2xl font-black text-night ring-4 ring-white/70">
            {account.username.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-xl font-black">{account.username}</p>
            <button onClick={copyUid} className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-white/35 px-2.5 py-0.5 text-xs font-bold">
              UID | {uid} <Copy className="h-3 w-3" />
            </button>
            <p className="mt-1 text-xs font-medium text-white/80">
              {account.phone ?? account.email} · Joined {new Date(account.createdAt).toLocaleDateString()}
            </p>
          </div>
        </div>
      </div>

      <div className="relative -mt-16 space-y-3 px-3">
        <section className="card p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-ink-soft">Total balance</span>
            <button onClick={onRefresh} aria-label="Refresh balance" className="grid h-9 w-9 place-items-center rounded-full text-ink-mute hover:bg-page">
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
          <AnimatedNumber value={balance} format={(n) => money(n)} className="text-gold block font-display text-3xl font-black tabular" />
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { label: 'Wallet', icon: <Wallet className="h-6 w-6" />, cls: 'from-violet-500 to-violet-600', onClick: onRefresh },
              { label: 'Deposit', icon: <ArrowDownToLine className="h-6 w-6" />, cls: 'from-green-400 to-green-600 text-night', onClick: onDeposit },
              { label: 'Withdraw', icon: <ArrowUpFromLine className="h-6 w-6" />, cls: 'from-red-500 to-red-600', onClick: onWithdraw },
            ].map((a) => (
              <button key={a.label} onClick={a.onClick} className="flex flex-col items-center gap-1.5 rounded-2xl py-2 hover:bg-page">
                <span className={`grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-b shadow-lg ${a.cls.includes('text-') ? a.cls : `text-white ${a.cls}`}`}>{a.icon}</span>
                <span className="text-sm font-semibold text-ink">{a.label}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card grid grid-cols-3 divide-x divide-line py-3 text-center">
          <div>
            <p className={`font-display text-lg font-black tabular ${net > 0 ? 'text-green-400' : net < 0 ? 'text-red-400' : 'text-ink'}`}>
              {net >= 0 ? '+' : '-'}
              {money(Math.abs(net))}
            </p>
            <p className="text-xs text-ink-mute">Net result</p>
          </div>
          <div>
            <p className="font-display text-lg font-black tabular text-ink">{settled.length}</p>
            <p className="text-xs text-ink-mute">Bets settled</p>
          </div>
          <div>
            <p className="font-display text-lg font-black tabular text-ink">{settled.length ? Math.round((wins / settled.length) * 100) : 0}%</p>
            <p className="text-xs text-ink-mute">Win rate</p>
          </div>
        </section>

        <section className="card divide-y divide-line overflow-hidden">
          {rows.map((r) => (
            <button key={r.label} onClick={r.onClick} className="flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-page">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-100 text-brand-700">{r.icon}</span>
              <span className="flex-1 text-[15px] font-semibold text-ink">{r.label}</span>
              {r.hint && <span className="text-sm text-ink-mute">{r.hint}</span>}
              <ChevronRight className="h-5 w-5 text-ink-mute" />
            </button>
          ))}
        </section>

        <section className="card flex items-start gap-3 p-4">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-green-600" />
          <p className="text-sm text-ink-soft">
            18+ only. Set a budget before you play and take regular breaks. Your account is saved on this device.
          </p>
        </section>

        <button
          onClick={onLogout}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-red-400 text-base font-bold text-red-400 hover:bg-red-500/5"
        >
          <LogOut className="h-5 w-5" /> Log out
        </button>
      </div>
    </div>
  );
};
