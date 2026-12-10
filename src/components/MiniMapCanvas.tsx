import React, { useEffect, useRef } from 'react';
import { COMPILED_ROADS, RACE_EVENTS } from '../data/worldData';
import { ActiveEventState, Vec2 } from '../types/game';

interface MiniMapCanvasProps {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  trafficDots: Array<{ x: number; z: number }>;
  racerDots: Array<{ x: number; z: number; isPlayer: boolean }>;
  activeEvent: ActiveEventState | null;
  activeWaypoint: Vec2 | null;
}

export const MiniMapCanvas: React.FC<MiniMapCanvasProps> = ({
  playerX,
  playerZ,
  playerYaw,
  trafficDots,
  racerDots,
  activeEvent,
  activeWaypoint,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 0.25;

    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.clip();

    // Translucent dark radar slate matching reference circular minimap
    ctx.fillStyle = 'rgba(18, 24, 36, 0.88)';
    ctx.fillRect(0, 0, w, h);

    // Rotate map around player heading so ahead is always UP (just like reference!)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(playerYaw);

    const toRel = (wx: number, wz: number): [number, number] => [
      (wx - playerX) * scale,
      (wz - playerZ) * scale,
    ];

    // Draw connected road network
    for (const road of COMPILED_ROADS) {
      ctx.beginPath();
      road.samples.forEach((s, idx) => {
        const [mx, my] = toRel(s.x, s.z);
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.strokeStyle = road.surface === 'asphalt' ? '#64748b' : '#8b6a4b';
      ctx.lineWidth = Math.max(3, road.width * scale * 0.88);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    // Active race route or GPS navigation line in glowing cyan
    if (activeEvent) {
      const cps = activeEvent.event.checkpoints;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let i = 0; i < cps.length; i++) {
        const idx = (activeEvent.checkpointIndex + i) % cps.length;
        const [cpx, cpy] = toRel(cps[idx].x, cps[idx].z);
        ctx.lineTo(cpx, cpy);
      }
      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Next checkpoint dot (bright yellow)
      const nxt = cps[activeEvent.checkpointIndex];
      const [nx, ny] = toRel(nxt.x, nxt.z);
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#080A0F';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      if (activeWaypoint) {
        const [wx, wy] = toRel(activeWaypoint.x, activeWaypoint.z);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(wx, wy);
        ctx.strokeStyle = '#22D3EE';
        ctx.lineWidth = 3.5;
        ctx.stroke();

        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(wx, wy, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const ev of RACE_EVENTS) {
        const [ex, ey] = toRel(ev.startPos.x, ev.startPos.z);
        if (Math.hypot(ex, ey) > cx + 8) continue;
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(ex, ey, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Traffic dots
    ctx.fillStyle = '#cbd5e1';
    for (const t of trafficDots) {
      const [tx, ty] = toRel(t.x, t.z);
      ctx.fillRect(tx - 1.5, ty - 1.5, 3, 3);
    }

    // Opponent dots (magenta/pink & gold like reference)
    for (let i = 0; i < racerDots.length; i++) {
      const [rx, ry] = toRel(racerDots[i].x, racerDots[i].z);
      ctx.fillStyle = i % 2 === 0 ? '#EC4899' : '#FACC15';
      ctx.beginPath();
      ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#080A0F';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    ctx.restore();

    // Player heading arrow centered pointing UP
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx + 6, cy + 6);
    ctx.lineTo(cx, cy + 2.5);
    ctx.lineTo(cx - 6, cy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // Crisp outer silver ring
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.stroke();
  }, [playerX, playerZ, playerYaw, trafficDots, racerDots, activeEvent, activeWaypoint]);

  return (
    <canvas
      ref={canvasRef}
      width={160}
      height={160}
      className="w-[122px] h-[122px] sm:w-[144px] sm:h-[144px] md:w-[158px] md:h-[158px] rounded-full shadow-xl"
    />
  );
};
