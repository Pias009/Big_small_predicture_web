import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Bell, BellRing, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { Sheet } from './Sheet';
import { GameArt } from './GameArt';
import type { GameTile } from './catalog';
import { money, CURRENCY } from './format';

/* ------------------------------------------------------------------ deposit */

export const DepositSheet: React.FC<{ open: boolean; onClose: () => void; onDeposit: (n: number) => void; balance: number }> = ({
  open,
  onClose,
  onDeposit,
  balance,
}) => {
  const [amount, setAmount] = useState(500);
  const presets = [100, 200, 500, 1000, 2000, 5000];
  return (
    <Sheet open={open} onClose={onClose} title="Deposit">
      <div className="space-y-4 p-4">
        <div className="shine rounded-2xl bg-gradient-to-r from-green-400 to-green-600 p-4 text-night">
          <p className="text-sm font-medium text-night/80">Wallet balance</p>
          <p className="font-display text-2xl font-black tabular">{money(balance)}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {presets.map((p) => (
            <button
              key={p}
              onClick={() => setAmount(p)}
              aria-pressed={amount === p}
              className={`h-12 rounded-xl border-2 text-base font-bold tabular transition-colors ${
                amount === p ? 'border-green-400 bg-green-500/15 text-green-400' : 'border-line text-ink hover:border-green-400'
              }`}
            >
              {money(p, 0)}
            </button>
          ))}
        </div>
        <label className="flex h-12 items-center gap-1 rounded-xl border-2 border-line px-4 focus-within:border-green-500">
          <span className="text-lg font-bold text-ink-mute">{CURRENCY}</span>
          <span className="sr-only">Amount</span>
          <input
            inputMode="numeric"
            value={amount || ''}
            onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, '')) || 0)}
            placeholder="Enter amount"
            className="w-full bg-transparent text-lg font-bold tabular text-ink outline-none"
          />
        </label>
        <p className="text-xs text-ink-mute">Apex runs on test credits. They are added instantly and have no cash value.</p>
        <button
          disabled={amount <= 0}
          onClick={() => {
            onDeposit(amount);
            onClose();
          }}
          className="shine h-12 w-full rounded-full bg-gradient-to-b from-green-400 to-green-600 text-lg font-extrabold text-night shadow-[0_0_22px_-6px_rgb(77_255_166/0.9)] disabled:opacity-50"
        >
          Deposit {money(amount, 0)}
        </button>
      </div>
    </Sheet>
  );
};

/* ------------------------------------------------------------------ simple info sheet */

export const InfoSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  action?: { label: string; onClick: () => void };
}> = ({ open, onClose, title, icon, children, action }) => (
  <Sheet open={open} onClose={onClose} title={title}>
    <div className="space-y-4 p-5 text-center">
      {icon && <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand-100 text-brand-600">{icon}</div>}
      <div className="text-sm leading-relaxed text-ink-soft">{children}</div>
      <button
        onClick={action?.onClick ?? onClose}
        className="btn-brand h-12 w-full rounded-full text-base font-extrabold"
      >
        {action?.label ?? 'OK'}
      </button>
    </div>
  </Sheet>
);

/* ------------------------------------------------------------------ coming soon */

const NOTIFY_KEY = 'apex_notify_games';
const readNotify = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(NOTIFY_KEY) || '[]');
  } catch {
    return [];
  }
};

export const SoonSheet: React.FC<{
  item: GameTile | { name: string } | null;
  onClose: () => void;
  onPlay: () => void;
  onNotified: (name: string) => void;
}> = ({ item, onClose, onPlay, onNotified }) => {
  const [list, setList] = useState<string[]>(readNotify);
  const key = item ? item.name : '';
  const on = list.includes(key);
  const toggle = () => {
    const next = on ? list.filter((k) => k !== key) : [...list, key];
    setList(next);
    try {
      localStorage.setItem(NOTIFY_KEY, JSON.stringify(next));
    } catch {
      /* convenience only */
    }
    if (!on) onNotified(key);
  };
  const tile = item && 'id' in item ? item : null;

  return (
    <Sheet open={!!item} onClose={onClose} title={item?.name}>
      {item && (
        <div className="space-y-4 p-4">
          <div className={`relative aspect-[16/9] overflow-hidden rounded-2xl ${tile ? tile.bg : 'bg-[linear-gradient(120deg,#7a35e8,#ff5fa2)]'}`}>
            {tile && <GameArt kind={tile.id} />}
            <span className="btn-brand absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wider">
              Coming soon
            </span>
          </div>
          <p className="text-sm leading-relaxed text-ink-soft">
            {item.name} is being set up and opens soon. Turn on a reminder and WinGo is open while you wait.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={toggle}
              aria-pressed={on}
              className={`flex h-12 items-center justify-center gap-2 rounded-full border-2 text-sm font-bold ${
                on ? 'border-green-400 bg-green-500/15 text-green-400' : 'border-brand-400 text-brand-700'
              }`}
            >
              {on ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
              {on ? 'Reminder on' : 'Notify me'}
            </button>
            <button onClick={onPlay} className="btn-brand shine h-12 rounded-full text-sm font-extrabold">
              Play WinGo
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
};

/* ------------------------------------------------------------------ toast */

export const Toast: React.FC<{ note: { type: 'success' | 'error' | 'info'; message: string } | null }> = ({ note }) => (
  <AnimatePresence>
    {note && (
      <motion.div
        key={note.message}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.9 }}
        transition={{ type: 'spring', stiffness: 500, damping: 32 }}
        role="status"
        className="pointer-events-none fixed inset-0 z-[60] mx-auto flex max-w-[480px] items-center justify-center px-4"
      >
        <div
          className={`flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-lg ${
            note.type === 'success' ? 'bg-green-600' : note.type === 'error' ? 'bg-red-600' : 'bg-[#2a1f5c]'
          }`}
        >
          {note.type === 'success' ? <CheckCircle2 className="h-5 w-5" /> : note.type === 'error' ? <AlertCircle className="h-5 w-5" /> : <Info className="h-5 w-5" />}
          {note.message}
        </div>
      </motion.div>
    )}
  </AnimatePresence>
);
