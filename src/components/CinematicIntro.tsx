import React, { useEffect } from 'react';
import { Play, Volume2, VolumeX } from 'lucide-react';

interface CinematicIntroProps {
  muted: boolean;
  onToggleMute: () => void;
  onStartJourney: () => void;
}

export const CinematicIntro: React.FC<CinematicIntroProps> = ({
  muted,
  onToggleMute,
  onStartJourney,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStartJourney();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStartJourney]);

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none eh-anim-fade">
      {/* Subtle atmospheric top/bottom contrast scrims without blocking center 3D scene */}
      <div className="fixed inset-x-0 top-0 h-44 bg-gradient-to-b from-black/75 via-black/35 to-transparent pointer-events-none" />
      <div className="fixed inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/90 via-black/50 to-transparent pointer-events-none" />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between eh-anim-slide-up">
        <div className="flex items-center gap-3 text-xs tracking-[0.22em] uppercase text-amber-300 font-display font-semibold">
          <span>Open World Motorsport</span>
          <span aria-hidden="true" className="text-slate-500">·</span>
          <span className="text-slate-300">City & Horizon</span>
        </div>
        <button
          onClick={onToggleMute}
          className="eh-glass-nav pointer-events-auto flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-medium text-slate-100 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
          aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
        >
          {muted ? (
            <VolumeX className="w-4 h-4 text-slate-400" />
          ) : (
            <Volume2 className="w-4 h-4 text-amber-400" />
          )}
          <span>{muted ? 'Audio Off' : 'Audio On'}</span>
        </button>
      </div>

      {/* Bottom Hero Title Lockup + Primary CTA */}
      <div className="relative z-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="max-w-2xl eh-anim-slide-up" style={{ animationDelay: '90ms' }}>
          <svg
            viewBox="0 0 680 120"
            className="w-full max-w-[540px] h-auto drop-shadow-[0_8px_28px_rgba(0,0,0,0.85)]"
            role="img"
            aria-label="EXTREME HORIZON"
          >
            <defs>
              <linearGradient id="ehSunsetGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="65%" stopColor="#FDE68A" />
                <stop offset="100%" stopColor="#F59E0B" />
              </linearGradient>
            </defs>
            <polygon points="0,18 42,18 26,34 0,34" fill="#F59E0B" />
            <polygon points="48,18 68,18 52,34 32,34" fill="#06B6D4" />
            <text
              x="0"
              y="76"
              fill="url(#ehSunsetGrad)"
              fontFamily="'Chakra Petch', sans-serif"
              fontWeight="700"
              fontStyle="italic"
              fontSize="66"
              letterSpacing="3"
            >
              EXTREME
            </text>
            <text
              x="4"
              y="110"
              fill="#F8FAFC"
              fontFamily="'Chakra Petch', sans-serif"
              fontWeight="600"
              fontSize="30"
              letterSpacing="16"
            >
              HORIZON
            </text>
          </svg>
          <p className="mt-2 text-sm md:text-base text-slate-200/90 font-medium max-w-lg">
            Five interconnected biomes, sixteen bespoke performance machines, dynamic weather, and unrestricted open-world driving.
          </p>
          <p className="mt-2 text-xs text-slate-400 font-mono-tech">
            WASD / Arrows Drive · Space Handbrake · Shift Nitro · C Camera · Esc Pause
          </p>
        </div>

        <div
          className="pointer-events-auto flex flex-col items-start md:items-end gap-2.5 shrink-0 eh-anim-slide-up"
          style={{ animationDelay: '160ms' }}
        >
          <button
            onClick={onStartJourney}
            className="eh-glass-primary group relative overflow-hidden flex items-center gap-3 px-8 py-4 min-h-[54px] rounded-xl text-slate-950 font-display font-bold text-base tracking-[0.16em] uppercase active:scale-95 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            <span className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent eh-sheen-sweep pointer-events-none" />
            <Play className="w-5 h-5 fill-slate-950 relative z-10" />
            <span className="relative z-10">Enter Main Menu</span>
          </button>
          <span className="text-[11px] text-slate-400 tracking-wide">
            Press Enter or Space to continue
          </span>
        </div>
      </div>
    </div>
  );
};
