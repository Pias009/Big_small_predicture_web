import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, Pause, Play, Scale, Sliders } from 'lucide-react';
import type { IntervalSeconds } from '../types/game';
import type { TableSettings } from '../live/board';
import { money } from '../ui/format';

export interface SharedTableProps {
  settings: TableSettings | null;
  /** Set when the live table isn't really shared (no database). */
  storageProblem: string | null;
  /** Resolves with an error message, or null when saved. */
  onUpdate: (patch: { interval?: IntervalSeconds; paused?: boolean; maxStake?: number | null; payoutCap?: number | null }) => Promise<string | null>;
}

const LimitField: React.FC<{
  id: string;
  label: string;
  hint: string;
  value: number | null;
  onSave: (v: number | null) => Promise<string | null>;
}> = ({ id, label, hint, value, onSave }) => {
  const [draft, setDraft] = useState(value ? String(value) : '');
  const [state, setState] = useState<{ busy?: boolean; error?: string | null; saved?: boolean }>({});
  useEffect(() => setDraft(value ? String(value) : ''), [value]);

  const save = async (v: number | null) => {
    setState({ busy: true });
    const error = await onSave(v);
    setState({ error, saved: !error });
  };

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400 sm:text-xs">
        {label}
      </label>
      <p className="mb-2 text-[11px] text-slate-500">{hint}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(draft ? Number(draft) : null);
        }}
        className="flex gap-2"
      >
        <span className="flex h-11 min-w-0 flex-1 items-center gap-1 rounded-xl border border-slate-700 bg-slate-950 px-3 focus-within:border-amber-500">
          <span className="font-mono text-sm text-slate-500">৳</span>
          <input
            id={id}
            inputMode="numeric"
            value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 10))}
            placeholder="No limit"
            className="w-full min-w-0 bg-transparent font-mono text-sm text-slate-100 outline-none placeholder:text-slate-600"
          />
        </span>
        <button disabled={state.busy} className="h-11 shrink-0 rounded-xl bg-amber-500 px-4 text-xs font-bold text-slate-950 disabled:opacity-60">
          Save
        </button>
        {value !== null && (
          <button
            type="button"
            disabled={state.busy}
            onClick={() => save(null)}
            className="h-11 shrink-0 rounded-xl border border-slate-700 px-3 text-xs font-bold text-slate-300 disabled:opacity-60"
          >
            Clear
          </button>
        )}
      </form>
      <p className="mt-1.5 min-h-4 text-[11px]" aria-live="polite">
        {state.error ? (
          <span className="text-rose-400">{state.error}</span>
        ) : state.saved ? (
          <span className="text-emerald-400">Saved</span>
        ) : (
          <span className="text-slate-500">{value ? `Current: ${money(value, 0)}` : 'Currently no limit'}</span>
        )}
      </p>
    </div>
  );
};

/**
 * Admin controls for the shared clock-mode table (Vercel). Results come from the draw, so there is
 * nothing to steer; what the operator controls is whether the table takes bets and how big they get.
 */
export const SharedTableControls: React.FC<SharedTableProps & { activeInterval: IntervalSeconds }> = ({
  activeInterval,
  settings,
  storageProblem,
  onUpdate,
}) => {
  const paused = !!settings?.paused[activeInterval];
  const [pauseState, setPauseState] = useState<{ busy?: boolean; error?: string | null }>({});

  const togglePause = async () => {
    setPauseState({ busy: true });
    setPauseState({ error: await onUpdate({ interval: activeInterval, paused: !paused }) });
  };

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 shadow-lg sm:p-5 lg:col-span-5">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200 sm:text-sm">
          <Sliders className="h-4 w-4 text-amber-400" />
          Table controls
        </h3>
        <span
          className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
            paused ? 'border border-rose-800 bg-rose-950 text-rose-300' : 'border border-emerald-800 bg-emerald-950 text-emerald-300'
          }`}
        >
          {settings ? (paused ? 'PAUSED' : 'OPEN') : '…'}
        </span>
      </div>

      {storageProblem && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {storageProblem}
        </p>
      )}

      <div>
        <button
          onClick={togglePause}
          disabled={!settings || pauseState.busy}
          className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold transition-colors disabled:opacity-60 ${
            paused
              ? 'border-emerald-400 bg-emerald-600 text-white hover:bg-emerald-500'
              : 'border-rose-800/80 bg-rose-950/40 text-rose-300 hover:bg-rose-900/50'
          }`}
        >
          {paused ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4 fill-current" />}
          {paused ? `Resume betting (${activeInterval}s)` : `Pause betting (${activeInterval}s)`}
        </button>
        <p className="mt-1.5 text-[11px] text-slate-500">
          {pauseState.error ? (
            <span className="text-rose-400">{pauseState.error}</span>
          ) : paused ? (
            'New bets on this table are refused. Bets already placed still settle on the next draw.'
          ) : (
            'Stops new bets on this table for every player until you resume.'
          )}
        </p>
      </div>

      <LimitField
        id="max-stake"
        label="Maximum stake per bet"
        hint="Applies to every table. Larger bets are refused."
        value={settings?.maxStake ?? null}
        onSave={(v) => onUpdate({ maxStake: v })}
      />
      <LimitField
        id="payout-cap"
        label="Payout cap per period"
        hint="If a bet would let one period pay out more than this in the worst case, it's refused and the player is asked to bet on the next period."
        value={settings?.payoutCap ?? null}
        onSave={(v) => onUpdate({ payoutCap: v })}
      />

      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[11px] text-slate-400">
        <p className="flex items-start gap-2">
          <Scale className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
          Results come from the shared draw, the same for every player, and can't be changed. The house earns from the fixed odds
          (Big/Small ×1.94).
        </p>
        <p className="flex items-start gap-2">
          <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
          No bots: the live feed only shows real players' bets.
        </p>
        <p className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
          Changes reach every player within a few seconds.
        </p>
      </div>
    </div>
  );
};
