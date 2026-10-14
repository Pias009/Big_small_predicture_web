import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { BookOpen, Headset, RefreshCw, Volume2, VolumeX, Wallet } from 'lucide-react';
import type { Bet, BetPick, IntervalSeconds, Round } from '../../types/game';
import { AppBar, IconButton, NoticeBar } from '../../ui/Bars';
import { Ball } from '../../ui/Ball';
import { INTERVAL_NAMES, money } from '../../ui/format';
import { periodOf, FIXED_ODDS } from '../../engine/wingo';
import { soundEffects, soundManager } from '../../utils/audio';
import { Sheet } from '../../ui/Sheet';
import { AnimatedNumber } from '../../ui/AnimatedNumber';
import { BetSheet, MULTIPLIERS } from './BetSheet';
import { HistoryTabs, type HistoryTab } from './HistoryTabs';

interface WinGoPageProps {
  balance: number;
  intervals: IntervalSeconds[];
  activeInterval: IntervalSeconds;
  intervalTimers: Record<IntervalSeconds, number>;
  round?: Round;
  history: Round[];
  myBets: Bet[];
  notice: string;
  onSelectInterval: (s: IntervalSeconds) => void;
  onPlaceBet: (pick: BetPick, amount: number) => void;
  onBack: () => void;
  onDeposit: () => void;
  onWithdraw: () => void;
  onRefresh: () => void;
  onSupport: () => void;
  onNoticeDetail: () => void;
}

/** Analog clock face used on the table tabs. */
const ClockIcon: React.FC<{ on: boolean }> = ({ on }) => (
  <svg viewBox="0 0 40 40" className="h-11 w-11" aria-hidden>
    <circle cx="20" cy="20" r="18" fill={on ? '#fff1b8' : '#2c2160'} />
    <circle cx="20" cy="20" r="14" fill={on ? '#ffd23f' : '#4a3d8c'} stroke={on ? '#fff' : '#7a6cc4'} strokeWidth="2" />
    <path d="M20 20V11M20 20l6 4" stroke={on ? '#1d1a2f' : '#cfc6f2'} strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="20" cy="20" r="2" fill={on ? '#1d1a2f' : '#cfc6f2'} />
  </svg>
);

const DigitTile: React.FC<{ v: string; cut?: boolean; hot?: boolean }> = ({ v, cut, hot }) => (
  <span
    className={`relative grid h-10 w-8 place-items-center overflow-hidden rounded-md bg-black/45 font-display text-[26px] font-black leading-none ring-1 transition-colors ${
      hot ? 'text-gold-300 ring-gold-300/70 [text-shadow:0_0_12px_rgb(255_210_63/0.9)]' : 'text-white ring-white/25 [text-shadow:0_0_10px_rgb(255_255_255/0.6)]'
    }`}
    style={cut ? { clipPath: 'polygon(0 0, 100% 0, 100% 78%, 78% 100%, 0 100%)' } : undefined}
  >
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={v} initial={{ y: -16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 16, opacity: 0 }} transition={{ duration: 0.25 }}>
        {v}
      </motion.span>
    </AnimatePresence>
  </span>
);

