import React, { useState } from 'react';
import {
  ArrowLeft,
  Award,
  Car,
  Check,
  Compass,
  Flag,
  LogOut,
  Map as MapIcon,
  Play,
  Power,
  RotateCcw,
  Settings,
  User,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import {
  VEHICLES,
  computeVehicleStats,
  getPerformanceClass,
  getVehicleById,
} from '../data/vehicles';
import { PlayerProgress } from '../types/game';

interface DriverPersona {
  id: string;
  title: string;
  specialty: string;
  accent: string;
  helmetColor: string;
  visorColor: string;
}

const DRIVER_PERSONAS: DriverPersona[] = [
  {
    id: 'apex-pro',
    title: 'Apex Prodigy',
    specialty: 'Track & Hypercar Specialist',
    accent: '#F59E0B',
    helmetColor: '#1E293B',
    visorColor: '#F59E0B',
  },
  {
    id: 'midnight-drifter',
    title: 'Midnight Runner',
    specialty: 'Downtown Street & Drift Ace',
    accent: '#06B6D4',
    helmetColor: '#0F172A',
    visorColor: '#22D3EE',
  },
  {
    id: 'horizon-tactician',
    title: 'Horizon Tactician',
    specialty: 'Coastal GT & Endurance Driver',
    accent: '#10B981',
    helmetColor: '#18181B',
    visorColor: '#34D399',
  },
  {
    id: 'endurance-ace',
    title: 'Crimson Maverick',
    specialty: 'Mountain & Canyon Rally Pilot',
    accent: '#EF4444',
    helmetColor: '#27272A',
    visorColor: '#FB7185',
  },
];

type MenuSubView = 'home' | 'play' | 'character' | 'exit';

interface MainMenuProps {
  progress: PlayerProgress;
  hasPlayedBefore: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onContinue: () => void;
  onStartGame: () => void;
  onOpenLevels: () => void;
  onFreeRoam: () => void;
  onOpenEvents: () => void;
  onOpenGarage: () => void;
  onOpenCollection: () => void;
  onOpenMap: () => void;
  onOpenSettings: () => void;
  onUpdateDriver: (playerName: string, driverPersonaId: string) => void;
  onExitToTitle: () => void;
  onReplayIntroVideo: () => void;
}

const DriverAvatarSvg: React.FC<{ persona: DriverPersona }> = ({ persona }) => (
  <svg viewBox="0 0 64 64" className="w-11 h-11 shrink-0" aria-hidden="true">
    <defs>
      <linearGradient id={`suit-${persona.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#1E293B" />
        <stop offset="100%" stopColor="#090D16" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#suit-${persona.id})`} stroke="rgba(255,255,255,0.16)" strokeWidth="1.5" />
    <path d="M12 58 C14 45, 22 41, 32 41 C42 41, 50 45, 52 58" fill="#111827" stroke={persona.accent} strokeWidth="1.8" />
    <circle cx="32" cy="27" r="13" fill={persona.helmetColor} stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
    <path d="M21 25 C25 22, 39 22, 43 25 C43 30, 38 33, 32 33 C26 33, 21 30, 21 25 Z" fill={persona.visorColor} fillOpacity="0.88" />
    <path d="M24 25 L39 25" stroke="rgba(255,255,255,0.5)" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

export const MainMenu: React.FC<MainMenuProps> = ({
  progress,
  hasPlayedBefore,
  muted,
  onToggleMute,
  onContinue,
  onStartGame,
  onOpenLevels,
  onFreeRoam,
  onOpenEvents,
  onOpenGarage,
  onOpenCollection,
  onOpenMap,
  onOpenSettings,
  onUpdateDriver,
  onExitToTitle,
  onReplayIntroVideo,
}) => {
  const [subView, setSubView] = useState<MenuSubView>('home');
  const [draftName, setDraftName] = useState(progress.playerName);
  const [savedNotice, setSavedNotice] = useState(false);

  const car = getVehicleById(progress.selectedVehicleId);
  const custom = progress.customizations[car.id];
  const stats = computeVehicleStats(car, custom.upgrades);
  const perfClass = getPerformanceClass(stats.performanceRating);
  const activePersona =
    DRIVER_PERSONAS.find((p) => p.id === progress.driverPersonaId) || DRIVER_PERSONAS[0];

  const primaryButtons = [
    {
      id: 'start',
      label: 'START GAME',
      sub: hasPlayedBefore ? 'Resume city drive, career & races' : 'Enter open-world city & race modes',
      icon: Play,
      primary: true,
      onClick: () => setSubView('play'),
    },
    {
      id: 'garage',
      label: 'GARAGE',
      sub: 'Paint, aero wing, lights & tuning',
      icon: Wrench,
      primary: false,
      onClick: onOpenGarage,
    },
    {
      id: 'cars',
      label: 'CARS',
      sub: `${progress.ownedVehicleIds.length} / ${VEHICLES.length} luxury & performance fleet`,
      icon: Car,
      primary: false,
      onClick: onOpenCollection,
    },
    {
      id: 'character',
      label: 'CHARACTER',
      sub: `${progress.playerName} · ${activePersona.title}`,
      icon: User,
      primary: false,
      onClick: () => {
        setDraftName(progress.playerName);
        setSavedNotice(false);
        setSubView('character');
      },
    },
    {
      id: 'settings',
      label: 'SETTINGS',
      sub: 'Graphics, weather, time & audio',
      icon: Settings,
      primary: false,
      onClick: onOpenSettings,
    },
    {
      id: 'exit',
      label: 'EXIT GAME',
      sub: 'Return to title showcase screen',
      icon: LogOut,
      primary: false,
      onClick: () => setSubView('exit'),
    },
  ];

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim() || 'Horizon Driver';
    setDraftName(cleaned);
    onUpdateDriver(cleaned, activePersona.id);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-5 md:p-8 pointer-events-none eh-anim-fade">
      {/* Asymmetric Left Vignette Scrim keeping center & right 70% crystal clear for live 3D city & cars */}
      <div className="fixed inset-y-0 left-0 w-full md:w-[540px] bg-gradient-to-r from-[#06080D]/88 via-[#070A12]/52 to-transparent pointer-events-none" />
      <div className="fixed inset-x-0 top-0 h-28 bg-gradient-to-b from-black/60 to-transparent pointer-events-none" />
      <div className="fixed inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/65 to-transparent pointer-events-none" />

      {/* Top Brand & Active Showcase Strip */}
      <header className="relative z-10 flex items-center justify-between gap-6 eh-anim-slide-up">
        <div>
          <div className="font-display font-bold italic text-2xl md:text-3xl tracking-wider text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.8)]">
            EXTREME <span className="text-amber-400">HORIZON</span>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-300 mt-0.5">
            <span>{progress.playerName}</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="font-mono-tech text-amber-300">Level {progress.level}</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="font-mono-tech text-emerald-400">
              ${progress.credits.toLocaleString()} CR
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 pointer-events-auto">
          {/* Active Car Luxury Glass Info Block */}
          <button
            onClick={onOpenCollection}
            className="hidden sm:flex items-center gap-4 px-4 py-2.5 min-h-[54px] rounded-xl eh-glass-panel hover:border-amber-400/50 transition-colors cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-amber-400"
            title="Switch Vehicle in Cars"
          >
            <div className="text-right">
              <div className="text-[11px] text-slate-400 whitespace-nowrap">
                {car.brand} · {car.category}
              </div>
              <div className="font-display font-bold text-base text-white whitespace-nowrap">
                {car.name}
              </div>
            </div>
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono-tech font-bold text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: perfClass.color }}
            >
              <span>{perfClass.label}</span>
              <span>{stats.performanceRating}</span>
            </div>
          </button>

          <button
            onClick={onToggleMute}
            className="eh-glass-nav flex items-center justify-center w-11 h-11 rounded-xl text-slate-200 hover:text-amber-300 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
            aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-slate-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-amber-400" />
            )}
          </button>
        </div>
      </header>

      {/* Main Left Luxury Glass Rail & Contextual Sub-Screens */}
      <div className="relative z-10 my-auto flex flex-col md:flex-row items-start md:items-center gap-4 max-h-[76vh]">
        {/* Primary 6-Button Glass Navigation Rail */}
        <nav
          aria-label="Main Menu"
          className="w-full max-w-[340px] flex flex-col gap-2.5 pointer-events-auto overflow-y-auto pr-1 py-1"
        >
          {primaryButtons.map((item, idx) => {
            const Icon = item.icon;
            const isSelectedSub =
              (item.id === 'start' && subView === 'play') ||
              (item.id === 'character' && subView === 'character') ||
              (item.id === 'exit' && subView === 'exit');

            return (
              <button
                key={item.id}
                onClick={item.onClick}
                style={{ animationDelay: `${60 + idx * 55}ms` }}
                className={`eh-anim-slide-left group relative overflow-hidden flex items-center justify-between px-4 py-3.5 min-h-[58px] rounded-xl text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-300 ${
                  item.primary
                    ? 'eh-glass-primary text-slate-950'
                    : isSelectedSub
                      ? 'eh-glass-nav !border-amber-400/75 text-white translate-x-1'
                      : 'eh-glass-nav text-white'
                }`}
              >
                {item.primary && (
                  <span className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent eh-sheen-sweep pointer-events-none" />
                )}
                <div className="flex items-center gap-3.5 min-w-0 relative z-10">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      item.primary
                        ? 'bg-slate-950/15 text-slate-950'
                        : 'bg-white/6 text-amber-400 group-hover:text-amber-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm tracking-[0.14em] whitespace-nowrap">
                      {item.label}
                    </div>
                    <div
                      className={`text-[11px] truncate ${
                        item.primary ? 'text-slate-900/85 font-medium' : 'text-slate-400'
                      }`}
                    >
                      {item.sub}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-xs font-mono-tech relative z-10 shrink-0 ml-2 ${
                    item.primary
                      ? 'text-slate-950'
                      : 'text-slate-500 group-hover:text-amber-400'
                  }`}
                >
                  →
                </span>
              </button>
            );
          })}
        </nav>

        {/* Smooth Transition Sub-Screen: PLAY MODES (START GAME) */}
        {subView === 'play' && (
          <section
            aria-label="Select Game Mode"
            className="w-full max-w-[380px] rounded-2xl eh-glass-panel p-5 pointer-events-auto eh-anim-slide-left space-y-3"
          >
            <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-white/10">
              <div>
                <h2 className="font-display font-bold text-base tracking-[0.12em] text-white">
                  LAUNCH DRIVE
                </h2>
                <p className="text-xs text-slate-400">
                  Choose open-world free roam or career event
                </p>
              </div>
              <button
                onClick={() => setSubView('home')}
                className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-white/5 hover:bg-white/10 border border-white/12 text-xs text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <button
                onClick={hasPlayedBefore ? onContinue : onFreeRoam}
                className="eh-glass-primary flex items-center justify-between px-4 py-3 min-h-[52px] rounded-xl text-slate-950 text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Play className="w-4 h-4 fill-slate-950 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm tracking-wider whitespace-nowrap">
                      {hasPlayedBefore ? 'CONTINUE OPEN WORLD' : 'ENTER CITY (FREE ROAM)'}
                    </div>
                    <div className="text-[11px] text-slate-900/80 font-medium truncate">
                      Explore all 5 interconnected biomes
                    </div>
                  </div>
                </div>
                <span className="font-mono-tech text-xs font-bold shrink-0">GO →</span>
              </button>

              {hasPlayedBefore && (
                <button
                  onClick={onFreeRoam}
                  className="eh-glass-nav flex items-center justify-between px-4 py-2.5 min-h-[46px] rounded-xl text-white text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-display font-bold text-xs tracking-wider whitespace-nowrap">
                        FRESH CITY SPAWN
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        Start at Downtown Apex Central Blvd
                      </div>
                    </div>
                  </div>
                  <span className="font-mono-tech text-xs text-slate-400 shrink-0">→</span>
                </button>
              )}

              <button
                onClick={onOpenLevels}
                className="eh-glass-nav flex items-center justify-between px-4 py-2.5 min-h-[46px] rounded-xl text-white text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Award className="w-4 h-4 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-display font-bold text-xs tracking-wider whitespace-nowrap">
                      CAREER TOUR
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Stage {progress.unlockedCareerLevel} / 10 progression
                    </div>
                  </div>
                </div>
                <span className="font-mono-tech text-xs text-slate-400 shrink-0">→</span>
              </button>

              <button
                onClick={onStartGame}
                className="eh-glass-nav flex items-center justify-between px-4 py-2.5 min-h-[46px] rounded-xl text-white text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <RotateCcw className="w-4 h-4 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-display font-bold text-xs tracking-wider whitespace-nowrap">
                      COASTAL SPRINT RACE
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      8-Car Festival Highway Run
                    </div>
                  </div>
                </div>
                <span className="font-mono-tech text-xs text-slate-400 shrink-0">→</span>
              </button>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={onOpenEvents}
                  className="eh-glass-nav flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-display font-bold tracking-wider text-white cursor-pointer whitespace-nowrap"
                >
                  <Flag className="w-3.5 h-3.5 text-amber-400" />
                  <span>RACE EVENTS</span>
                </button>
                <button
                  onClick={onOpenMap}
                  className="eh-glass-nav flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-display font-bold tracking-wider text-white cursor-pointer whitespace-nowrap"
                >
                  <MapIcon className="w-3.5 h-3.5 text-cyan-400" />
                  <span>WORLD MAP</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Smooth Transition Sub-Screen: CHARACTER & DRIVER PROFILE */}
        {subView === 'character' && (
          <section
            aria-label="Driver Character Profile"
            className="w-full max-w-[420px] rounded-2xl eh-glass-panel p-5 pointer-events-auto eh-anim-slide-left space-y-4 max-h-[72vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <DriverAvatarSvg persona={activePersona} />
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-base tracking-[0.1em] text-white truncate">
                    DRIVER PROFILE
                  </h2>
                  <p className="text-xs text-slate-400 truncate">
                    {activePersona.title} · Level {progress.level}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSubView('home')}
                className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-white/5 hover:bg-white/10 border border-white/12 text-xs text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            </div>

            <form onSubmit={handleSaveName} className="space-y-2">
              <label htmlFor="driver-name-input" className="block text-xs font-medium text-slate-300">
                Driver Callsign
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="driver-name-input"
                  type="text"
                  maxLength={22}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 min-h-[40px] rounded-lg bg-black/45 border border-white/15 focus:border-amber-400 outline-none text-sm text-white"
                  placeholder="Horizon Driver"
                />
                <button
                  type="submit"
                  className="px-4 py-2 min-h-[40px] rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs tracking-wider cursor-pointer whitespace-nowrap shrink-0"
                >
                  {savedNotice ? 'SAVED' : 'APPLY'}
                </button>
              </div>
            </form>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">Driver Persona & Racing Suit</div>
              <div className="grid grid-cols-1 gap-2">
                {DRIVER_PERSONAS.map((persona) => {
                  const selected = persona.id === activePersona.id;
                  return (
                    <button
                      key={persona.id}
                      onClick={() => onUpdateDriver(progress.playerName, persona.id)}
                      className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                        selected
                          ? 'bg-amber-500/15 border-amber-400/75 text-white'
                          : 'bg-white/4 border-white/10 hover:border-white/25 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <DriverAvatarSvg persona={persona} />
                        <div className="min-w-0">
                          <div className="font-display font-bold text-xs tracking-wider text-white">
                            {persona.title}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {persona.specialty}
                          </div>
                        </div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-lg bg-black/35">
                <div className="text-[11px] text-slate-400">Distance</div>
                <div className="font-mono-tech text-sm font-bold text-white mt-0.5">
                  {progress.totalDistanceKm.toFixed(1)} km
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-black/35">
                <div className="text-[11px] text-slate-400">Top Speed</div>
                <div className="font-mono-tech text-sm font-bold text-amber-300 mt-0.5">
                  {Math.round(progress.topSpeedEverKmh)} km/h
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-black/35">
                <div className="text-[11px] text-slate-400">Biomes</div>
                <div className="font-mono-tech text-sm font-bold text-cyan-300 mt-0.5">
                  {progress.discoveredBiomes.length} / 5
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Smooth Transition Sub-Screen: EXIT GAME */}
        {subView === 'exit' && (
          <section
            aria-label="Exit Session"
            className="w-full max-w-[360px] rounded-2xl eh-glass-panel p-5 pointer-events-auto eh-anim-slide-left space-y-4"
          >
            <div className="flex items-center gap-3 pb-2.5 border-b border-white/10">
              <div className="w-9 h-9 rounded-lg bg-red-500/15 border border-red-400/35 flex items-center justify-center text-red-400 shrink-0">
                <Power className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display font-bold text-base tracking-[0.1em] text-white">
                  EXIT SESSION
                </h2>
                <p className="text-xs text-slate-400">
                  Progress is saved locally in your browser
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                onClick={onExitToTitle}
                className="eh-glass-primary flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] rounded-xl text-slate-950 font-display font-bold text-xs tracking-wider uppercase cursor-pointer"
              >
                <span>Return to Title Showcase</span>
              </button>
              <button
                onClick={onReplayIntroVideo}
                className="eh-glass-nav flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-white font-display font-bold text-xs tracking-wider uppercase cursor-pointer"
              >
                <span>Replay Intro Cinema</span>
              </button>
              <button
                onClick={() => setSubView('home')}
                className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/12 text-slate-200 text-xs font-medium cursor-pointer"
              >
                <span>Stay in Main Menu</span>
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Quiet Bottom Metadata Footer (Zero Pill Discipline) */}
      <footer className="relative z-10 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400 eh-anim-fade">
        <div className="flex items-center gap-2">
          <span>Biomes: {progress.discoveredBiomes.length} / 5</span>
          <span aria-hidden="true">·</span>
          <span>Achievements: {progress.achievements.length} / 7</span>
          <span aria-hidden="true">·</span>
          <span>Career Stage: {progress.unlockedCareerLevel} / 10</span>
        </div>
        <div className="hidden sm:block text-slate-400 font-mono-tech text-[11px]">
          Move cursor to pan showcase · WASD Drive · Esc Pause
        </div>
      </footer>
    </div>
  );
};
