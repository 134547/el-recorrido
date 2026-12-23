import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, ZoomIn, ZoomOut, Pause, Play, Compass, MapPin } from 'lucide-react';
import type { RouteStop, LocationShare } from '../types/index.ts';

interface KeralaRoad3DViewProps {
  stops: RouteStop[];
  selectedStopId: string | null;
  onSelectStop: (id: string) => void;
  liveShares?: LocationShare[];
  userPos?: { lat: number; lng: number } | null;
}

// Simplified accurate geographic outline of Kerala, India (lat, lng)
const KERALA_OUTLINE: Array<[number, number]> = [
  [12.78, 74.92],
  [12.50, 74.98],
  [12.10, 75.15],
  [11.86, 75.37],
  [11.25, 75.77],
  [10.78, 75.92],
  [10.18, 76.19],
  [9.93, 76.26],
  [9.49, 76.33],
  [8.89, 76.58],
  [8.52, 76.92],
  [8.18, 77.12],
  [8.30, 77.26],
  [8.85, 77.20],
  [9.35, 77.18],
  [9.85, 77.15],
  [10.15, 77.05],
  [10.65, 76.82],
  [10.95, 76.78],
  [11.28, 76.48],
  [11.55, 76.38],
  [11.82, 76.28],
  [12.05, 76.02],
  [12.25, 75.75],
  [12.60, 75.35],
  [12.78, 74.92],
];

