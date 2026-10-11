import React from 'react';
import { Flame, PieChart, TrendingUp, BarChart2 } from 'lucide-react';
import type { Round, IntervalSeconds } from '../types/game';

interface RoadmapTrendsProps {
  rounds: Round[];
  intervalSeconds: IntervalSeconds;
}

export const RoadmapTrends: React.FC<RoadmapTrendsProps> = ({ rounds }) => {
  const settled = rounds.filter((r) => r.winning_choice !== null).slice(0, 30);

  const bigCount = settled.filter((r) => r.winning_choice === 'BIG').length;
  const smallCount = settled.filter((r) => r.winning_choice === 'SMALL').length;
  const total = settled.length || 1;

  const bigPercent = Math.round((bigCount / total) * 100);
  const smallPercent = 100 - bigPercent;

  // Calculate current streak
  let currentStreakChoice = settled[0]?.winning_choice ?? null;
  let currentStreakCount = 0;
  for (const r of settled) {
    if (r.winning_choice === currentStreakChoice) {
      currentStreakCount++;
    } else {
      break;
    }
  }

  // Bead Matrix: group into columns of 5 items
  const matrixCols: Round[][] = [];
  let tempCol: Round[] = [];
  settled.forEach((r) => {
    tempCol.push(r);
    if (tempCol.length === 5) {
      matrixCols.push(tempCol);
      tempCol = [];
    }
  });
  if (tempCol.length > 0) matrixCols.push(tempCol);

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 shadow-lg">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2">
          <BarChart2 className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-200">
            Roadmap & Trend Analysis
          </h3>
        </div>

        {currentStreakCount > 1 && currentStreakChoice && (
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono text-[11px] font-bold">
            <Flame className="w-3.5 h-3.5 text-amber-400 animate-bounce" />
            <span>
              {currentStreakCount}x {currentStreakChoice} STREAK
            </span>
          </div>
        )}
      </div>

      {/* Distribution Ratio Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-mono">
          <span className="text-emerald-400 font-bold">
            BIG (5-9): {bigPercent}% ({bigCount})
          </span>
          <span className="text-indigo-400 font-bold">
            SMALL (0-4): {smallPercent}% ({smallCount})
          </span>
        </div>
        <div className="h-2.5 w-full bg-slate-950 rounded-full overflow-hidden flex ring-1 ring-slate-800">
          <div
            className="h-full bg-emerald-500 transition-all duration-500"
            style={{ width: `${bigPercent}%` }}
          />
          <div
            className="h-full bg-indigo-500 transition-all duration-500"
            style={{ width: `${smallPercent}%` }}
          />
        </div>
      </div>

      {/* Bead Plate Matrix (5-row baccarat/wingo style roadmap grid) */}
      <div>
        <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-2">
          Bead Plate Matrix (Recent Settlements)
        </span>
        <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl overflow-x-auto scrollbar-thin">
          <div className="flex items-center gap-2 min-w-max">
            {matrixCols.map((col, cIdx) => (
              <div key={cIdx} className="flex flex-col gap-1.5">
                {col.map((item, rIdx) => {
                  const isBig = item.winning_choice === 'BIG';
                  return (
                    <div
                      key={item.id || rIdx}
                      title={`Round #${item.id.slice(0, 6)}: ${item.winning_choice} (Digit: ${item.winning_digit})`}
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center font-mono font-black text-xs border transition-all ${
                        isBig
                          ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-400 shadow-sm shadow-emerald-950/50'
                          : 'bg-indigo-950/60 border-indigo-800/80 text-indigo-400 shadow-sm shadow-indigo-950/50'
                      }`}
                    >
                      {isBig ? 'B' : 'S'}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
