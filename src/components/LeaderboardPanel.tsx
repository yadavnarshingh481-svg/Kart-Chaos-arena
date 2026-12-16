import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Crosshair, Snowflake, Trophy } from 'lucide-react';
import { LeaderboardEntry } from '../game/types';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  compactDefault?: boolean;
}

export const LeaderboardPanel: React.FC<LeaderboardPanelProps> = ({
  entries,
  compactDefault = false,
}) => {
  const [expanded, setExpanded] = useState(!compactDefault);
  const visibleEntries = expanded ? entries : entries.slice(0, 3);
  const playerRow = entries.find((e) => e.isPlayer);
  const playerOutsideTop3 = !expanded && playerRow && playerRow.rank > 3;

  return (
    <div className="pointer-events-auto w-56 sm:w-64 rounded-lg border border-white/15 bg-slate-950/85 text-slate-100 shadow-xl">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between border-b border-white/10 px-3 py-1.5 text-left hover:bg-white/5 transition-colors"
      >
        <div className="flex items-center gap-1.5">
          <Trophy className="h-3.5 w-3.5 text-amber-400" />
          <span className="font-display text-xs font-bold tracking-wide text-slate-100">
            Leaderboard (2K - D)
          </span>
        </div>
        {expanded ? (
          <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        )}
      </button>

      <div className="px-2 py-1.5">
        <div className="grid grid-cols-[24px_1fr_44px_38px] items-center px-1 pb-1 text-[10px] font-semibold text-slate-400">
          <span>#</span>
          <span>Racer</span>
          <span className="text-right">K/D</span>
          <span className="text-right">Net</span>
        </div>

        <div className="space-y-0.5">
          {visibleEntries.map((row) => (
            <div
              key={row.id}
              className={`grid grid-cols-[24px_1fr_44px_38px] items-center rounded px-1.5 py-0.5 text-xs ${
                row.isPlayer
                  ? 'bg-blue-600/35 text-amber-200 font-bold border border-blue-400/40'
                  : row.isRevengeTarget
                  ? 'bg-rose-950/75 text-rose-200 font-semibold border border-rose-500/60'
                  : 'text-slate-200'
              }`}
            >
              <span className="font-mono-num text-[11px] text-slate-400">
                {row.rank}
              </span>
              <span className="flex items-center gap-1.5 truncate pr-1">
                <span
                  className="inline-block h-2 w-2 shrink-0 rounded-sm"
                  style={{ backgroundColor: row.color }}
                />
                <span className="truncate">{row.name}</span>
                {row.isRevengeTarget && (
                  <Crosshair className="h-3 w-3 shrink-0 text-rose-400" />
                )}
                {row.frozen && (
                  <Snowflake className="h-3 w-3 shrink-0 text-cyan-300" />
                )}
              </span>
              <span className="font-mono-num text-right text-[11px] text-slate-300">
                {row.kills}/{row.deaths}
              </span>
              <span
                className={`font-mono-num text-right text-[11px] font-bold ${
                  row.netScore > 0
                    ? 'text-emerald-400'
                    : row.netScore < 0
                    ? 'text-rose-400'
                    : 'text-slate-300'
                }`}
              >
                {row.netScore}
              </span>
            </div>
          ))}

          {playerOutsideTop3 && playerRow && (
            <>
              <div className="my-0.5 border-t border-dashed border-white/10" />
              <div className="grid grid-cols-[24px_1fr_44px_38px] items-center rounded border border-blue-400/40 bg-blue-600/35 px-1.5 py-0.5 text-xs font-bold text-amber-200">
                <span className="font-mono-num text-[11px]">
                  {playerRow.rank}
                </span>
                <span className="truncate pr-1">{playerRow.name}</span>
                <span className="font-mono-num text-right text-[11px]">
                  {playerRow.kills}/{playerRow.deaths}
                </span>
                <span className="font-mono-num text-right text-[11px]">
                  {playerRow.netScore}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
