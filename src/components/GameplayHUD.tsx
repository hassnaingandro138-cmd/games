import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Eye,
  Flag,
  Gamepad2,
  Gauge,
  Lightbulb,
  Map as MapIcon,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  GameSettings,
  PlayerProgress,
  RaceEvent,
  TelemetryState,
  ToastNotification,
} from '../types/game';
import { ControlInputs } from '../engine/VehiclePhysics';
import { MiniMapCanvas } from './MiniMapCanvas';

interface GameplayHUDProps {
  telemetry: TelemetryState;
  progress: PlayerProgress;
  settings: GameSettings;
  toasts: ToastNotification[];
  onCycleCamera: () => void;
  onCycleDriveMode: () => void;
  onCycleHeadlights: () => void;
  onToggleSignal: (side: 'left' | 'right' | 'hazard') => void;
  onHorn: (active: boolean) => void;
  onLookBack: (active: boolean) => void;
  onRecoverRoad: () => void;
  onOpenGarage: () => void;
  onPause: () => void;
  onOpenMap: () => void;
  onToggleMute: () => void;
  onToggleTouchHud: (currentlyVisible: boolean) => void;
  onStartNearbyEvent: (ev: RaceEvent) => void;
  onAbortEvent: () => void;
  onTouchInput: (partial: Partial<ControlInputs>) => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export const GameplayHUD: React.FC<GameplayHUDProps> = ({
  telemetry,
  progress,
  settings,
  toasts,
  onCycleCamera,
  onCycleDriveMode,
  onCycleHeadlights,
  onToggleSignal,
  onHorn,
  onLookBack,
  onRecoverRoad,
  onOpenGarage,
  onPause,
  onOpenMap,
  onToggleMute,
  onToggleTouchHud,
  onStartNearbyEvent,
  onAbortEvent,
  onTouchInput,
}) => {
  const [dragWheelAngle, setDragWheelAngle] = useState<number | null>(null);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const activeWheelPointerRef = useRef<number | null>(null);

  const isTouchCapable =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 960);

  const isTouchVisible =
    settings.showTouchControls === 'always' ||
    (settings.showTouchControls === 'auto' &&
      (isTouchCapable || telemetry.inputMode === 'touch'));

  const displayWheelAngle =
    dragWheelAngle !== null ? dragWheelAngle : -telemetry.steerInput * 55;

  const speedDisplay =
    settings.units === 'mph'
      ? Math.round(telemetry.speedKmh * 0.621371)
      : telemetry.speedKmh;
  const speedUnit = settings.units === 'mph' ? 'MPH' : 'KM/H';

  const rpmRatio = Math.min(1, telemetry.rpm / Math.max(1, telemetry.maxRpm));
  const totalSegments = 20;
  const litSegments = Math.round(rpmRatio * totalSegments);

  const wpDist = telemetry.activeWaypoint
    ? Math.round(
        Math.hypot(
          telemetry.activeWaypoint.x - telemetry.playerX,
          telemetry.activeWaypoint.z - telemetry.playerZ,
        ),
      )
    : null;

