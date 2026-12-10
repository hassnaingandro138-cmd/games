import React from 'react';
import {
  ArrowRight,
  Compass,
  Home,
  Map as MapIcon,
  Play,
  RotateCcw,
  Settings,
  Star,
  Trophy,
  Wrench,
} from 'lucide-react';
import { RaceResultSummary } from '../types/game';

interface PauseModalProps {
  onResume: () => void;
  onRestartFreeRoam: () => void;
  onOpenGarage: () => void;
  onOpenMap: () => void;
  onOpenSettings: () => void;
  onMainMenu: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  onResume,
  onRestartFreeRoam,
  onOpenGarage,
  onOpenMap,
  onOpenSettings,
  onMainMenu,
}) => {
  return (
    <div className="fixed inset-0 z-30 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#0B0E14] border border-white/15 p-6 space-y-4 shadow-2xl">
        <div className="text-center">
          <div className="text-xs text-amber-400 font-display font-bold uppercase tracking-widest">
            Game Paused
          </div>
          <h2 className="font-display font-bold text-2xl text-white mt-0.5">
            EXTREME HORIZON
          </h2>
        </div>

        <div className="space-y-2">
          <button
            onClick={onResume}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
          >
            <Play className="w-4 h-4 fill-slate-950" />
            <span>RESUME DRIVE</span>
          </button>
          <button
            onClick={onOpenGarage}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white text-sm cursor-pointer"
          >
            <Wrench className="w-4 h-4 text-amber-400" />
            <span>3D Garage & Tuning</span>
          </button>
          <button
            onClick={onOpenMap}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white text-sm cursor-pointer"
          >
            <MapIcon className="w-4 h-4 text-cyan-400" />
            <span>World Map</span>
          </button>
          <button
            onClick={onRestartFreeRoam}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white text-sm cursor-pointer"
          >
            <Compass className="w-4 h-4 text-emerald-400" />
            <span>Return to City Free Roam</span>
          </button>
          <button
            onClick={onOpenSettings}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white text-sm cursor-pointer"
          >
            <Settings className="w-4 h-4 text-slate-300" />
            <span>Settings</span>
          </button>
          <button
            onClick={onMainMenu}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-white/5 hover:bg-red-500/20 border border-white/10 text-slate-300 hover:text-red-200 text-sm cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Main Menu</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface RaceResultsModalProps {
  summary: RaceResultSummary;
  onRetry: () => void;
  onNextLevel?: () => void;
  onContinueFreeRoam: () => void;
  onMainMenu: () => void;
}

export const RaceResultsModal: React.FC<RaceResultsModalProps> = ({
  summary,
  onRetry,
  onNextLevel,
  onContinueFreeRoam,
  onMainMenu,
}) => {
  return (
    <div className="fixed inset-0 z-30 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#0B0E14] border border-amber-500/40 p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs font-display font-bold text-amber-400 uppercase tracking-wider">
              {summary.careerLevelNumber
                ? `Career Level ${summary.careerLevelNumber} Complete`
                : `${summary.event.type} Complete`}
            </div>
            <h2 className="font-display font-bold text-2xl text-white mt-0.5">
              {summary.event.title}
            </h2>
            {summary.starsEarned !== undefined && (
              <div className="flex items-center gap-1.5 mt-2">
                {[1, 2, 3].map((idx) => (
                  <Star
                    key={idx}
                    className={`w-5 h-5 ${
                      idx <= summary.starsEarned!
                        ? 'text-amber-400 fill-amber-400'
                        : 'text-slate-600'
                    }`}
                  />
                ))}
                <span className="text-xs font-mono-tech text-amber-300 ml-1">
                  {summary.starsEarned} / 3 STARS
                </span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 font-display font-bold text-lg">
            <Trophy className="w-5 h-5" />
            <span>
              {summary.event.opponents > 0
                ? `#${summary.position} / ${summary.totalRacers}`
                : summary.won
                  ? 'TARGET CLEARED'
                  : 'FINISHED'}
            </span>
          </div>
        </div>

        {/* Key Metric Strip */}
        <div className="grid grid-cols-3 gap-3 text-center bg-white/5 rounded-xl p-3 border border-white/10">
          <div>
            <div className="text-[11px] text-slate-400">TIME</div>
            <div className="font-mono-tech font-bold text-base text-white">
              {summary.timeSec.toFixed(2)}s
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">PEAK SPEED</div>
            <div className="font-mono-tech font-bold text-base text-cyan-300">
              {summary.peakSpeedKmh} km/h
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">REWARDS</div>
            <div className="font-mono-tech font-bold text-base text-emerald-400">
              +${summary.creditsEarned.toLocaleString()}
            </div>
          </div>
        </div>

        {summary.event.type === 'Drift Zone' && (
          <div className="text-center font-mono-tech text-sm text-cyan-300">
            Drift Score: {summary.score.toLocaleString()} pts (Target:{' '}
            {(summary.event.targetValue ?? 10000).toLocaleString()})
          </div>
        )}

        {/* Leaderboard Standings */}
        {summary.standings.length > 1 && (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {summary.standings.map((s) => (
              <div
                key={`${s.position}-${s.name}`}
                className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs ${
                  s.isPlayer
                    ? 'bg-amber-500/20 border border-amber-400/50 text-white font-semibold'
                    : 'bg-white/5 text-slate-300'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono-tech w-5 text-amber-400">#{s.position}</span>
                  <span>{s.name}</span>
                  <span className="text-slate-400">· {s.vehicleName}</span>
                </div>
                <span className="font-mono-tech">{s.finishTimeSec.toFixed(2)}s</span>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 pt-2">
          <button
            onClick={onRetry}
            className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-display font-bold text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>RETRY</span>
          </button>
          {onNextLevel ? (
            <button
              onClick={onNextLevel}
              className="col-span-2 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs cursor-pointer"
            >
              <span>NEXT LEVEL</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={onContinueFreeRoam}
              className="col-span-2 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-slate-950" />
              <span>CONTINUE FREE ROAM</span>
            </button>
          )}
        </div>
        {onNextLevel && (
          <button
            onClick={onContinueFreeRoam}
            className="w-full py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-display font-bold text-slate-200 cursor-pointer"
          >
            Continue Free Roam
          </button>
        )}
        <button
          onClick={onMainMenu}
          className="w-full py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
        >
          Return to Main Menu
        </button>
      </div>
    </div>
  );
};
