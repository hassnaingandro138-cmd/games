import React from 'react';
import { ArrowLeft, Lock, Play, Star, Trophy } from 'lucide-react';
import { CAREER_LEVELS } from '../data/worldData';
import { AIDifficulty, CareerLevel, PlayerProgress } from '../types/game';

interface LevelsModalProps {
  progress: PlayerProgress;
  difficulty: AIDifficulty;
  onChangeDifficulty: (d: AIDifficulty) => void;
  onStartLevel: (level: CareerLevel) => void;
  onClose: () => void;
}

export const LevelsModal: React.FC<LevelsModalProps> = ({
  progress,
  difficulty,
  onChangeDifficulty,
  onStartLevel,
  onClose,
}) => {
  const totalStars = CAREER_LEVELS.reduce(
    (sum, lvl) => sum + (progress.careerLevelStars[lvl.id] ?? 0),
    0,
  );

  return (
    <div className="fixed inset-0 z-30 bg-[#080A0F]/95 flex flex-col p-4 sm:p-6 md:p-8 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/12">
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            onClick={onClose}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/5 border border-white/15 hover:border-amber-400/60 text-sm text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display font-bold text-xl sm:text-2xl text-white">
              CAREER LEVELS · HORIZON TOUR
            </h1>
            <p className="text-xs text-slate-400">
              Complete levels to unlock new tracks, earn stars &amp; win championship rewards
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/40">
            <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
            <span className="font-mono-tech font-bold text-sm text-amber-300">
              {totalStars} / {CAREER_LEVELS.length * 3} STARS
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400 mr-1">AI:</span>
            {(['Easy', 'Medium', 'Hard', 'Pro'] as AIDifficulty[]).map((d) => (
              <button
                key={d}
                onClick={() => onChangeDifficulty(d)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-display font-bold cursor-pointer ${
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
      </div>

      {/* Levels Grid */}
      <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 py-4 pr-1">
        {CAREER_LEVELS.map((lvl) => {
          const unlocked = lvl.levelNumber <= progress.unlockedCareerLevel;
          const stars = progress.careerLevelStars[lvl.id] ?? 0;
          const isNext = lvl.levelNumber === progress.unlockedCareerLevel;

          return (
            <div
              key={lvl.id}
              className={`rounded-xl p-4 border flex flex-col justify-between gap-3 transition-colors ${
                !unlocked
                  ? 'bg-[#0B0E14]/75 border-white/8 opacity-75'
                  : isNext
                    ? 'bg-[#121826] border-amber-400/60 shadow-[0_8px_24px_rgba(245,158,11,0.12)]'
                    : 'bg-[#0D111A] border-white/12'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded font-display font-bold text-xs ${
                        unlocked
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-white/10 text-slate-400'
                      }`}
                    >
                      LEVEL {lvl.levelNumber}
                    </span>
                    <span className="text-[11px] font-display font-bold text-cyan-400 uppercase">
                      {lvl.event.biome}
                    </span>
                  </div>

                  {/* 3 Stars */}
                  <div className="flex items-center gap-1" aria-label={`${stars} of 3 stars`}>
                    {[1, 2, 3].map((sIdx) => (
                      <Star
                        key={sIdx}
                        className={`w-4 h-4 ${
                          sIdx <= stars
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-slate-600'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                    {lvl.event.type} · {lvl.event.laps}{' '}
                    {lvl.event.laps > 1 ? 'Laps' : 'Run'}
                  </div>
                  <h2 className="font-display font-bold text-lg text-white leading-snug">
                    {lvl.title}
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">{lvl.subtitle}</p>
                </div>

                {/* Star Targets */}
                <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10px] text-slate-300">
                  <div className="px-2 py-1 rounded bg-white/5 border border-white/8 truncate" title={lvl.star1Hint}>
                    <span className="text-amber-400 font-bold">1★</span> {lvl.star1Hint}
                  </div>
                  <div className="px-2 py-1 rounded bg-white/5 border border-white/8 truncate" title={lvl.star2Hint}>
                    <span className="text-amber-400 font-bold">2★</span> {lvl.star2Hint}
                  </div>
                  <div className="px-2 py-1 rounded bg-white/5 border border-white/8 truncate" title={lvl.star3Hint}>
                    <span className="text-amber-400 font-bold">3★</span> {lvl.star3Hint}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/10">
                <div className="text-xs">
                  <div className="font-mono-tech text-emerald-400 font-semibold">
                    +${lvl.event.rewardCredits.toLocaleString()} CR
                  </div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Trophy className="w-3 h-3 text-amber-400" />
                    <span>+{lvl.unlockBonusCredits.toLocaleString()} Clear Bonus</span>
                  </div>
                </div>

                {unlocked ? (
                  <button
                    onClick={() => onStartLevel(lvl)}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs tracking-wide cursor-pointer shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-slate-950" />
                    <span>{stars > 0 ? 'REPLAY' : 'PLAY LEVEL'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-slate-400 text-xs font-display font-bold shrink-0">
                    <Lock className="w-3.5 h-3.5" />
                    <span>LOCKED</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
