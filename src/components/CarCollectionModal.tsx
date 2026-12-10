import React, { useState } from 'react';
import { ArrowLeft, Check, Lock, ShoppingBag, Wrench } from 'lucide-react';
import {
  VEHICLES,
  computeVehicleStats,
  getDefaultCustomization,
  getPerformanceClass,
} from '../data/vehicles';
import { PlayerProgress, VehicleCategory } from '../types/game';

interface CarCollectionModalProps {
  progress: PlayerProgress;
  onSelectVehicle: (vehicleId: string) => void;
  onBuyVehicle: (vehicleId: string, price: number) => void;
  onOpenGarageWith: (vehicleId: string) => void;
  onClose: () => void;
}

const CATEGORIES: Array<'All' | VehicleCategory> = [
  'All',
  'Hypercars',
  'Supercars',
  'Sports Cars',
  'Muscle Cars',
  'Off-Road',
  'Rally Cars',
  'Classic Cars',
];

export const CarCollectionModal: React.FC<CarCollectionModalProps> = ({
  progress,
  onSelectVehicle,
  onBuyVehicle,
  onOpenGarageWith,
  onClose,
}) => {
  const [filter, setFilter] = useState<'All' | VehicleCategory>('All');

  const visibleCars =
    filter === 'All'
      ? VEHICLES
      : VEHICLES.filter((v) => v.category === filter);

  return (
    <div className="fixed inset-0 z-30 bg-[#080A0F]/94 flex flex-col p-5 md:p-8 overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/12">
        <div className="flex items-center gap-4">
          <button
            onClick={onClose}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/5 border border-white/15 hover:border-amber-400/60 text-sm font-medium text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display font-bold text-2xl text-white tracking-wide">
              CAR COLLECTION
            </h1>
            <p className="text-xs text-slate-400">
              {progress.ownedVehicleIds.length} of {VEHICLES.length} vehicles unlocked · Level {progress.level}
            </p>
          </div>
        </div>

        <div className="font-mono-tech font-bold text-base text-emerald-400">
          ${progress.credits.toLocaleString()} CR
        </div>
      </div>

      {/* Category Filter Bar */}
      <div className="flex items-center gap-2 py-3 overflow-x-auto shrink-0">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              filter === cat
                ? 'bg-amber-500 text-slate-950'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* 16-Car Grid */}
      <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 py-2 pr-1">
        {visibleCars.map((v) => {
          const owned = progress.ownedVehicleIds.includes(v.id);
          const selected = progress.selectedVehicleId === v.id;
          const custom = progress.customizations[v.id] || getDefaultCustomization(v);
          const stats = computeVehicleStats(v, custom.upgrades);
          const perf = getPerformanceClass(stats.performanceRating);
          const levelLocked = progress.level < v.unlockLevel && !owned;
          const canAfford = progress.credits >= v.price;

          return (
            <div
              key={v.id}
              className={`rounded-xl p-4 border flex flex-col justify-between gap-3 ${
                selected
                  ? 'bg-[#121722] border-amber-400'
                  : 'bg-[#0D111A] border-white/10'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-slate-400">
                      {v.brand} · {v.year} · {v.category}
                    </div>
                    <h2 className="font-display font-bold text-lg text-white">
                      {v.name}
                    </h2>
                  </div>
                  <span
                    className="px-2 py-0.5 rounded font-mono-tech font-bold text-xs text-white shrink-0"
                    style={{ backgroundColor: perf.color }}
                  >
                    {perf.label} {stats.performanceRating}
                  </span>
                </div>

                {/* Color Strip & Silhouette Tag */}
                <div className="mt-2.5 flex items-center gap-2.5">
                  <span
                    className="w-5 h-5 rounded-full border border-white/30 shrink-0"
                    style={{ backgroundColor: custom.color }}
                  />
                  <p className="text-xs text-slate-300 line-clamp-2">{v.description}</p>
                </div>

                {/* Compact Telemetry Strip */}
                <div className="mt-3 grid grid-cols-4 gap-2 text-center bg-black/30 rounded-lg p-2">
                  <div>
                    <div className="text-[10px] text-slate-400">TOP</div>
                    <div className="font-mono-tech font-bold text-xs text-white">
                      {stats.topSpeed}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">ACCEL</div>
                    <div className="font-mono-tech font-bold text-xs text-white">
                      {stats.acceleration}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">HANDL</div>
                    <div className="font-mono-tech font-bold text-xs text-white">
                      {stats.handling}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">LAUNCH</div>
                    <div className="font-mono-tech font-bold text-xs text-white">
                      {stats.launch}
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Row */}
              <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                {owned ? (
                  <>
                    <button
                      onClick={() => onSelectVehicle(v.id)}
                      className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-display font-bold cursor-pointer ${
                        selected
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{selected ? 'ACTIVE CAR' : 'SELECT CAR'}</span>
                    </button>
                    <button
                      onClick={() => onOpenGarageWith(v.id)}
                      className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-white cursor-pointer flex items-center gap-1"
                    >
                      <Wrench className="w-3.5 h-3.5 text-amber-400" />
                      <span>Tune</span>
                    </button>
                  </>
                ) : levelLocked ? (
                  <div className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg bg-white/5 text-slate-400 text-xs">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Unlocks at Level {v.unlockLevel}</span>
                  </div>
                ) : (
                  <button
                    disabled={!canAfford}
                    onClick={() => onBuyVehicle(v.id, v.price)}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-mono-tech font-bold ${
                      canAfford
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                        : 'bg-white/10 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>BUY ${v.price.toLocaleString()} CR</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
