import React from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import {
  AIDifficulty,
  GameSettings,
  GraphicsPreset,
  TimeOfDay,
  WeatherType,
} from '../types/game';

interface SettingsModalProps {
  settings: GameSettings;
  onUpdate: (next: GameSettings) => void;
  onResetProgress: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdate,
  onResetProgress,
  onClose,
}) => {
  const graphics: GraphicsPreset[] = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'];
  const times: TimeOfDay[] = ['morning', 'afternoon', 'sunset', 'night'];
  const weathers: Array<{ id: WeatherType; label: string }> = [
    { id: 'clear', label: 'Clear Sunny' },
    { id: 'cloudy', label: 'Cloudy' },
    { id: 'rain', label: 'Rain' },
    { id: 'heavy_rain', label: 'Heavy Rain' },
    { id: 'fog', label: 'Fog' },
    { id: 'storm', label: 'Thunderstorm' },
  ];
  const difficulties: AIDifficulty[] = ['Easy', 'Medium', 'Hard', 'Pro'];

  return (
    <div className="fixed inset-0 z-40 bg-[#080A0F]/95 flex flex-col p-5 md:p-8 overflow-hidden">
      <div className="flex items-center justify-between pb-4 border-b border-white/12">
        <div className="flex items-center gap-4">
          <button
            onClick={onClose}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/5 border border-white/15 hover:border-amber-400/60 text-sm text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display font-bold text-2xl text-white">SETTINGS</h1>
            <p className="text-xs text-slate-400">
              Graphics quality, dynamic weather, time of day, audio, and controls
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-6 py-5 pr-1 max-w-5xl w-full mx-auto">
        {/* Graphics & Environment */}
        <div className="space-y-5 p-5 rounded-xl bg-[#0D111A] border border-white/10">
          <h2 className="font-display font-bold text-base text-amber-400 uppercase tracking-wider">
            Graphics & World Environment
          </h2>

          <div>
            <div className="text-xs text-slate-300 mb-2">Graphics Quality Preset</div>
            <div className="grid grid-cols-4 gap-2">
              {graphics.map((g) => (
                <button
                  key={g}
                  onClick={() => onUpdate({ ...settings, graphics: g })}
                  className={`py-2 rounded-lg text-xs font-display font-bold cursor-pointer border ${
                    settings.graphics === g
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:border-white/30'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-300">Time of Day</span>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.dynamicCycle}
                  onChange={(e) =>
                    onUpdate({ ...settings, dynamicCycle: e.target.checked })
                  }
                  className="accent-amber-500"
                />
                <span>Dynamic Day/Night Cycle</span>
              </label>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {times.map((t) => (
                <button
                  key={t}
                  onClick={() =>
                    onUpdate({ ...settings, timeOfDay: t, dynamicCycle: false })
                  }
                  className={`py-2 rounded-lg text-xs capitalize cursor-pointer border ${
                    !settings.dynamicCycle && settings.timeOfDay === t
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:border-white/30'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-300 mb-2">Dynamic Weather</div>
            <div className="grid grid-cols-3 gap-2">
              {weathers.map((w) => (
                <button
                  key={w.id}
                  onClick={() => onUpdate({ ...settings, weather: w.id })}
                  className={`py-2 px-2 rounded-lg text-xs cursor-pointer border ${
                    settings.weather === w.id
                      ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 font-semibold'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:border-white/30'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-300 mb-2">AI Opponent Difficulty</div>
            <div className="grid grid-cols-4 gap-2">
              {difficulties.map((d) => (
                <button
                  key={d}
                  onClick={() => onUpdate({ ...settings, aiDifficulty: d })}
                  className={`py-2 rounded-lg text-xs font-display font-bold cursor-pointer border ${
                    settings.aiDifficulty === d
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-white/5 text-slate-300 border-white/10'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Audio & Controls */}
        <div className="space-y-5 p-5 rounded-xl bg-[#0D111A] border border-white/10">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-base text-amber-400 uppercase tracking-wider">
              Audio & Controls
            </h2>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.muted}
                onChange={(e) => onUpdate({ ...settings, muted: e.target.checked })}
                className="accent-amber-500"
              />
              <span>Mute All Audio</span>
            </label>
          </div>

          <div className="space-y-3">
            {[
              { key: 'masterVolume' as const, label: 'Master Volume' },
              { key: 'engineVolume' as const, label: 'Engine & Exhaust' },
              { key: 'sfxVolume' as const, label: 'Tires, Nitro & Weather SFX' },
              { key: 'musicVolume' as const, label: 'Soundtrack Music' },
            ].map((sl) => (
              <div key={sl.key}>
                <div className="flex justify-between text-xs text-slate-300 mb-1">
                  <span>{sl.label}</span>
                  <span className="font-mono-tech text-amber-400">
                    {Math.round(settings[sl.key] * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings[sl.key]}
                  onChange={(e) =>
                    onUpdate({ ...settings, [sl.key]: parseFloat(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-4 pt-2 border-t border-white/10">
            <div>
              <div className="text-xs text-slate-300 mb-1.5">Speed Units</div>
              <div className="grid grid-cols-2 gap-2">
                {(['kmh', 'mph'] as const).map((u) => (
                  <button
                    key={u}
                    onClick={() => onUpdate({ ...settings, units: u })}
                    className={`py-1.5 rounded-lg text-xs uppercase font-mono-tech font-bold cursor-pointer border ${
                      settings.units === u
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-white/5 text-slate-300 border-white/10'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-300 mb-1.5">Touch Controls</div>
              <div className="grid grid-cols-3 gap-1">
                {(['auto', 'always', 'off'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => onUpdate({ ...settings, showTouchControls: m })}
                    className={`py-1.5 rounded-lg text-xs capitalize cursor-pointer border ${
                      settings.showTouchControls === m
                        ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                        : 'bg-white/5 text-slate-300 border-white/10'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs text-slate-300 mb-1">
              <span>Steering Sensitivity</span>
              <span className="font-mono-tech text-amber-400">
                {settings.steeringSensitivity.toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.4}
              step={0.05}
              value={settings.steeringSensitivity}
              onChange={(e) =>
                onUpdate({
                  ...settings,
                  steeringSensitivity: parseFloat(e.target.value),
                })
              }
              className="w-full accent-amber-500"
            />
          </div>

          <div className="pt-3 border-t border-white/10 flex items-center justify-between">
            <span className="text-xs text-slate-400">
              Gamepad & Keyboard (WASD/Arrows) supported
            </span>
            <button
              onClick={onResetProgress}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25 text-xs cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Career Save</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