  const updateWheelFromPointer = (clientX: number) => {
    if (!wheelRef.current) return;
    const rect = wheelRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const dx = (clientX - cx) / (rect.width / 2);
    const clamped = Math.max(-1, Math.min(1, dx));
    setDragWheelAngle(clamped * 60);
    onTouchInput({ steer: -clamped });
  };

  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    activeWheelPointerRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic event
    }
    updateWheelFromPointer(e.clientX);
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeWheelPointerRef.current !== e.pointerId) return;
    updateWheelFromPointer(e.clientX);
  };

  const resetWheel = (e?: React.PointerEvent<HTMLDivElement>) => {
    if (e && activeWheelPointerRef.current !== e.pointerId) return;
    activeWheelPointerRef.current = null;
    setDragWheelAngle(null);
    onTouchInput({ steer: 0 });
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-3 sm:p-4 md:p-5">
      {/* 3D-PROJECTED FLOATING CHECKPOINT MARKER */}
      {telemetry.checkpointScreenPos?.visible && telemetry.checkpointDistanceM !== null && (
        <div
          className="fixed z-10 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center pointer-events-none"
          style={{
            left: `${telemetry.checkpointScreenPos.x}%`,
            top: `${telemetry.checkpointScreenPos.y}%`,
          }}
        >
          <div className="font-display font-bold italic text-xs sm:text-sm tracking-widest text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
            CHECKPOINT
          </div>
          <div className="font-display font-bold italic text-xl sm:text-2xl leading-none text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)] tabular-nums">
            {telemetry.checkpointDistanceM} M
          </div>
          <svg viewBox="0 0 28 18" className="w-6 h-4 mt-0.5 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
            <polygon points="2,2 26,2 14,16" fill="#FACC15" stroke="#080A0F" strokeWidth="1.5" />
          </svg>
          <div className="w-[1.5px] h-7 bg-gradient-to-b from-white/85 to-transparent" />
        </div>
      )}

      {/* TOP BAR: LEFT (POSITION + MINI-MAP + RACE OBJECTIVE) & RIGHT (LAP + TIMER + PAUSE) */}
      <div className="flex items-start justify-between gap-3">
        {/* TOP LEFT CLUSTER */}
        <div className="flex flex-col items-start gap-2">
          {/* Position / Biome Header */}
          {telemetry.activeEvent ? (
            <div className="flex items-baseline gap-2 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
              <span className="font-display font-bold italic text-xs sm:text-sm tracking-wider text-slate-200 uppercase">
                POSITION
              </span>
              <span className="font-display font-bold italic text-2xl sm:text-3xl text-yellow-400 tabular-nums">
                {telemetry.activeEvent.position}
                <span className="text-white text-xl sm:text-2xl">
                  /{telemetry.activeEvent.totalRacers}
                </span>
              </span>
            </div>
          ) : (
            <div className="px-3 py-1 rounded-md bg-[#0B0E14]/82 border border-white/15 text-xs font-display font-bold tracking-wider text-amber-400 uppercase">
              {telemetry.biome} · {telemetry.surface}
            </div>
          )}

          {/* Circular Mini-Map */}
          <div
            className="pointer-events-auto cursor-pointer"
            onClick={onOpenMap}
            title="Open World Map"
          >
            <MiniMapCanvas
              playerX={telemetry.playerX}
              playerZ={telemetry.playerZ}
              playerYaw={telemetry.playerYaw}
              trafficDots={telemetry.trafficDots}
              racerDots={telemetry.racerDots}
              activeEvent={telemetry.activeEvent}
              activeWaypoint={telemetry.activeWaypoint}
            />
          </div>

          {/* Race Objective / GPS Strip */}
          {telemetry.activeEvent ? (
            <div className="px-3 py-1.5 rounded-lg bg-[#0B0E14]/84 border border-white/12 max-w-[230px]">
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-slate-300">
                RACE OBJECTIVE
              </div>
              <div className="flex items-center gap-2 text-xs text-white font-medium mt-0.5">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-yellow-400 shrink-0" />
                <span className="truncate">
                  {telemetry.activeEvent.mode === 'drift_zone'
                    ? `Drift ${Math.round(telemetry.activeEvent.driftScore).toLocaleString()} / ${(telemetry.activeEvent.event.targetValue ?? 10000).toLocaleString()}`
                    : telemetry.activeEvent.mode === 'speed_trap'
                      ? `Peak ${Math.round(telemetry.activeEvent.peakSpeedKmh)} / ${telemetry.activeEvent.event.targetValue} km/h`
                      : 'Reach the Checkpoint'}
                </span>
              </div>
            </div>
          ) : wpDist !== null && telemetry.waypointLabel ? (
            <div className="px-3 py-1.5 rounded-lg bg-[#0B0E14]/84 border border-cyan-500/40 text-xs">
              <div className="text-[10px] text-cyan-400 font-bold uppercase tracking-wider">
                GPS ROUTE
              </div>
              <div className="text-white font-medium truncate max-w-[200px]">
                {telemetry.waypointLabel} · <span className="font-mono-tech">{wpDist}m</span>
              </div>
            </div>
          ) : null}

          {telemetry.nearbyEvent && !telemetry.activeEvent && (
            <button
              onClick={() => onStartNearbyEvent(telemetry.nearbyEvent!)}
              className="pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs tracking-wide shadow-lg cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>START: {telemetry.nearbyEvent.title}</span>
            </button>
          )}
        </div>

        {/* TOP RIGHT CLUSTER: LAP + TIMER + CREDITS + PAUSE (II) */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2.5">
            {telemetry.activeEvent ? (
              <div className="flex flex-col items-end">
                <div className="flex items-baseline gap-1.5 drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                  <span className="font-display font-bold italic text-xs text-slate-200 uppercase">
                    LAP
                  </span>
                  <span className="font-display font-bold italic text-2xl sm:text-3xl text-white tabular-nums">
                    {telemetry.activeEvent.lap}/{telemetry.activeEvent.event.laps}
                  </span>
                </div>
                <div className="px-3 py-0.5 rounded-full bg-[#0B0E14]/86 border border-white/15 font-mono-tech font-bold text-xs sm:text-sm text-white">
                  {formatTime(telemetry.activeEvent.elapsedSec)}
                </div>
              </div>
            ) : (
              <div className="px-3.5 py-1.5 rounded-lg bg-[#0B0E14]/85 border border-white/12 text-right">
                <div className="text-[10px] text-slate-400">
                  LVL {progress.level} · {telemetry.cameraMode.replace('_', ' ')}
                </div>
                <div className="font-mono-tech font-bold text-xs sm:text-sm text-emerald-400">
                  ${progress.credits.toLocaleString()} CR
                </div>
              </div>
            )}

            <button
              onClick={onPause}
              className="pointer-events-auto w-11 h-11 rounded-full bg-[#0B0E14]/88 border-2 border-white/30 hover:border-amber-400 flex items-center justify-center text-white cursor-pointer shadow-lg"
              title="Pause (Esc)"
              aria-label="Pause Game"
            >
              <Pause className="w-5 h-5" />
            </button>
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
            {telemetry.activeEvent && (
              <button
                onClick={onAbortEvent}
                className="px-2.5 py-1 rounded bg-[#0B0E14]/85 border border-white/15 text-[11px] text-slate-300 hover:text-red-300 cursor-pointer"
              >
                Exit Race
              </button>
            )}
            <button
              onClick={onOpenGarage}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B0E14]/85 border border-white/15 hover:border-amber-400/60 text-amber-300 text-[11px] font-display font-bold cursor-pointer"
              title="Open 3D Garage"
              aria-label="Open 3D Garage"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">GARAGE</span>
            </button>
            <button
              onClick={onOpenMap}
              className="p-2 rounded-lg bg-[#0B0E14]/85 border border-white/15 hover:border-amber-400/60 text-slate-200 cursor-pointer"
              title="World Map"
              aria-label="Open World Map"
            >
              <MapIcon className="w-4 h-4" />
            </button>
            <button
              onClick={() => onToggleTouchHud(isTouchVisible)}
              className={`p-2 rounded-lg border cursor-pointer ${
                isTouchVisible
                  ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                  : 'bg-[#0B0E14]/85 border-white/15 hover:border-amber-400/60 text-slate-300'
              }`}
              title="Toggle On-Screen Steering Wheel & Pedals"
              aria-label="Toggle On-Screen Controls"
            >
              <Gamepad2 className="w-4 h-4" />
            </button>
            <button
              onClick={onToggleMute}
              className="p-2 rounded-lg bg-[#0B0E14]/85 border border-white/15 hover:border-amber-400/60 text-slate-200 cursor-pointer"
              title="Mute / Unmute"
              aria-label="Toggle Mute"
            >
              {settings.muted ? (
                <VolumeX className="w-4 h-4 text-slate-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-amber-400" />
              )}
            </button>
          </div>

          {/* Car Features Cockpit Bar: Drive Mode, Headlights, Turn Signals, Horn, Look-Back, Recover */}
          <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1">
            <button
              onClick={onCycleDriveMode}
              className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-display font-bold uppercase cursor-pointer ${
                telemetry.driveMode === 'drift'
                  ? 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-200'
                  : telemetry.driveMode === 'track'
                    ? 'bg-red-500/25 border-red-400 text-red-200'
                    : telemetry.driveMode === 'sport'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-[#0B0E14]/85 border-white/15 text-slate-300'
              }`}
              title="Drive Mode (M)"
            >
              <Gauge className="w-3 h-3" />
              <span>{telemetry.driveMode}</span>
            </button>

            <button
              onClick={onCycleHeadlights}
              className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-display font-bold uppercase cursor-pointer ${
                telemetry.headlightsActive
                  ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                  : 'bg-[#0B0E14]/85 border-white/15 text-slate-300'
              }`}
              title="Headlights Auto/On/Off (H)"
            >
              <Lightbulb className="w-3 h-3" />
              <span className="hidden sm:inline">{telemetry.headlightMode}</span>
            </button>

            <button
              onClick={() => onToggleSignal('left')}
              className={`p-1.5 rounded-md border cursor-pointer ${
                telemetry.signalMode === 'left' || telemetry.signalMode === 'hazard'
                  ? 'bg-amber-500/30 border-amber-400 text-amber-300'
                  : 'bg-[#0B0E14]/85 border-white/15 text-slate-300'
              }`}
              title="Left Turn Signal (Q)"
              aria-label="Left Signal"
            >
              <ArrowLeft className="w-3 h-3" />
            </button>
            <button
              onClick={() => onToggleSignal('hazard')}
              className={`p-1.5 rounded-md border cursor-pointer ${
                telemetry.signalMode === 'hazard'
                  ? 'bg-amber-500/30 border-amber-400 text-amber-300'
                  : 'bg-[#0B0E14]/85 border-white/15 text-slate-300'
              }`}
              title="Hazard Lights (Z)"
              aria-label="Hazard Lights"
            >
              <AlertTriangle className="w-3 h-3" />
            </button>
            <button
              onClick={() => onToggleSignal('right')}
              className={`p-1.5 rounded-md border cursor-pointer ${
                telemetry.signalMode === 'right' || telemetry.signalMode === 'hazard'
                  ? 'bg-amber-500/30 border-amber-400 text-amber-300'
                  : 'bg-[#0B0E14]/85 border-white/15 text-slate-300'
              }`}
              title="Right Turn Signal (E)"
              aria-label="Right Signal"
            >
              <ArrowRight className="w-3 h-3" />
            </button>

            <button
              onPointerDown={() => onHorn(true)}
              onPointerUp={() => onHorn(false)}
              onPointerCancel={() => onHorn(false)}
              onPointerLeave={() => onHorn(false)}
              className="p-1.5 rounded-md bg-[#0B0E14]/85 border border-white/15 hover:border-amber-400/60 text-slate-200 cursor-pointer active:bg-amber-500 active:text-black"
              title="Horn (L)"
              aria-label="Horn"
            >
              <Volume2 className="w-3 h-3" />
            </button>

            <button
              onPointerDown={() => onLookBack(true)}
              onPointerUp={() => onLookBack(false)}
              onPointerCancel={() => onLookBack(false)}
              onPointerLeave={() => onLookBack(false)}
              className="p-1.5 rounded-md bg-[#0B0E14]/85 border border-white/15 hover:border-cyan-400/60 text-slate-200 cursor-pointer active:bg-cyan-500 active:text-black"
              title="Look Back (B)"
              aria-label="Look Back"
            >
              <Eye className="w-3 h-3" />
            </button>

            <button
              onClick={onRecoverRoad}
              className="p-1.5 rounded-md bg-[#0B0E14]/85 border border-white/15 hover:border-emerald-400/60 text-slate-200 cursor-pointer"
              title="Reset Car to Nearest Road (R)"
              aria-label="Reset Car to Road"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* CENTER OVERLAYS: Countdown, Active Drift & Discovery Toasts */}
      <div className="flex flex-col items-center justify-center gap-2 pointer-events-none">
        {telemetry.activeEvent && telemetry.activeEvent.countdownSec > 0 && (
          <div className="font-display font-bold italic text-7xl text-amber-400 drop-shadow-[0_6px_24px_rgba(0,0,0,0.9)]">
            {Math.ceil(telemetry.activeEvent.countdownSec)}
          </div>
        )}

        {telemetry.isDrifting && (
          <div className="px-4 py-1.5 rounded-lg bg-[#0B0E14]/85 border border-cyan-400/50 text-center">
            <div className="font-display font-bold text-sm text-cyan-400 tracking-wider">
              DRIFT · {telemetry.driftPointsActive.toLocaleString()} PTS
            </div>
          </div>
        )}

        {toasts.map((t) => (
          <div
            key={t.id}
            className="px-4 py-2 rounded-lg bg-[#0B0E14]/92 border border-amber-400/50 text-center shadow-xl"
          >
            <div className="font-display font-bold text-sm text-amber-400">{t.title}</div>
            <div className="text-xs text-slate-200">{t.subtitle}</div>
          </div>
        ))}
      </div>

      {/* BOTTOM CLUSTER: LEFT STEERING WHEEL, CENTER TACHOMETER/SPEEDOMETER, RIGHT PEDALS + N2O */}
      <div className="flex items-end justify-between gap-2">
        {/* BOTTOM LEFT: Realistic Virtual Steering Wheel (Touch) or Desktop Hints */}
        <div className="min-w-[110px] sm:min-w-[140px]">
          {isTouchVisible ? (
            <div className="pointer-events-auto flex items-center gap-2">
              <div
                ref={wheelRef}
                onPointerDown={handleWheelPointerDown}
                onPointerMove={handleWheelPointerMove}
                onPointerUp={resetWheel}
                onPointerCancel={resetWheel}
                className="w-28 h-28 sm:w-32 sm:h-32 rounded-full touch-none cursor-grab active:cursor-grabbing drop-shadow-[0_8px_18px_rgba(0,0,0,0.8)]"
                style={{ transform: `rotate(${displayWheelAngle}deg)` }}
                aria-label="Virtual Steering Wheel"
              >
                <svg viewBox="0 0 140 140" className="w-full h-full">
                  <circle cx="70" cy="70" r="60" fill="none" stroke="#1e222b" strokeWidth="16" />
                  <circle cx="70" cy="70" r="60" fill="none" stroke="#3f4654" strokeWidth="11" strokeDasharray="3 4" />
                  <circle cx="70" cy="70" r="52" fill="none" stroke="#0f1218" strokeWidth="2" />
                  {/* Top center alignment stripe */}
                  <rect x="65" y="4" width="10" height="12" rx="2" fill="#EF4444" />
                  {/* Metallic 3-spoke core */}
                  <path d="M 16 62 L 50 66 L 50 78 L 18 76 Z" fill="#94a3b8" />
                  <path d="M 124 62 L 90 66 L 90 78 L 122 76 Z" fill="#94a3b8" />
                  <path d="M 56 84 L 84 84 L 78 124 L 62 124 Z" fill="#94a3b8" />
                  <circle cx="70" cy="72" r="22" fill="#181b22" stroke="#cbd5e1" strokeWidth="3" />
                  <circle cx="70" cy="72" r="14" fill="#0f172a" stroke="#F59E0B" strokeWidth="2" />
                </svg>
              </div>
            </div>
          ) : (
            <div className="hidden md:block px-3 py-2 rounded-lg bg-[#0B0E14]/82 border border-white/10 text-[11px] text-slate-300 font-mono-tech">
              W/S Drive · A/D Steer · Space Drift · Shift N2O · C Cam · H Lights · Q/E/Z Signals · M Mode · L Horn · R Recover
            </div>
          )}
        </div>

        {/* BOTTOM CENTER: Segmented Racing Tachometer, Gear, Speedometer & Nitro */}
        <div className="flex items-end gap-2.5">
          <div className="relative flex flex-col items-center justify-end px-4 pb-2 pt-3 rounded-t-2xl rounded-b-xl bg-[#0B0E14]/88 border border-white/15 shadow-2xl min-w-[205px] sm:min-w-[235px]">
            {/* Segmented Semi-Circular RPM Arc */}
            <svg viewBox="0 0 220 112" className="w-[195px] sm:w-[215px] h-[98px] overflow-visible">
              {Array.from({ length: totalSegments }).map((_, idx) => {
                const t0 = idx / totalSegments;
                const t1 = (idx + 0.72) / totalSegments;
                const a0 = Math.PI + t0 * Math.PI;
                const a1 = Math.PI + t1 * Math.PI;
                const r = 84;
                const cx = 110;
                const cy = 102;
                const x1 = cx + Math.cos(a0) * r;
                const y1 = cy + Math.sin(a0) * r;
                const x2 = cx + Math.cos(a1) * r;
                const y2 = cy + Math.sin(a1) * r;
                const isLit = idx < litSegments;
                const segColor =
                  idx >= 15
                    ? isLit
                      ? '#EF4444'
                      : 'rgba(239,68,68,0.22)'
                    : idx >= 10
                      ? isLit
                        ? '#F59E0B'
                        : 'rgba(245,158,11,0.2)'
                      : isLit
                        ? '#FACC15'
                        : 'rgba(255,255,255,0.14)';
                return (
                  <path
                    key={idx}
                    d={`M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`}
                    fill="none"
                    stroke={segColor}
                    strokeWidth="12"
                  />
                );
              })}
              {/* Curved RPM scale numerals (0..8) */}
              {[
                { label: '0', t: 0.03 },
                { label: '2', t: 0.25 },
                { label: '4', t: 0.5 },
                { label: '6', t: 0.75 },
                { label: '8', t: 0.97 },
              ].map((tick) => {
                const a = Math.PI + tick.t * Math.PI;
                const tx = 110 + Math.cos(a) * 66;
                const ty = 102 + Math.sin(a) * 66;
                return (
                  <text
                    key={tick.label}
                    x={tx}
                    y={ty}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="#cbd5e1"
                    fontSize="10"
                    fontWeight="700"
                    fontFamily="'Chakra Petch', sans-serif"
                  >
                    {tick.label}
                  </text>
                );
              })}
            </svg>

            <div className="absolute inset-x-0 bottom-2.5 flex items-end justify-center gap-3">
              {/* Gear Box */}
              <div className="px-2 py-0.5 rounded bg-white/10 border border-white/20 font-display font-bold italic text-xl text-white leading-tight mb-1">
                {telemetry.gear === -1 ? 'R' : telemetry.gear}
              </div>

              <div className="text-center">
                <div className="font-display font-bold italic text-4xl sm:text-5xl leading-none text-white tabular-nums">
                  {speedDisplay}
                </div>
                <div className="text-[10px] tracking-widest text-slate-300 font-bold mt-0.5">
                  {speedUnit}
                </div>
              </div>
            </div>
          </div>

          {/* Compact Nitro Gauge Pill next to Speedometer */}
          <button
            onPointerDown={() => onTouchInput({ nitro: true })}
            onPointerUp={() => onTouchInput({ nitro: false })}
            onPointerCancel={() => onTouchInput({ nitro: false })}
            onPointerLeave={() => onTouchInput({ nitro: false })}
            className="pointer-events-auto hidden sm:flex flex-col items-center justify-center w-14 h-14 rounded-full bg-[#0B0E14]/90 border-2 border-cyan-400/75 shadow-[0_0_18px_rgba(6,182,212,0.45)] cursor-pointer active:scale-95"
            title="Nitro Boost (Shift)"
          >
            <Zap className="w-4 h-4 text-cyan-300 fill-cyan-300" />
            <span className="font-display text-[9px] font-bold tracking-wider text-cyan-200 leading-tight">
              NITRO
            </span>
            <span className="font-mono-tech text-[9px] font-bold text-cyan-300 leading-none">
              {telemetry.nitro}%
            </span>
          </button>
        </div>

        {/* BOTTOM RIGHT: Camera Button, Glowing N2O, Handbrake & Realistic Pedals */}
        <div className="min-w-[110px] sm:min-w-[140px] flex flex-col items-end gap-2">
          {/* Camera Switch + N2O cluster */}
          <div className="pointer-events-auto flex flex-col items-end gap-2">
            <button
              onClick={onCycleCamera}
              className="w-10 h-10 rounded-full bg-[#0B0E14]/88 border border-white/25 hover:border-amber-400 flex items-center justify-center text-white cursor-pointer shadow-lg"
              title="Change Camera (C)"
              aria-label="Change Camera"
            >
              <Camera className="w-4 h-4" />
            </button>

            {isTouchVisible && (
              <button
                onPointerDown={() => onTouchInput({ nitro: true })}
                onPointerUp={() => onTouchInput({ nitro: false })}
                onPointerCancel={() => onTouchInput({ nitro: false })}
                onPointerLeave={() => onTouchInput({ nitro: false })}
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-cyan-950/90 border-2 border-cyan-300 shadow-[0_0_22px_rgba(34,211,238,0.55)] flex flex-col items-center justify-center text-cyan-100 active:scale-95 touch-none"
                aria-label="Nitro Boost"
              >
                <Zap className="w-5 h-5 text-cyan-300 fill-cyan-300" />
                <span className="font-display font-bold text-[10px] tracking-wider">N2O</span>
              </button>
            )}
          </div>

          {/* Mobile Pedals (BRAKE + ACCEL + DRIFT) */}
          {isTouchVisible ? (
            <div className="pointer-events-auto flex items-end gap-2">
              <button
                onPointerDown={() => onTouchInput({ handbrake: true })}
                onPointerUp={() => onTouchInput({ handbrake: false })}
                onPointerCancel={() => onTouchInput({ handbrake: false })}
                onPointerLeave={() => onTouchInput({ handbrake: false })}
                className="h-12 px-2.5 rounded-lg bg-[#0B0E14]/90 border border-white/25 text-slate-200 font-display font-bold text-[11px] active:bg-amber-500 active:text-black touch-none"
              >
                DRIFT
              </button>

              {/* Textured Brake Pedal */}
              <button
                onPointerDown={() => onTouchInput({ brake: 1 })}
                onPointerUp={() => onTouchInput({ brake: 0 })}
                onPointerCancel={() => onTouchInput({ brake: 0 })}
                onPointerLeave={() => onTouchInput({ brake: 0 })}
                className="w-14 h-16 sm:w-16 sm:h-18 rounded-xl bg-gradient-to-b from-slate-600 to-slate-800 border-2 border-slate-300/60 flex flex-col items-center justify-between p-2 shadow-xl active:scale-95 active:border-red-400 touch-none"
                aria-label="Brake Pedal"
              >
                <div className="w-full space-y-1">
                  <div className="h-1 bg-slate-900/70 rounded" />
                  <div className="h-1 bg-slate-900/70 rounded" />
                  <div className="h-1 bg-slate-900/70 rounded" />
                </div>
                <span className="font-display font-bold text-[10px] text-white tracking-wider">
                  BRAKE
                </span>
              </button>

              {/* Tall Textured Accelerator Pedal */}
              <button
                onPointerDown={() => onTouchInput({ throttle: 1 })}
                onPointerUp={() => onTouchInput({ throttle: 0 })}
                onPointerCancel={() => onTouchInput({ throttle: 0 })}
                onPointerLeave={() => onTouchInput({ throttle: 0 })}
                className="w-15 h-22 sm:w-17 sm:h-24 rounded-xl bg-gradient-to-b from-slate-500 to-slate-800 border-2 border-slate-200/70 flex flex-col items-center justify-between p-2 shadow-xl active:scale-95 active:border-emerald-400 touch-none"
                aria-label="Accelerator Pedal"
              >
                <div className="w-full space-y-1.5">
                  <div className="h-1.5 bg-slate-900/70 rounded" />
                  <div className="h-1.5 bg-slate-900/70 rounded" />
                  <div className="h-1.5 bg-slate-900/70 rounded" />
                  <div className="h-1.5 bg-slate-900/70 rounded" />
                </div>
                <span className="font-display font-bold text-[10px] text-white tracking-wider">
                  ACCEL
                </span>
              </button>
            </div>
          ) : (
            <div className="hidden md:block px-3 py-1.5 rounded-lg bg-[#0B0E14]/82 border border-white/10 text-[11px] font-mono-tech text-slate-300">
              {telemetry.rpm.toLocaleString()} RPM
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
