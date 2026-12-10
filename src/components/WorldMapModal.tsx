import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Compass, Flag, Navigation } from 'lucide-react';
import {
  COMPILED_ROADS,
  LANDMARKS,
  Landmark,
  RACE_EVENTS,
  WORLD_RADIUS,
} from '../data/worldData';
import { RaceEvent, Vec2 } from '../types/game';

interface WorldMapModalProps {
  playerX: number;
  playerZ: number;
  activeWaypoint: Vec2 | null;
  onSetWaypoint: (pos: Vec2 | null, label: string | null) => void;
  onFastTravel: (x: number, z: number, label: string) => void;
  onStartEvent: (event: RaceEvent) => void;
  onClose: () => void;
}

type MapSelection =
  | { kind: 'event'; item: RaceEvent }
  | { kind: 'landmark'; item: Landmark };

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  playerX,
  playerZ,
  activeWaypoint,
  onSetWaypoint,
  onFastTravel,
  onStartEvent,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selected, setSelected] = useState<MapSelection>({
    kind: 'event',
    item: RACE_EVENTS[0],
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const half = size * 0.5;
    const scale = (size * 0.44) / WORLD_RADIUS;
    const toPx = (wx: number, wz: number): [number, number] => [
      half + wx * scale,
      half + wz * scale,
    ];

    // Deep ocean backdrop
    ctx.fillStyle = '#072235';
    ctx.fillRect(0, 0, size, size);

    // Island landmass silhouette
    ctx.fillStyle = '#1d3326';
    ctx.beginPath();
    ctx.arc(half, half, WORLD_RADIUS * scale * 0.94, 0, Math.PI * 2);
    ctx.fill();

    // Biome regions shading
    // Modern City (East-Central)
    const [cx, cy] = toPx(375, -30);
    ctx.fillStyle = 'rgba(71, 85, 105, 0.72)';
    ctx.fillRect(cx - 245 * scale, cy - 265 * scale, 495 * scale, 515 * scale);

    // Downtown Waterfront Lagoon (SW City block)
    const [lx0, ly0] = toPx(255, 46);
    ctx.fillStyle = 'rgba(6, 182, 212, 0.55)';
    ctx.fillRect(lx0, ly0, 96 * scale, 92 * scale);

    // Mountain Region (North-West)
    const [mx, my] = toPx(-260, -520);
    ctx.fillStyle = 'rgba(100, 116, 139, 0.55)';
    ctx.beginPath();
    ctx.arc(mx, my, 320 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Desert Region (South-West)
    const [dx, dy] = toPx(-380, 380);
    ctx.fillStyle = 'rgba(194, 120, 58, 0.55)';
    ctx.beginPath();
    ctx.arc(dx, dy, 340 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Tropical Coast rim (South-East)
    const [tx, ty] = toPx(620, 260);
    ctx.fillStyle = 'rgba(217, 185, 118, 0.42)';
    ctx.beginPath();
    ctx.arc(tx, ty, 320 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Biome labels
    ctx.font = 'bold 12px "Chakra Petch", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.textAlign = 'center';
    const labels: Array<[string, number, number]> = [
      ['MODERN CITY', 385, -40],
      ['MOUNTAIN REGION', -280, -540],
      ['DESERT REGION', -400, 390],
      ['TROPICAL COAST', 640, 290],
      ['COUNTRYSIDE', -280, -40],
    ];
    for (const [text, lx, lz] of labels) {
      const [px, py] = toPx(lx, lz);
      ctx.fillText(text, px, py);
    }

    // Roads
    for (const road of COMPILED_ROADS) {
      ctx.beginPath();
      road.samples.forEach((s, idx) => {
        const [rx, ry] = toPx(s.x, s.z);
        if (idx === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      });
      ctx.strokeStyle = road.surface === 'asphalt' ? '#94a3b8' : '#b4824f';
      ctx.lineWidth = Math.max(2.5, road.width * scale * 0.8);
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Landmarks (cyan diamonds)
    for (const lm of LANDMARKS) {
      const [lx, ly] = toPx(lm.pos.x, lm.pos.z);
      ctx.fillStyle = '#06B6D4';
      ctx.beginPath();
      ctx.moveTo(lx, ly - 7);
      ctx.lineTo(lx + 7, ly);
      ctx.lineTo(lx, ly + 7);
      ctx.lineTo(lx - 7, ly);
      ctx.closePath();
      ctx.fill();
    }

    // Race Events (amber circles)
    for (const ev of RACE_EVENTS) {
      const [ex, ey] = toPx(ev.startPos.x, ev.startPos.z);
      const isSel = selected.kind === 'event' && selected.item.id === ev.id;
      ctx.fillStyle = isSel ? '#FFFFFF' : '#F59E0B';
      ctx.beginPath();
      ctx.arc(ex, ey, isSel ? 8 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#080A0F';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Active GPS Waypoint
    if (activeWaypoint) {
      const [wx, wy] = toPx(activeWaypoint.x, activeWaypoint.z);
      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(wx, wy, 12, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Player Marker
    const [px, py] = toPx(playerX, playerZ);
    ctx.fillStyle = '#10B981';
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }, [playerX, playerZ, activeWaypoint, selected]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const clickY = ((e.clientY - rect.top) / rect.height) * canvas.height;

    const half = canvas.width * 0.5;
    const scale = (canvas.width * 0.44) / WORLD_RADIUS;
    const wx = (clickX - half) / scale;
    const wz = (clickY - half) / scale;

    let bestDist = 90;
    let pick: MapSelection | null = null;
    for (const ev of RACE_EVENTS) {
      const d = Math.hypot(wx - ev.startPos.x, wz - ev.startPos.z);
      if (d < bestDist) {
        bestDist = d;
        pick = { kind: 'event', item: ev };
      }
    }
    for (const lm of LANDMARKS) {
      const d = Math.hypot(wx - lm.pos.x, wz - lm.pos.z);
      if (d < bestDist) {
        bestDist = d;
        pick = { kind: 'landmark', item: lm };
      }
    }
    if (pick) setSelected(pick);
  };

  return (
    <div className="fixed inset-0 z-30 bg-[#080A0F]/95 flex flex-col p-4 md:p-7 overflow-hidden">
      <div className="flex items-center justify-between gap-4 pb-3 border-b border-white/12">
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
              INTERACTIVE WORLD MAP
            </h1>
            <p className="text-xs text-slate-400">
              Click any amber event marker or cyan landmark to navigate or fast travel
            </p>
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-4 text-xs text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block" /> Player
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" /> Race Event
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-cyan-400 inline-block" /> Landmark
          </span>
        </div>
      </div>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-5 pt-4 min-h-0">
        {/* Map Canvas */}
        <div className="flex items-center justify-center bg-[#061522] rounded-xl border border-white/10 p-2 min-h-0 overflow-hidden">
          <canvas
            ref={canvasRef}
            width={680}
            height={680}
            onClick={handleCanvasClick}
            className="max-h-full max-w-full aspect-square cursor-crosshair rounded-lg"
          />
        </div>

        {/* Right Inspector & Quick Event List */}
        <div className="flex flex-col gap-3 min-h-0">
          <div className="p-4 rounded-xl bg-[#0D111A] border border-white/12 space-y-3">
            {selected.kind === 'event' ? (
              <>
                <div className="text-xs font-display font-bold text-amber-400 uppercase">
                  {selected.item.type} · {selected.item.biome}
                </div>
                <h2 className="font-display font-bold text-xl text-white">
                  {selected.item.title}
                </h2>
                <p className="text-xs text-slate-300">{selected.item.description}</p>
                <div className="text-xs font-mono-tech text-emerald-400">
                  Reward: ${selected.item.rewardCredits.toLocaleString()} CR · {selected.item.rewardXp} XP
                </div>
                <div className="flex flex-col gap-2 pt-2">
                  <button
                    onClick={() => onStartEvent(selected.item)}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
                  >
                    <Flag className="w-4 h-4" />
                    <span>START EVENT NOW</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        onSetWaypoint(selected.item.startPos, selected.item.title);
                        onClose();
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-semibold cursor-pointer"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>Set GPS</span>
                    </button>
                    <button
                      onClick={() =>
                        onFastTravel(
                          selected.item.startPos.x,
                          selected.item.startPos.z,
                          selected.item.title,
                        )
                      }
                      className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-white/5 border border-white/15 text-white text-xs font-semibold cursor-pointer hover:border-white/40"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Fast Travel</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="text-xs font-display font-bold text-cyan-400 uppercase">
                  Exploration Landmark · {selected.item.biome}
                </div>
                <h2 className="font-display font-bold text-xl text-white">
                  {selected.item.name}
                </h2>
                <p className="text-xs text-slate-300">{selected.item.description}</p>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <button
                    onClick={() => {
                      onSetWaypoint(selected.item.pos, selected.item.name);
                      onClose();
                    }}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-semibold cursor-pointer"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Set GPS</span>
                  </button>
                  <button
                    onClick={() =>
                      onFastTravel(
                        selected.item.pos.x,
                        selected.item.pos.z,
                        selected.item.name,
                      )
                    }
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>Fast Travel</span>
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="flex-1 overflow-y-auto rounded-xl bg-[#0D111A] border border-white/10 p-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-1 mb-1">
              All Destinations
            </div>
            {RACE_EVENTS.map((ev) => (
              <button
                key={ev.id}
                onClick={() => setSelected({ kind: 'event', item: ev })}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs cursor-pointer flex items-center justify-between ${
                  selected.kind === 'event' && selected.item.id === ev.id
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                    : 'hover:bg-white/5 text-slate-200'
                }`}
              >
                <span className="font-medium truncate">{ev.title}</span>
                <span className="text-[10px] text-slate-400 shrink-0 ml-2">{ev.biome}</span>
              </button>
            ))}
            {LANDMARKS.map((lm) => (
              <button
                key={lm.id}
                onClick={() => setSelected({ kind: 'landmark', item: lm })}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs cursor-pointer flex items-center justify-between ${
                  selected.kind === 'landmark' && selected.item.id === lm.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                    : 'hover:bg-white/5 text-slate-300'
                }`}
              >
                <span className="font-medium truncate">{lm.name}</span>
                <span className="text-[10px] text-cyan-400 shrink-0 ml-2">Vista</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
