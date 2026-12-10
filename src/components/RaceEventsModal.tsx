import React, { useState } from 'react';
import { ArrowLeft, Flag, Trophy } from 'lucide-react';
import { RACE_EVENTS } from '../data/worldData';
import { AIDifficulty, ActivityType, PlayerProgress, RaceEvent } from '../types/game';

interface RaceEventsModalProps {
  progress: PlayerProgress;
  difficulty: AIDifficulty;
  onChangeDifficulty: (d: AIDifficulty) => void;
  onStartEvent: (event: RaceEvent) => void;
  onClose: () => void;
}

const TYPES: Array<'All' | ActivityType> = [
  'All',
  'Street Race',
  'Highway Race',
  'Circuit Race',
  'Off-Road Race',
  'Time Trial',
  'Drift Zone',
  'Speed Trap',
];

export const RaceEventsModal: React.FC<RaceEventsModalProps> = ({
  progress,
  difficulty,
  onChangeDifficulty,
  onStartEvent,
  onClose,
}) => {
  const [filter, setFilter] = useState<'All' | ActivityType>('All');
  const events =
    filter === 'All'
      ? RACE_EVENTS
      : RACE_EVENTS.filter((e) => e.type === filter);

  return (
    <div className="fixed inset-0 z-30 bg-[#080A0F]/95 flex flex-col p-5 md:p-8 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/12">
        <div className="flex items-center gap-4">
          <button
            onClick={onClose}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/5 border border-white/15 hover:border-amber-400/60 text-sm text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display font-bold text-2xl text-white">
              RACE EVENTS & ACTIVITIES
            </h1>
            <p className="text-xs text-slate-400">
              Select an event to teleport directly to the starting grid
            </p>
          </div>
        </div>

        {/* AI Difficulty Selector */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400">AI Difficulty:</span>
          {(['Easy', 'Medium', 'Hard', 'Pro'] as AIDifficulty[]).map((d) => (
            <button
              key={d}
              onClick={() => onChangeDifficulty(d)}
              className={`px-3 py-1.5 rounded-lg text-xs font-display font-bold cursor-pointer ${
                difficulty === d
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 py-3 overflow-x-auto shrink-0">
        {TYPES.map((t) => (
          <button
            key={t}
            onClick={() => setFilter(t)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-bold whitespace-nowrap shrink-0 cursor-pointer ${
              filter === t
                ? 'bg-amber-500 text-slate-950'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4 py-2 pr-1">
        {events.map((ev) => {
          const rec = progress.eventRecords[ev.id];
          return (
            <div
              key={ev.id}
              className="rounded-xl p-4 bg-[#0D111A] border border-white/10 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-display font-bold text-amber-400 uppercase">
                    {ev.type} · {ev.biome}
                  </span>
                  <span className="text-[11px] text-slate-400 capitalize">
                    {ev.surface} · {ev.laps} {ev.laps > 1 ? 'Laps' : 'Run'}
                  </span>
                </div>
                <h2 className="font-display font-bold text-lg text-white mt-1">
                  {ev.title}
                </h2>
                <p className="text-xs text-slate-300 mt-1">{ev.description}</p>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/10">
                <div className="text-xs space-y-0.5">
                  <div className="font-mono-tech text-emerald-400 font-semibold">
                    +${ev.rewardCredits.toLocaleString()} CR · +{ev.rewardXp} XP
                  </div>
                  {rec && (
                    <div className="flex items-center gap-1.5 text-[11px] text-amber-300">
                      <Trophy className="w-3 h-3" />
                      <span>
                        Wins: {rec.wins}
                        {rec.bestTimeSec ? ` · Best: ${rec.bestTimeSec.toFixed(1)}s` : ''}
                        {rec.bestScore ? ` · Best: ${rec.bestScore.toLocaleString()} pts` : ''}
                        {rec.bestSpeedKmh ? ` · Peak: ${rec.bestSpeedKmh} km/h` : ''}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => onStartEvent(ev)}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs tracking-wide cursor-pointer shrink-0"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>RACE</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
