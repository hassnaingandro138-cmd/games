import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  DoorOpen,
  Flame,
  Lightbulb,
  Play,
  Volume2,
  Wind,
  Wrench,
} from 'lucide-react';
import {
  PAINT_SWATCHES,
  VEHICLES,
  computeVehicleStats,
  getPerformanceClass,
  getUpgradeCost,
  getVehicleById,
} from '../data/vehicles';
import {
  CarCustomization,
  PaintFinish,
  PlayerProgress,
  RimStyle,
  SpoilerStyle,
  UpgradeLevels,
} from '../types/game';

interface GarageModalProps {
  progress: PlayerProgress;
  doorsOpen: boolean;
  wingUp: boolean;
  lightsOn: boolean;
  onToggleDoors: () => void;
  onToggleWing: () => void;
  onToggleLights: () => void;
  onRevEngine: (active: boolean) => void;
  onHorn: (active: boolean) => void;
  onUpdateCustomization: (vehicleId: string, custom: CarCustomization) => void;
  onUpgradePart: (vehicleId: string, part: keyof UpgradeLevels) => void;
  onSelectVehicle: (vehicleId: string) => void;
  onBack: () => void;
  onDriveNow: () => void;
}

type GarageTab = 'paint' | 'aero' | 'upgrades';

export const GarageModal: React.FC<GarageModalProps> = ({
  progress,
  doorsOpen,
  wingUp,
  lightsOn,
  onToggleDoors,
  onToggleWing,
  onToggleLights,
  onRevEngine,
  onHorn,
  onUpdateCustomization,
  onUpgradePart,
  onSelectVehicle,
  onBack,
  onDriveNow,
}) => {
  const [tab, setTab] = useState<GarageTab>('paint');
  const car = getVehicleById(progress.selectedVehicleId);
  const custom = progress.customizations[car.id];
  const stats = computeVehicleStats(car, custom.upgrades);
  const perfClass = getPerformanceClass(stats.performanceRating);
  const ownedCars = VEHICLES.filter((v) => progress.ownedVehicleIds.includes(v.id));

  const finishes: PaintFinish[] = ['metallic', 'gloss', 'pearl', 'matte'];
  const rimStyles: Array<{ id: RimStyle; label: string }> = [
    { id: '5-spoke', label: '5-Spoke' },
    { id: 'mesh', label: 'GT Mesh' },
    { id: 'deep-dish', label: 'Deep Dish' },
    { id: 'rally-aero', label: 'Turbofan' },
  ];
  const spoilers: Array<{ id: SpoilerStyle; label: string }> = [
    { id: 'none', label: 'Stock' },
    { id: 'lip', label: 'Carbon Lip' },
    { id: 'gt-wing', label: 'GT Wing' },
    { id: 'rally-wing', label: 'Rally Wing' },
  ];
  const upgradeList: Array<{ key: keyof UpgradeLevels; label: string; desc: string }> = [
    { key: 'engine', label: 'Engine & Twin-Turbo', desc: '+Top Speed & Acceleration' },
    { key: 'suspension', label: 'Coilover Suspension', desc: '+Cornering Stability' },
    { key: 'brakes', label: 'Carbon-Ceramic Brakes', desc: '+Stopping Power' },
    { key: 'tires', label: 'Semi-Slick Compound', desc: '+Grip & Launch' },
    { key: 'nitro', label: 'Nitrous Oxide System', desc: '+Boost Capacity' },
  ];

  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between p-4 md:p-6">
      {/* Top Bar + Live 3D Car Features Studio */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3 pointer-events-auto">
          <div className="flex items-center gap-3">
            <button
              onClick={onBack}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B0E14]/90 border border-white/15 hover:border-amber-400/60 text-sm font-medium text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <div className="px-4 py-2 rounded-lg bg-[#0B0E14]/90 border border-white/12">
              <div className="text-[11px] text-slate-400">
                {car.brand} · {car.category} · Drag to Orbit 360°
              </div>
              <div className="font-display font-bold text-lg text-white">
                {car.name}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-4 py-2 rounded-lg bg-[#0B0E14]/90 border border-white/12 text-right">
              <div className="text-[11px] text-slate-400">Garage Balance</div>
              <div className="font-mono-tech font-bold text-sm text-emerald-400">
                ${progress.credits.toLocaleString()} CR
              </div>
            </div>
            <button
              onClick={onDriveNow}
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm tracking-wide cursor-pointer"
            >
              <Play className="w-4 h-4 fill-slate-950" />
              <span>DRIVE CAR</span>
            </button>
          </div>
        </div>

        {/* Live 3D Car Features Strip (Interactive Turntable Controls) */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 self-start px-3 py-2 rounded-xl bg-[#0B0E14]/90 border border-white/12">
          <span className="text-[11px] font-display font-bold uppercase tracking-wider text-slate-400 mr-1">
            Car Studio:
          </span>
          <button
            onClick={onToggleDoors}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-bold border cursor-pointer ${
              doorsOpen
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-white/5 text-slate-200 border-white/12 hover:border-amber-400/50'
            }`}
          >
            <DoorOpen className="w-3.5 h-3.5" />
            <span>{doorsOpen ? 'Close Doors' : 'Open Doors'}</span>
          </button>

          <button
            onClick={onToggleLights}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-bold border cursor-pointer ${
              lightsOn
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400'
                : 'bg-white/5 text-slate-200 border-white/12 hover:border-cyan-400/50'
            }`}
          >
            <Lightbulb className="w-3.5 h-3.5" />
            <span>Lights {lightsOn ? 'ON' : 'OFF'}</span>
          </button>

          <button
            onClick={onToggleWing}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-bold border cursor-pointer ${
              wingUp
                ? 'bg-amber-500/20 text-amber-300 border-amber-400'
                : 'bg-white/5 text-slate-200 border-white/12 hover:border-amber-400/50'
            }`}
          >
            <Wind className="w-3.5 h-3.5" />
            <span>Active Wing {wingUp ? 'UP' : 'DOWN'}</span>
          </button>

          <button
            onPointerDown={() => onRevEngine(true)}
            onPointerUp={() => onRevEngine(false)}
            onPointerCancel={() => onRevEngine(false)}
            onPointerLeave={() => onRevEngine(false)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-bold bg-red-500/20 hover:bg-red-500/35 text-red-300 border border-red-400/50 cursor-pointer active:scale-95"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Hold to Rev</span>
          </button>

          <button
            onPointerDown={() => onHorn(true)}
            onPointerUp={() => onHorn(false)}
            onPointerCancel={() => onHorn(false)}
            onPointerLeave={() => onHorn(false)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-display font-bold bg-white/5 hover:bg-white/12 text-slate-200 border border-white/15 cursor-pointer active:scale-95"
          >
            <Volume2 className="w-3.5 h-3.5 text-amber-400" />
            <span>Horn</span>
          </button>
        </div>
      </div>

      {/* Bottom Dock + Compact Stat Card (Leaves center 3D turntable unobstructed) */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-end justify-between gap-4">
        {/* Live Telemetry & Owned Car Switcher */}
        <div className="pointer-events-auto w-full lg:w-[300px] p-4 rounded-xl bg-[#0B0E14]/92 border border-white/12 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-display font-bold uppercase tracking-wider text-slate-300">
              Performance Specs
            </span>
            <span
              className="px-2 py-0.5 rounded font-mono-tech font-bold text-xs text-white"
              style={{ backgroundColor: perfClass.color }}
            >
              {perfClass.label} {stats.performanceRating}
            </span>
          </div>

          <div className="space-y-1.5 text-xs">
            {[
              { label: 'Top Speed', val: `${stats.topSpeed} km/h`, pct: Math.min(100, (stats.topSpeed / 430) * 100) },
              { label: 'Acceleration', val: stats.acceleration, pct: stats.acceleration },
              { label: 'Handling', val: stats.handling, pct: stats.handling },
              { label: 'Braking', val: stats.braking, pct: stats.braking },
              { label: 'Launch', val: stats.launch, pct: stats.launch },
            ].map((s) => (
              <div key={s.label}>
                <div className="flex justify-between text-slate-300 mb-0.5">
                  <span>{s.label}</span>
                  <span className="font-mono-tech text-white">{s.val}</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-[width] duration-150"
                    style={{ width: `${s.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Quick Switch Owned Cars */}
          <div className="pt-2 border-t border-white/10">
            <div className="text-[11px] text-slate-400 mb-1.5">
              Switch Owned Vehicle ({ownedCars.length})
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {ownedCars.map((ov) => (
                <button
                  key={ov.id}
                  onClick={() => onSelectVehicle(ov.id)}
                  className={`px-2.5 py-1.5 rounded text-xs whitespace-nowrap shrink-0 cursor-pointer border ${
                    ov.id === car.id
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:border-white/30'
                  }`}
                >
                  {ov.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Customization & Upgrades Bottom Dock */}
        <div className="pointer-events-auto flex-1 max-w-[660px] p-4 rounded-xl bg-[#0B0E14]/92 border border-white/12">
          <div className="flex items-center gap-2 mb-3 border-b border-white/10 pb-2.5">
            {(
              [
                { id: 'paint', label: 'Paint & Finish' },
                { id: 'aero', label: 'Wheels & Spoiler' },
                { id: 'upgrades', label: 'Performance Upgrades' },
              ] as Array<{ id: GarageTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-bold tracking-wide cursor-pointer transition-colors ${
                  tab === t.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-white/5 text-slate-300 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'paint' && (
            <div className="space-y-3">
              <div>
                <div className="text-xs text-slate-400 mb-2">Body Paint Color</div>
                <div className="flex flex-wrap gap-2">
                  {PAINT_SWATCHES.map((sw) => (
                    <button
                      key={sw.hex}
                      onClick={() =>
                        onUpdateCustomization(car.id, { ...custom, color: sw.hex })
                      }
                      className={`w-8 h-8 rounded-full border-2 cursor-pointer flex items-center justify-center transition-transform hover:scale-110 ${
                        custom.color.toLowerCase() === sw.hex.toLowerCase()
                          ? 'border-white scale-110'
                          : 'border-white/20'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                      title={sw.name}
                    >
                      {custom.color.toLowerCase() === sw.hex.toLowerCase() && (
                        <Check className="w-4 h-4 text-white drop-shadow" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400 mb-2">Clearcoat & Finish</div>
                <div className="flex flex-wrap gap-2">
                  {finishes.map((f) => (
                    <button
                      key={f}
                      onClick={() =>
                        onUpdateCustomization(car.id, { ...custom, finish: f })
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs capitalize border cursor-pointer ${
                        custom.finish === f
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-semibold'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'aero' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="text-xs text-slate-400 mb-2">Alloy Wheel Rims</div>
                <div className="grid grid-cols-2 gap-2">
                  {rimStyles.map((r) => (
                    <button
                      key={r.id}
                      onClick={() =>
                        onUpdateCustomization(car.id, { ...custom, rimStyle: r.id })
                      }
                      className={`px-3 py-2 rounded-lg text-xs border cursor-pointer ${
                        custom.rimStyle === r.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-semibold'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                <div className="text-xs text-slate-400 mt-3 mb-1.5">Rim & Caliper Accent</div>
                <div className="flex items-center gap-2">
                  {['#D4D4D8', '#18181B', '#F59E0B', '#F8FAFC'].map((rc) => (
                    <button
                      key={rc}
                      onClick={() =>
                        onUpdateCustomization(car.id, { ...custom, rimColor: rc })
                      }
                      className={`w-6 h-6 rounded-full border cursor-pointer ${
                        custom.rimColor === rc ? 'border-amber-400 scale-110' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: rc }}
                    />
                  ))}
                  <span className="text-slate-600 mx-1">|</span>
                  {['#EF4444', '#F59E0B', '#06B6D4', '#10B981'].map((cc) => (
                    <button
                      key={cc}
                      onClick={() =>
                        onUpdateCustomization(car.id, { ...custom, caliperColor: cc })
                      }
                      className={`w-6 h-6 rounded-full border cursor-pointer ${
                        custom.caliperColor === cc ? 'border-white scale-110' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: cc }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400 mb-2">Rear Wing / Spoiler</div>
                <div className="grid grid-cols-2 gap-2">
                  {spoilers.map((sp) => (
                    <button
                      key={sp.id}
                      onClick={() =>
                        onUpdateCustomization(car.id, { ...custom, spoiler: sp.id })
                      }
                      className={`px-3 py-2 rounded-lg text-xs border cursor-pointer ${
                        custom.spoiler === sp.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-semibold'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:border-white/30'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'upgrades' && (
            <div className="space-y-2 max-h-[190px] overflow-y-auto pr-1">
              {upgradeList.map((u) => {
                const lvl = custom.upgrades[u.key];
                const isMax = lvl >= 4;
                const cost = getUpgradeCost(lvl);
                const canAfford = progress.credits >= cost;

                return (
                  <div
                    key={u.key}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-white/5 border border-white/10"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">
                        {u.label} <span className="text-amber-400 font-mono-tech">Tier {lvl}/4</span>
                      </div>
                      <div className="text-[11px] text-slate-400">{u.desc}</div>
                    </div>

                    <button
                      disabled={isMax || !canAfford}
                      onClick={() => onUpgradePart(car.id, u.key)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono-tech font-bold whitespace-nowrap shrink-0 ${
                        isMax
                          ? 'bg-emerald-500/20 text-emerald-300 cursor-default'
                          : canAfford
                            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                            : 'bg-white/10 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <Wrench className="w-3 h-3" />
                      <span>{isMax ? 'MAXED' : `$${cost.toLocaleString()}`}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