// Secondary glowing teal highway branches across Malabar & Wayanad
const KERALA_BRANCHES: Array<Array<[number, number]>> = [
  // Coastal NH-66 (Kasaragod -> Kozhikode -> Kochi -> TVM)
  [[12.50, 74.99], [11.87, 75.37], [11.25, 75.78], [10.78, 75.96], [9.93, 76.27], [8.89, 76.61], [8.52, 76.93]],
  // Thamarassery Churam & Wayanad feeder
  [[11.25, 75.78], [11.41, 75.94], [11.51, 76.02], [11.61, 76.08], [11.67, 76.26]],
  // Mananthavady -> Kuruva -> Sulthan Bathery
  [[11.80, 76.00], [11.82, 76.09], [11.66, 76.25]],
  // Nilambur -> Kozhikode connector
  [[11.28, 76.22], [11.25, 75.78]],
];

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function KeralaRoad3DView({
  stops,
  selectedStopId,
  onSelectStop,
  liveShares = [],
  userPos,
}: KeralaRoad3DViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const MIN_ZOOM = 1.12;
  const MAX_ZOOM = 2.4;
  const [yaw, setYaw] = useState(-0.42);
  const [pitch, setPitch] = useState(0.76);
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const dragRef = useRef<{ active: boolean; x: number; y: number; yaw: number; pitch: number }>({
    active: false,
    x: 0,
    y: 0,
    yaw: 0,
    pitch: 0,
  });
  const hitTargetsRef = useRef<Array<{ id: string; x: number; y: number; r: number }>>([]);

  // Compute projection bounds centered on route stops (strictly inside Kerala)
  const bounds = React.useMemo(() => {
    const valid = stops.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));
    if (valid.length === 0) {
      return { cLat: 11.58, cLng: 76.09, span: 0.42 };
    }
    const lats = valid.map((s) => s.lat);
    const lngs = valid.map((s) => s.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const cLat = (minLat + maxLat) / 2;
    const cLng = (minLng + maxLng) / 2;
    const span = Math.max(maxLat - minLat, maxLng - minLng, 0.24) * 1.45;
    return { cLat, cLng, span };
  }, [stops]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let localYaw = yaw;

    const toWorld = (lat: number, lng: number, elev = 0): Vec3 => {
      const scale = 2.6 / bounds.span;
      return {
        x: (lng - bounds.cLng) * scale,
        y: elev,
        z: -(lat - bounds.cLat) * scale,
      };
    };

    const project = (v: Vec3, w: number, h: number, yAngle: number, pAngle: number, zFactor: number) => {
      const cosY = Math.cos(yAngle);
      const sinY = Math.sin(yAngle);
      const cosP = Math.cos(pAngle);
      const sinP = Math.sin(pAngle);

      const rx = v.x * cosY - v.z * sinY;
      const rz = v.x * sinY + v.z * cosY;

      const ry = v.y * cosP - rz * sinP;
      const rz2 = v.y * sinP + rz * cosP;

      const camDist = 5.4 / zFactor;
      const depth = camDist + rz2;
      if (depth <= 0.4) return null;
      const fov = Math.min(w, h) * 0.92;
      return {
        sx: w / 2 + (rx / depth) * fov,
        sy: h / 2 - (ry / depth) * fov + 8,
        scale: fov / depth,
        depth,
      };
    };

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (autoOrbit && !dragRef.current.active) {
        localYaw += dt * 0.14;
      } else {
        localYaw = yaw;
      }

      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (!canvas || !wrap) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Dark studio radial gradient backdrop
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 12, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
      bg.addColorStop(0, '#1e2631');
      bg.addColorStop(0.55, '#11161d');
      bg.addColorStop(1, '#07090d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle perspective ground grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let i = -4; i <= 4; i++) {
        const p1 = project({ x: i * 0.65, y: -0.05, z: -2.6 }, w, h, localYaw, pitch, zoom);
        const p2 = project({ x: i * 0.65, y: -0.05, z: 2.6 }, w, h, localYaw, pitch, zoom);
        if (p1 && p2) {
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.stroke();
        }
        const q1 = project({ x: -2.6, y: -0.05, z: i * 0.65 }, w, h, localYaw, pitch, zoom);
        const q2 = project({ x: 2.6, y: -0.05, z: i * 0.65 }, w, h, localYaw, pitch, zoom);
        if (q1 && q2) {
          ctx.beginPath();
          ctx.moveTo(q1.sx, q1.sy);
          ctx.lineTo(q2.sx, q2.sy);
          ctx.stroke();
        }
      }

      // Kerala outline silhouette (subtle glowing teal border)
      ctx.save();
      ctx.beginPath();
      let started = false;
      for (const [lat, lng] of KERALA_OUTLINE) {
        const pt = project(toWorld(lat, lng, -0.04), w, h, localYaw, pitch, zoom);
        if (!pt) continue;
        if (!started) {
          ctx.moveTo(pt.sx, pt.sy);
          started = true;
        } else {
          ctx.lineTo(pt.sx, pt.sy);
        }
      }
      if (started) {
        ctx.closePath();
        ctx.fillStyle = 'rgba(13, 148, 136, 0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.25)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // Secondary glowing teal highway branches
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const branch of KERALA_BRANCHES) {
        ctx.beginPath();
        let hasPt = false;
        for (const [lat, lng] of branch) {
          const p = project(toWorld(lat, lng, 0.02), w, h, localYaw, pitch, zoom);
          if (!p) continue;
          if (!hasPt) {
            ctx.moveTo(p.sx, p.sy);
            hasPt = true;
          } else {
            ctx.lineTo(p.sx, p.sy);
          }
        }
        if (hasPt) {
          ctx.strokeStyle = 'rgba(45, 212, 191, 0.16)';
          ctx.lineWidth = 5;
          ctx.stroke();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
      ctx.restore();

      // Build smooth elevated 3D highway points between real stops
      const routePts: Array<{ x: number; y: number; lat: number; lng: number }> = [];
      const validStops = stops.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));

      // Ground shadow under raised gold highway
      if (validStops.length >= 2) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        validStops.forEach((s, i) => {
          const p = project(toWorld(s.lat, s.lng, -0.02), w, h, localYaw, pitch, zoom);
          if (!p) return;
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.lineWidth = 10;
        ctx.stroke();
        ctx.restore();

        // Raised glowing amber/gold road layers
        const layers = [
          { color: 'rgba(245, 158, 11, 0.22)', width: 12, elev: 0.11 },
          { color: '#d97706', width: 6.2, elev: 0.11 },
          { color: '#f59e0b', width: 4.0, elev: 0.13 },
          { color: '#fef08a', width: 1.5, elev: 0.145 },
        ];
        for (const layer of layers) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          validStops.forEach((s, i) => {
            const p = project(toWorld(s.lat, s.lng, layer.elev), w, h, localYaw, pitch, zoom);
            if (!p) return;
            if (i === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
            if (layer.width === 1.5) routePts.push({ x: p.sx, y: p.sy, lat: s.lat, lng: s.lng });
          });
          ctx.strokeStyle = layer.color;
          ctx.lineWidth = layer.width;
          ctx.stroke();
          ctx.restore();
        }
      }

      // Live animated pulse traveling along the route
      if (routePts.length >= 2) {
        const totalSeg = routePts.length - 1;
        const t = ((now * 0.00028) % 1) * totalSeg;
        const segIdx = Math.min(totalSeg - 1, Math.floor(t));
        const f = t - segIdx;
        const a = routePts[segIdx];
        const b = routePts[segIdx + 1];
        const px = a.x + (b.x - a.x) * f;
        const py = a.y + (b.y - a.y) * f;
        const glow = ctx.createRadialGradient(px, py, 1, px, py, 12);
        glow.addColorStop(0, '#fef9c3');
        glow.addColorStop(0.5, 'rgba(250, 204, 21, 0.7)');
        glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, 12, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw live user GPS pulse dot if available
      if (userPos) {
        const up = project(toWorld(userPos.lat, userPos.lng, 0.19), w, h, localYaw, pitch, zoom);
        if (up) {
          const pulse = 7 + Math.sin(now * 0.006) * 4;
          ctx.beginPath();
          ctx.arc(up.sx, up.sy, pulse, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(59, 130, 246, 0.28)';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(up.sx, up.sy, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#38bdf8';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.6;
          ctx.fill();
          ctx.stroke();
        }
      }

      // Draw live crew shares
      for (const ls of liveShares) {
        const lp = project(toWorld(ls.lat, ls.lng, 0.18), w, h, localYaw, pitch, zoom);
        if (!lp) continue;
        ctx.beginPath();
        ctx.arc(lp.sx, lp.sy, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#10b981';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.fill();
        ctx.stroke();
      }

      // Sort & render 3D circular waypoint pin badges with exact stop names
      const pins = validStops
        .map((s, idx) => {
          const base = project(toWorld(s.lat, s.lng, 0.14), w, h, localYaw, pitch, zoom);
          const top = project(toWorld(s.lat, s.lng, 0.34), w, h, localYaw, pitch, zoom);
          return base && top ? { s, idx, base, top } : null;
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => b.base.depth - a.base.depth);

      hitTargetsRef.current = [];

      for (const { s, idx, base, top } of pins) {
        const selected = s.id === selectedStopId;
        const fill =
          s.category === 'start'
            ? '#10b981'
            : s.category === 'end'
              ? '#f43f5e'
              : s.category === 'restaurant'
                ? '#f59e0b'
                : s.category === 'hotel'
                  ? '#8b5cf6'
                  : '#0ea5e9';

        // Vertical pin stalk
        ctx.strokeStyle = selected ? '#fef08a' : 'rgba(255,255,255,0.55)';
        ctx.lineWidth = selected ? 2 : 1.2;
        ctx.beginPath();
        ctx.moveTo(base.sx, base.sy);
        ctx.lineTo(top.sx, top.sy);
        ctx.stroke();

        // Circular badge
        const r = selected ? 11.5 : 9.5;
        ctx.beginPath();
        ctx.arc(top.sx, top.sy, r + 3, 0, Math.PI * 2);
        ctx.fillStyle = selected ? 'rgba(254, 240, 138, 0.35)' : 'rgba(14, 165, 233, 0.18)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(top.sx, top.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = selected ? 2.2 : 1.5;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), top.sx, top.sy + 0.5);

        // Exact Place Name floating pill
        const shortName = s.name.length > 20 ? `${s.name.slice(0, 19)}…` : s.name;
        ctx.font = selected ? 'bold 10px system-ui, sans-serif' : '600 9px system-ui, sans-serif';
        const tw = ctx.measureText(shortName).width;
        const pw = tw + 10;
        const ph = 15;
        const px = Math.min(Math.max(4, top.sx - pw / 2), w - pw - 4);
        const py = Math.max(4, top.sy - r - ph - 4);

        ctx.fillStyle = selected ? 'rgba(15, 23, 42, 0.96)' : 'rgba(15, 23, 42, 0.80)';
        ctx.strokeStyle = selected ? '#facc15' : 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = selected ? 1.4 : 0.8;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = selected ? '#fef08a' : '#f8fafc';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(shortName, px + 5, py + ph / 2 + 0.5);

        hitTargetsRef.current.push({ id: s.id, x: top.sx, y: top.sy, r: r + 10 });
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [stops, selectedStopId, bounds, yaw, pitch, zoom, autoOrbit, userPos, liveShares]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setAutoOrbit(false);
    dragRef.current = { active: true, x: e.clientX, y: e.clientY, yaw, pitch };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setYaw(dragRef.current.yaw + dx * 0.009);
    setPitch(Math.min(1.32, Math.max(0.28, dragRef.current.pitch + dy * 0.006)));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const moved = Math.hypot(e.clientX - dragRef.current.x, e.clientY - dragRef.current.y);
    dragRef.current.active = false;
    if (moved < 6) {
      const rect = e.currentTarget.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const hit = [...hitTargetsRef.current].reverse().find((t) => Math.hypot(lx - t.x, ly - t.y) <= t.r);
      if (hit) onSelectStop(hit.id);
    }
  };

  return (
    <div ref={wrapRef} className="relative w-full h-[330px] rounded-xl overflow-hidden bg-slate-950 border border-slate-800 select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="w-full h-full touch-none cursor-grab active:cursor-grabbing"
      />

      {/* Top badge */}
      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900/85 border border-amber-400/30 text-[10px] font-semibold text-amber-200 backdrop-blur-md">
        <Compass className="w-3 h-3 text-amber-400" />
        Kerala 3D Road Network
      </div>

      {/* Right floating 3D controls */}
      <div className="absolute right-2.5 top-2.5 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setAutoOrbit((v) => !v)}
          title={autoOrbit ? 'Pause 3D orbit' : 'Auto orbit 3D'}
          className="w-7 h-7 rounded-full bg-slate-900/85 border border-white/15 text-white flex items-center justify-center hover:bg-slate-800"
        >
          {autoOrbit ? <Pause className="w-3.5 h-3.5 text-amber-300" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.22).toFixed(2))))}
          disabled={zoom >= MAX_ZOOM}
          title="Zoom in"
          className="w-7 h-7 rounded-full bg-slate-900/85 border border-white/15 text-white flex items-center justify-center hover:bg-slate-800 disabled:opacity-35"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.22).toFixed(2))))}
          disabled={zoom <= MIN_ZOOM}
          title="Zoom out locked at fixed view"
          className="w-7 h-7 rounded-full bg-slate-900/85 border border-white/15 text-white flex items-center justify-center hover:bg-slate-800 disabled:opacity-35"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setYaw(-0.42);
            setPitch(0.76);
            setZoom(MIN_ZOOM);
            setAutoOrbit(true);
          }}
          title="Reset 3D angle"
          className="w-7 h-7 rounded-full bg-slate-900/85 border border-white/15 text-white flex items-center justify-center hover:bg-slate-800"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Hint footer */}
      <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[9px] text-slate-300/80 pointer-events-none">
        <span className="inline-flex items-center gap-1 bg-slate-900/75 px-2 py-0.5 rounded-full border border-white/10">
          <MapPin className="w-2.5 h-2.5 text-amber-400" />
          Drag to rotate 360° · Tap pin
        </span>
        <span className="bg-slate-900/75 px-2 py-0.5 rounded-full border border-white/10 tabular-nums">
          {stops.length} Kerala stops
        </span>
      </div>
    </div>
  );
}
