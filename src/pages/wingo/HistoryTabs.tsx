import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Bet, Round } from '../../types/game';
import { colorsOf, periodOf, pickLabel, isNumberPick } from '../../engine/wingo';
import { digitTextStyle } from '../../ui/Ball';
import { money } from '../../ui/format';
import { pickTheme } from './BetSheet';

type Tab = 'game' | 'chart' | 'mine';
const PAGE = 10;

const DOT: Record<string, string> = { green: 'bg-green-500', red: 'bg-red-500', violet: 'bg-violet-500' };
const HEX: Record<string, string> = { green: '#1fd67c', red: '#ff3d63', violet: '#a35cff' };

const Pager: React.FC<{ page: number; pages: number; onPage: (p: number) => void }> = ({ page, pages, onPage }) => (
  <div className="flex items-center justify-center gap-4 py-3">
    <button
      onClick={() => onPage(page - 1)}
      disabled={page <= 1}
      aria-label="Previous page"
      className="btn-brand grid h-9 w-9 place-items-center rounded-lg disabled:opacity-40"
    >
      <ChevronLeft className="h-5 w-5" />
    </button>
    <span className="text-sm font-semibold tabular text-ink-soft">
      {page}/{pages}
    </span>
    <button
      onClick={() => onPage(page + 1)}
      disabled={page >= pages}
      aria-label="Next page"
      className="btn-brand grid h-9 w-9 place-items-center rounded-lg disabled:opacity-40"
    >
      <ChevronRight className="h-5 w-5" />
    </button>
  </div>
);

const GameHistory: React.FC<{ rounds: Round[] }> = ({ rounds }) => {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rounds.length / PAGE));
  const rows = rounds.slice((page - 1) * PAGE, page * PAGE);
  return (
    <div className="card overflow-hidden">
      <div className="brand-bar grid grid-cols-[1fr_3.5rem_4.5rem_3.5rem] px-3 py-3 text-center text-[13px] font-bold text-ink">
        <span className="text-left">Period</span>
        <span>Number</span>
        <span>Big Small</span>
        <span>Color</span>
      </div>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-mute">No draws yet</p>
      ) : (
        rows.map((r) => {
          const d = r.winning_digit ?? 0;
          return (
            <div key={r.id} className="grid grid-cols-[1fr_3.5rem_4.5rem_3.5rem] items-center border-b border-line px-3 py-2.5 text-center last:border-0">
              <span className="truncate text-left text-[13px] tabular text-ink-soft">{periodOf(r)}</span>
              <span className="font-display text-2xl font-black leading-none" style={digitTextStyle(d)}>
                {d}
              </span>
              <span className={`text-sm font-semibold ${d >= 5 ? 'text-big-400' : 'text-small-400'}`}>{d >= 5 ? 'Big' : 'Small'}</span>
              <span className="flex items-center justify-center gap-1">
                {colorsOf(d).map((c) => (
                  <span key={c} className={`h-3 w-3 rounded-full ${DOT[c]}`} />
                ))}
              </span>
            </div>
          );
        })
      )}
      {rounds.length > PAGE && <Pager page={page} pages={pages} onPage={setPage} />}
    </div>
  );
};

