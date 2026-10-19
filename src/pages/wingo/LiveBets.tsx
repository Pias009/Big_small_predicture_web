import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Radio, Users } from 'lucide-react';
import type { BetPick } from '../../types/game';
import type { LiveBoard } from '../../live/board';
import { isNumberPick, pickLabel } from '../../engine/wingo';
import { Ball } from '../../ui/Ball';
import { money } from '../../ui/format';

const PICK_STYLE: Record<string, string> = {
  BIG: 'bg-big-500 text-white',
  SMALL: 'bg-small-500 text-white',
  GREEN: 'bg-green-500 text-night',
  RED: 'bg-red-500 text-white',
  VIOLET: 'bg-violet-500 text-white',
};

const PickChip: React.FC<{ pick: BetPick }> = ({ pick }) =>
  isNumberPick(pick) ? (
    <Ball digit={Number(pick.slice(1))} size={24} />
  ) : (
    <span className={`inline-block min-w-[52px] rounded-md px-2 py-0.5 text-center text-xs font-bold ${PICK_STYLE[pick]}`}>{pickLabel(pick)}</span>
  );

const ago = (at: number) => {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ago`;
};

/** Everyone's bets on the current period, live, with the Big/Small split and last period's winners. */
export const LiveBets: React.FC<{ board: LiveBoard | null; myBetIds: Set<string> }> = ({ board, myBetIds }) => {
  const t = board?.totals;
  const sizeTotal = (t?.big ?? 0) + (t?.small ?? 0);
  const bigShare = sizeTotal ? (t!.big / sizeTotal) * 100 : 50;

  return (
    <section aria-label="Live bets" className="card overflow-hidden">
      <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
        <h2 className="flex items-center gap-2 font-display text-base font-black text-ink">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75 motion-reduce:hidden" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-400" />
          </span>
          Live bets
        </h2>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-green-500/15 px-2.5 py-1 text-xs font-bold text-green-400">
          <Users className="h-3.5 w-3.5" /> {board?.online ?? 0} online
        </span>
      </div>

      {board?.table?.paused && (
        <p role="status" className="mx-4 mb-2 rounded-xl bg-red-500/15 px-3 py-2 text-sm font-semibold text-red-400">
          Betting on this table is paused right now. Please try again later.
        </p>
      )}

      <div className="px-4">
        <p className="text-sm text-ink-mute">
          This period: <b className="text-ink">{t?.players ?? 0}</b> {t?.players === 1 ? 'player' : 'players'} ·{' '}
          <b className="tabular text-gold-300">{money(t?.amount ?? 0)}</b>
        </p>
        <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-line" aria-hidden>
          <motion.span className="bg-big-500" animate={{ width: `${bigShare}%` }} transition={{ duration: 0.4 }} />
          <motion.span className="bg-small-500" animate={{ width: `${100 - bigShare}%` }} transition={{ duration: 0.4 }} />
        </div>
        <div className="mt-1 flex justify-between text-xs font-semibold tabular">
          <span className="text-big-400">Big {money(t?.big ?? 0, 0)}</span>
          <span className="text-small-400">Small {money(t?.small ?? 0, 0)}</span>
        </div>
      </div>

      <ul className="mt-2 max-h-[340px] divide-y divide-line overflow-y-auto">
        <AnimatePresence initial={false}>
          {board?.bets.map((b) => {
            const mine = myBetIds.has(b.id);
            return (
              <motion.li
                key={b.id}
                layout
                initial={{ opacity: 0, x: -20, backgroundColor: 'rgb(77 255 166 / 0.12)' }}
                animate={{ opacity: 1, x: 0, backgroundColor: 'rgb(77 255 166 / 0)' }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.5 }}
                className="flex items-center gap-3 px-4 py-2.5"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-100 font-display text-sm font-black text-brand-700">
                  {b.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 truncate text-sm font-semibold text-ink">
                    {b.name}
                    {mine && <span className="rounded bg-gold-400 px-1.5 text-[10px] font-black text-night">YOU</span>}
                  </span>
                  <span className="block text-xs text-ink-mute">{ago(b.at)}</span>
                </span>
                <PickChip pick={b.choice} />
                <span className="w-20 text-right text-sm font-bold tabular text-ink">{money(b.amount, 0)}</span>
              </motion.li>
            );
          })}
        </AnimatePresence>
        {board && board.bets.length === 0 && (
          <li className="flex flex-col items-center gap-1 px-4 py-6 text-center">
            <Radio className="h-7 w-7 text-ink-mute" />
            <span className="text-sm text-ink-mute">No bets yet this period. Be the first!</span>
          </li>
        )}
        {!board && <li className="px-4 py-6 text-center text-sm text-ink-mute">Connecting to the live table…</li>}
      </ul>

      {board?.last && (
        <div className="flex items-center gap-2 border-t border-line bg-page/60 px-4 py-2.5 text-xs text-ink-soft">
          <span>Last period</span>
          <Ball digit={board.last.digit} size={20} />
          <span>
            <b className="text-ink">{board.last.winners}</b> {board.last.winners === 1 ? 'winner' : 'winners'} ·{' '}
            <b className="tabular text-green-400">{money(board.last.paidOut)}</b> paid of {money(board.last.totals.amount)} staked
          </span>
        </div>
      )}
    </section>
  );
};