export const WinGoPage: React.FC<WinGoPageProps> = ({
  balance,
  intervals,
  activeInterval,
  intervalTimers,
  round,
  history,
  myBets,
  notice,
  onSelectInterval,
  onPlaceBet,
  onBack,
  onDeposit,
  onWithdraw,
  onRefresh,
  onSupport,
  onNoticeDetail,
}) => {
  const [muted, setMuted] = useState(() => soundManager.getMuted());
  const [pick, setPick] = useState<BetPick | null>(null);
  const [multiplier, setMultiplier] = useState(1);
  const [tab, setTab] = useState<HistoryTab>('game');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [randomFlash, setRandomFlash] = useState<number | null>(null);
  const randomTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const [winFlash, setWinFlash] = useState<number | null>(null);
  const latestId = history[0]?.id;
  const seenLatest = useRef(latestId);
  useEffect(() => {
    if (!latestId || latestId === seenLatest.current) return;
    const first = seenLatest.current === undefined;
    seenLatest.current = latestId;
    if (first) return;
    setWinFlash(history[0].winning_digit ?? null);
    const t = setTimeout(() => setWinFlash(null), 2600);
    return () => clearTimeout(t);
  }, [latestId, history]);
  // Switching tables shouldn't flash the other table's last result
  useEffect(() => {
    seenLatest.current = history[0]?.id;
    setWinFlash(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeInterval]);

  const remaining = intervalTimers[activeInterval] ?? activeInterval;
  const hot = remaining <= 10;
  const locked = remaining <= 5;
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');

  const periodFor = useMemo(() => {
    const map = new Map<string, Round>();
    history.forEach((r) => map.set(r.id, r));
    if (round) map.set(round.id, round);
    return (id: string) => {
      const r = map.get(id);
      return r ? periodOf(r) : `#${id.slice(0, 8).toUpperCase()}`;
    };
  }, [history, round]);

  const choose = (p: BetPick) => {
    if (locked) return;
    soundEffects.click();
    setPick(p);
  };

  // "Random" flickers across the numbers, then opens the sheet on one
  const randomPick = () => {
    if (locked || randomTimer.current) return;
    let steps = 0;
    randomTimer.current = setInterval(() => {
      const d = Math.floor(Math.random() * 10);
      setRandomFlash(d);
      soundEffects.chip();
      if (++steps >= 9) {
        clearInterval(randomTimer.current!);
        randomTimer.current = null;
        setTimeout(() => {
          setRandomFlash(null);
          setPick(`N${d}` as BetPick);
        }, 250);
      }
    }, 90);
  };

  const refresh = () => {
    setSpinning(true);
    onRefresh();
    setTimeout(() => setSpinning(false), 700);
  };

  return (
    <div className="min-h-screen bg-page pb-8">
      <AppBar
        onBack={onBack}
        right={
          <>
            <IconButton label="Customer service" onClick={onSupport} onBrand>
              <Headset className="h-6 w-6" />
            </IconButton>
            <IconButton
              label={muted ? 'Turn sound on' : 'Turn sound off'}
              onBrand
              onClick={() => {
                const next = soundManager.toggleMuted();
                setMuted(next);
                if (!next) soundEffects.click();
              }}
            >
              {muted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}
            </IconButton>
          </>
        }
      />

      {/* Wallet over a curved brand backdrop */}
      <div className="relative">
        <div className="brand-bar absolute inset-x-0 top-0 h-40 rounded-b-[44px]" />
        <div className="relative space-y-3 px-3 pt-3">
          <section aria-label="Wallet" className="card px-4 pb-4 pt-4 text-center">
            <div className="flex items-center justify-center gap-2">
              <AnimatedNumber value={balance} format={(n) => money(n)} className="text-gold font-display text-[30px] font-black tabular" />
              <button onClick={refresh} aria-label="Refresh balance" className="grid h-9 w-9 place-items-center rounded-full text-ink-mute hover:bg-page">
                <RefreshCw className={`h-5 w-5 ${spinning ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-ink-soft">
              <Wallet className="h-4 w-4 text-brand-500" /> Wallet balance
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                onClick={onWithdraw}
                className="h-12 rounded-full bg-gradient-to-b from-red-500 to-red-600 text-lg font-extrabold text-white shadow-[0_0_22px_-6px_rgb(255_61_99/0.9)] active:scale-[0.98]"
              >
                Withdraw
              </button>
              <button
                onClick={onDeposit}
                className="shine h-12 rounded-full bg-gradient-to-b from-green-400 to-green-600 text-lg font-extrabold text-night shadow-[0_0_22px_-6px_rgb(77_255_166/0.9)] active:scale-[0.98]"
              >
                Deposit
              </button>
            </div>
          </section>

          <NoticeBar text={notice} onDetail={onNoticeDetail} />

          {/* Table tabs */}
          <nav aria-label="WinGo tables" className="card grid grid-cols-4 overflow-hidden p-1">
            {intervals.map((sec) => {
              const on = sec === activeInterval;
              return (
                <button
                  key={sec}
                  onClick={() => onSelectInterval(sec)}
                  aria-pressed={on}
                  className="relative flex flex-col items-center gap-0.5 rounded-2xl py-2"
                >
                  {on && <motion.span layoutId="wingo-tab" className="btn-brand absolute inset-0 rounded-2xl" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <span className="relative">
                    <ClockIcon on={on} />
                  </span>
                  <span className={`relative text-center text-[13px] font-semibold leading-tight ${on ? 'text-ink' : 'text-ink-mute'}`}>
                    WinGo
                    <br />
                    {INTERVAL_NAMES[sec]}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Ticket: rules + last results | countdown + period */}
          <section aria-label="Current period" className="brand-bar relative grid grid-cols-2 rounded-2xl p-3 shadow-[0_14px_34px_-12px_rgb(224_33_138/0.85)]">
            <span className="absolute left-1/2 top-0 h-3 w-5 -translate-x-1/2 -translate-y-px rounded-b-full bg-page" />
            <span className="absolute bottom-0 left-1/2 h-3 w-5 -translate-x-1/2 translate-y-px rounded-t-full bg-page" />
            <span className="absolute inset-y-3 left-1/2 border-l-2 border-dashed border-white/80" />
            <div className="pr-3">
              <button
                onClick={() => setRulesOpen(true)}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-full border-2 border-white/80 bg-white/10 text-[13px] font-bold transition-colors hover:bg-white/20"
              >
                <BookOpen className="h-4 w-4" /> How to play
              </button>
              <p className="mt-2 text-[13px] font-semibold">WinGo {INTERVAL_NAMES[activeInterval]}</p>
              <div className="mt-1.5 flex gap-1">
                {history.slice(0, 5).map((r) => (
                  <Ball key={r.id} digit={r.winning_digit ?? 0} size={27} />
                ))}
              </div>
            </div>
            <div className="flex flex-col items-end pl-3">
              <p className="text-[13px] font-bold">Time remaining</p>
              <div className="mt-1.5 flex items-center gap-1" aria-label={`${remaining} seconds remaining`}>
                <DigitTile v={mm[0]} hot={hot} />
                <DigitTile v={mm[1]} hot={hot} />
                <span className={`px-0.5 font-display text-2xl font-black ${hot ? 'animate-pulse text-gold-300' : ''}`}>:</span>
                <DigitTile v={ss[0]} hot={hot} />
                <DigitTile v={ss[1]} cut hot={hot} />
              </div>
              <p className="mt-2 font-display text-[15px] font-extrabold tabular tracking-tight">{round ? periodOf(round) : '—'}</p>
            </div>
          </section>

          {/* Bet board */}
          <section aria-label="Place a bet" className="card relative overflow-hidden p-3">
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  ['GREEN', 'Green', 'from-green-400 to-green-600 text-night shadow-[0_0_22px_-6px_rgb(77_255_166/0.9)]'],
                  ['VIOLET', 'Violet', 'from-violet-500 to-violet-600 text-white shadow-[0_0_22px_-6px_rgb(163_92_255/0.9)]'],
                  ['RED', 'Red', 'from-red-500 to-red-600 text-white shadow-[0_0_22px_-6px_rgb(255_61_99/0.9)]'],
                ] as const
              ).map(([p, label, cls]) => (
                <button
                  key={p}
                  onClick={() => choose(p)}
                  className={`h-12 rounded-bl-[18px] rounded-tr-[18px] rounded-br-md rounded-tl-md bg-gradient-to-b text-[17px] font-extrabold transition-transform hover:-translate-y-0.5 active:scale-95 ${cls}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-5 gap-x-2 gap-y-3 rounded-2xl bg-page p-3">
              {Array.from({ length: 10 }, (_, d) => (
                <motion.button
                  key={d}
                  onClick={() => choose(`N${d}` as BetPick)}
                  aria-label={`Bet on number ${d}`}
                  animate={
                    winFlash === d
                      ? { scale: [1, 1.25, 1, 1.25, 1.1], rotate: [0, -8, 8, -4, 0] }
                      : { scale: randomFlash === d ? 1.18 : 1, rotate: 0 }
                  }
                  transition={winFlash === d ? { duration: 1.4 } : { type: 'spring', stiffness: 500, damping: 20 }}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.9 }}
                  className="grid place-items-center"
                >
                  <Ball
                    digit={d}
                    size={54}
                    className={
                      winFlash === d
                        ? 'ring-4 ring-gold-300 shadow-[0_0_24px_6px_rgb(255_210_63/0.7)]'
                        : randomFlash === d
                        ? 'ring-4 ring-accent-400 shadow-[0_0_18px_4px_rgb(62_230_255/0.6)]'
                        : ''
                    }
                  />
                </motion.button>
              ))}
            </div>

            <div className="mt-3 flex items-center gap-1">
              <button
                onClick={randomPick}
                className="h-10 shrink-0 rounded-xl border-2 border-red-500 px-2.5 text-sm font-semibold text-red-500 hover:bg-red-500/5"
              >
                Random
              </button>
              <div className="flex min-w-0 flex-1 gap-1">
                {MULTIPLIERS.map((m) => (
                  <button
                    key={m}
                    onClick={() => setMultiplier(m)}
                    aria-pressed={multiplier === m}
                    className={`h-10 min-w-0 flex-1 rounded-xl text-sm font-semibold transition-colors ${
                      multiplier === m ? 'bg-gradient-to-b from-green-400 to-green-600 text-night shadow-[0_0_14px_-2px_rgb(77_255_166/0.8)]' : 'bg-page text-ink-mute hover:text-ink'
                    }`}
                  >
                    X{m}
                  </button>
                ))}
              </div>
            </div>

            <div className="shine mt-3 flex h-12 overflow-hidden rounded-full shadow-[0_0_24px_-8px_rgb(255_143_31/0.7),0_0_24px_-8px_rgb(61_139_255/0.7)]">
              <button
                onClick={() => choose('BIG')}
                className="flex-1 bg-gradient-to-b from-big-500 to-big-600 text-lg font-extrabold text-white active:brightness-95"
              >
                Big <span className="text-sm font-semibold opacity-90">×{(round?.multiplier_big ?? 1.9).toFixed(2)}</span>
              </button>
              <button
                onClick={() => choose('SMALL')}
                className="flex-1 bg-gradient-to-b from-small-500 to-small-600 text-lg font-extrabold text-white active:brightness-95"
              >
                Small <span className="text-sm font-semibold opacity-90">×{(round?.multiplier_small ?? 1.9).toFixed(2)}</span>
              </button>
            </div>

            {/* Last 5 seconds: betting closed */}
            <AnimatePresence>
              {locked && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 z-10 flex items-center justify-center gap-4 bg-black/60 backdrop-blur-[2px]"
                  role="status"
                  aria-label={`Betting closed, ${remaining} seconds to the draw`}
                >
                  {ss.split('').map((c, i) => (
                    <span key={i} className="grid h-40 w-28 place-items-center rounded-2xl bg-white shadow-[0_0_40px_-4px_rgb(224_33_138/0.9)]">
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span
                          key={c + i}
                          initial={{ rotateX: -90, opacity: 0 }}
                          animate={{ rotateX: 0, opacity: 1 }}
                          exit={{ rotateX: 90, opacity: 0 }}
                          transition={{ duration: 0.3 }}
                          className="bg-gradient-to-b from-[#8b3dff] to-[#e0218a] bg-clip-text font-display text-[120px] font-black leading-none text-transparent"
                        >
                          {c}
                        </motion.span>
                      </AnimatePresence>
                    </span>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          <HistoryTabs rounds={history} bets={myBets} periodFor={periodFor} tab={tab} onTab={setTab} />
        </div>
      </div>

      <BetSheet
        pick={pick}
        interval={activeInterval}
        balance={balance}
        defaultMultiplier={multiplier}
        onClose={() => setPick(null)}
        onRules={() => setRulesOpen(true)}
        onConfirm={(p, amount) => {
          setPick(null);
          setTab('mine');
          onPlaceBet(p, amount);
        }}
      />

      <Sheet open={rulesOpen} onClose={() => setRulesOpen(false)} title="How to play">
        <div className="max-h-[60vh] space-y-3 overflow-y-auto px-4 py-4 text-sm leading-relaxed text-ink-soft">
          <p>
            A number from <b className="text-ink">0 to 9</b> is drawn every {INTERVAL_NAMES[activeInterval]}. Betting closes 5 seconds before
            the draw.
          </p>
          <ul className="space-y-1.5">
            <li>
              <b className="text-green-600">Green</b> wins on 1, 3, 7, 9 (×{FIXED_ODDS.GREEN}); on 5 it pays ×{FIXED_ODDS.COLOR_ON_VIOLET}.
            </li>
            <li>
              <b className="text-red-400">Red</b> wins on 2, 4, 6, 8 (×{FIXED_ODDS.RED}); on 0 it pays ×{FIXED_ODDS.COLOR_ON_VIOLET}.
            </li>
            <li>
              <b className="text-violet-400">Violet</b> wins on 0 or 5 (×{FIXED_ODDS.VIOLET}).
            </li>
            <li>
              <b className="text-ink">Number</b> wins when it is drawn exactly (×{FIXED_ODDS.NUMBER}).
            </li>
            <li>
              <b className="text-big-400">Big</b> (5–9) and <b className="text-small-400">Small</b> (0–4) pay the live odds shown on the buttons,
              set by how much everyone has bet on each side.
            </li>
          </ul>
          <p>Total stake = amount × quantity × multiplier. Play responsibly, 18+ only.</p>
        </div>
      </Sheet>
    </div>
  );
};