/** Trend chart: one row per draw, drawn number highlighted and joined by a line. */
const Chart: React.FC<{ rounds: Round[] }> = ({ rounds }) => {
  const rows = rounds.slice(0, 15);
  const W = 340;
  const ROW = 30;
  const X0 = 96; // first number column
  const COL = 20;
  const H = rows.length * ROW + 34;
  const pts = rows.map((r, i) => [X0 + (r.winning_digit ?? 0) * COL, 34 + i * ROW + ROW / 2]);

  const counts = useMemo(() => {
    const c = Array(10).fill(0);
    rounds.forEach((r) => c[r.winning_digit ?? 0]++);
    return c;
  }, [rounds]);

  if (!rows.length) return <div className="card py-10 text-center text-sm text-ink-mute">No draws yet</div>;

  return (
    <div className="card overflow-hidden">
      <div className="brand-bar flex justify-between px-3 py-3 text-[13px] font-bold text-ink">
        <span>Period</span>
        <span>Number trend</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Trend of the last draws">
        {/* Column header: frequency over the loaded history */}
        {counts.map((n, d) => (
          <g key={d}>
            <text x={X0 + d * COL} y={14} textAnchor="middle" fontSize="10" fontWeight="700" fill="#cfc6f2">
              {d}
            </text>
            <text x={X0 + d * COL} y={26} textAnchor="middle" fontSize="8" fill="#a49ad0">
              {n}
            </text>
          </g>
        ))}
        {rows.map((r, i) =>
          i % 2 === 0 ? <rect key={`s${i}`} x="0" y={34 + i * ROW} width={W} height={ROW} fill="#ffffff" fillOpacity="0.035" /> : null
        )}
        <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#ff5cb8" strokeWidth="1.8" strokeLinejoin="round" />
        {rows.map((r, i) => {
          const y = 34 + i * ROW + ROW / 2;
          const d = r.winning_digit ?? 0;
          const big = d >= 5;
          return (
            <g key={r.id}>
              <text x="8" y={y + 4} fontSize="10" fill="#cfc6f2" fontFamily="JetBrains Mono, monospace">
                {periodOf(r).slice(-6)}
              </text>
              {Array.from({ length: 10 }, (_, k) =>
                k === d ? null : (
                  <g key={k}>
                    <circle cx={X0 + k * COL} cy={y} r="7.5" fill="none" stroke="#3d3170" />
                    <text x={X0 + k * COL} y={y + 3} textAnchor="middle" fontSize="8" fill="#7a70a8">
                      {k}
                    </text>
                  </g>
                )
              )}
              <circle cx={X0 + d * COL} cy={y} r="9" fill={HEX[colorsOf(d)[0]]} />
              <text x={X0 + d * COL} y={y + 3.5} textAnchor="middle" fontSize="10" fontWeight="800" fill="#fff">
                {d}
              </text>
              <circle cx={W - 14} cy={y} r="9" fill={big ? '#ff8f1f' : '#3d8bff'} />
              <text x={W - 14} y={y + 3.5} textAnchor="middle" fontSize="10" fontWeight="800" fill="#fff">
                {big ? 'B' : 'S'}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const MyHistory: React.FC<{ bets: Bet[]; periodFor: (roundId: string) => string }> = ({ bets, periodFor }) => {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(bets.length / PAGE));
  const rows = bets.slice((page - 1) * PAGE, page * PAGE);
  if (!bets.length)
    return (
      <div className="card px-6 py-10 text-center">
        <p className="font-display text-base font-bold text-ink">No bets yet</p>
        <p className="mt-1 text-sm text-ink-mute">Pick a colour, number or Big/Small to place your first bet.</p>
      </div>
    );
  return (
    <div className="card divide-y divide-line overflow-hidden">
      {rows.map((b) => {
        const theme = pickTheme(b.choice);
        const won = b.status === 'won';
        const pending = b.status === 'pending';
        return (
          <div key={b.id} className="flex items-center gap-3 px-3 py-3">
            <span
              className={`grid h-11 min-w-11 place-items-center rounded-xl bg-gradient-to-b px-1.5 font-display text-sm font-extrabold ${theme.text} ${theme.button}`}
            >
              {isNumberPick(b.choice) ? pickLabel(b.choice) : pickLabel(b.choice)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-semibold tabular text-ink">{periodFor(b.round_id)}</span>
              <span className="text-xs text-ink-mute">
                {new Date(b.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>
            <div className="text-right leading-tight">
              <span
                className={`inline-block rounded-md border px-2 py-0.5 text-xs font-bold ${
                  pending
                    ? 'border-brand-400 text-brand-700'
                    : won
                    ? 'border-green-500 text-green-600'
                    : b.status === 'refunded'
                    ? 'border-line text-ink-mute'
                    : 'border-red-500 text-red-400'
                }`}
              >
                {pending ? 'Pending' : won ? 'Succeed' : b.status === 'refunded' ? 'Refunded' : 'Failed'}
              </span>
              <span className={`mt-1 block text-sm font-bold tabular ${won ? 'text-green-400' : pending ? 'text-ink' : 'text-red-400'}`}>
                {won ? `+${money(b.payout)}` : pending ? money(b.amount) : `-${money(b.amount)}`}
              </span>
            </div>
          </div>
        );
      })}
      {bets.length > PAGE && <Pager page={page} pages={pages} onPage={setPage} />}
    </div>
  );
};

export const HistoryTabs: React.FC<{
  rounds: Round[];
  bets: Bet[];
  periodFor: (roundId: string) => string;
  tab: Tab;
  onTab: (t: Tab) => void;
}> = ({ rounds, bets, periodFor, tab, onTab }) => (
  <section aria-label="History">
    <div role="tablist" className="mb-3 grid grid-cols-3 gap-2">
      {(
        [
          ['game', 'Game history'],
          ['chart', 'Chart'],
          ['mine', 'My history'],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          role="tab"
          aria-selected={tab === id}
          onClick={() => onTab(id)}
          className={`h-11 rounded-xl text-[15px] font-bold transition-colors ${
            tab === id ? 'btn-brand' : 'card text-ink-mute hover:text-ink'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
    {tab === 'game' && <GameHistory rounds={rounds} />}
    {tab === 'chart' && <Chart rounds={rounds} />}
    {tab === 'mine' && <MyHistory bets={bets} periodFor={periodFor} />}
  </section>
);

export type HistoryTab = Tab;
