import React, { useEffect, useRef, useState } from 'react';
import {
  CornerUpRight,
  CornerUpLeft,
  ArrowUp,
  Volume2,
  VolumeX,
  Compass,
  AlertTriangle,
  SkipForward,
  Navigation,
  X,
} from 'lucide-react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
} from '@vis.gl/react-google-maps';
import type { RouteStop } from '../types/index.ts';
import { haversineKm } from '../lib/files.ts';

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const KERALA_BOUNDS = { north: 12.85, south: 8.15, west: 74.75, east: 77.48 };

interface LiveDriveHUDProps {
  stops: RouteStop[];
  initialStopIdx?: number;
  onExit: () => void;
}

function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function LiveDriveHUD({ stops, initialStopIdx = 0, onExit }: LiveDriveHUDProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [targetIdx, setTargetIdx] = useState(
    stops.length > 1 ? Math.min(stops.length - 1, Math.max(1, initialStopIdx)) : 0,
  );
  const [muted, setMuted] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<'locating' | 'live' | 'preview'>('locating');
  const [livePos, setLivePos] = useState<{ lat: number; lng: number; speedKmh: number; heading: number | null } | null>(
    null,
  );
  const [hazardFlash, setHazardFlash] = useState(false);
  const [headingOffset, setHeadingOffset] = useState(0);
  const [useRealMap, setUseRealMap] = useState(Boolean(GOOGLE_MAPS_API_KEY));

  const activeStop = stops[targetIdx] || stops[0];
  const prevStop = stops[Math.max(0, targetIdx - 1)] || activeStop;

  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsStatus('preview');
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsStatus('live');
        const spd = pos.coords.speed && pos.coords.speed > 0 ? Math.round(pos.coords.speed * 3.6) : 0;
        setLivePos({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speedKmh: spd,
          heading: pos.coords.heading ?? null,
        });
      },
      () => {
        setGpsStatus('preview');
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  const currentLat = livePos?.lat ?? prevStop?.lat ?? 11.5125;
  const currentLng = livePos?.lng ?? prevStop?.lng ?? 76.0209;
  const distKm = activeStop ? haversineKm(currentLat, currentLng, activeStop.lat, activeStop.lng) : 0;
  const speedKmh = livePos ? livePos.speedKmh : 38;
  const etaMinutes = Math.max(1, Math.round((distKm / Math.max(speedKmh > 6 ? speedKmh : 36, 18)) * 60));
  const arrivalDate = new Date(Date.now() + etaMinutes * 60000);
  const arrivalStr = arrivalDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  const targetBearing = activeStop
    ? computeBearingDeg(currentLat, currentLng, activeStop.lat, activeStop.lng)
    : 0;
  const relTurn =
    livePos?.heading !== null && livePos?.heading !== undefined
      ? ((targetBearing - livePos.heading + 540) % 360) - 180
      : Math.sin(targetIdx * 1.9) * 32;

  const turnType: 'left' | 'right' | 'straight' =
    relTurn < -22 ? 'left' : relTurn > 22 ? 'right' : 'straight';

  const distDisplay =
    distKm < 1 ? `${Math.max(50, Math.round(distKm * 1000))} m` : `${distKm.toFixed(1)} km`;

  // Optional speech cue when target stop changes (only if not muted)
  useEffect(() => {
    if (muted || !activeStop || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(
        `Heading towards ${activeStop.name}. ${distDisplay} remaining.`,
      );
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors on restricted devices
    }
    return () => {
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    };
  }, [activeStop?.id, muted]); // eslint-disable-line react-hooks/exhaustive-deps

  // Animated tilted 3D perspective road view
  useEffect(() => {
    let rafId = 0;
    let dashOffset = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const moveSpeed = gpsStatus === 'live' ? Math.max(0.2, speedKmh / 40) : 0.75;
      dashOffset = (dashOffset + dt * 110 * moveSpeed) % 60;

      const canvas = canvasRef.current;
      if (!canvas) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Clean daylight map ground (matches reference Live Drive screen)
      ctx.fillStyle = '#e8eef5';
      ctx.fillRect(0, 0, w, h);

      // Soft Kerala hills/greenery blocks on sides
      ctx.fillStyle = '#d1fae5';
      ctx.fillRect(0, 0, w * 0.24, h);
      ctx.fillRect(w * 0.76, 0, w * 0.24, h);

      const vanishY = h * 0.16;
      const curveShift = (turnType === 'left' ? -58 : turnType === 'right' ? 58 : 0) + headingOffset;
      const cxTop = w * 0.5 + curveShift;
      const cxBot = w * 0.5;
      const topHalf = 42;
      const botHalf = w * 0.34;

      // Subtle 3D side building/terrain blocks
      for (let i = 0; i < 6; i++) {
        const y0 = vanishY + ((i * 60 + dashOffset) % (h - vanishY));
        const prog = (y0 - vanishY) / (h - vanishY);
        const bw = 18 + prog * 34;
        const bh = 12 + prog * 26;
        const lx = cxTop + (cxBot - cxTop) * prog - (topHalf + (botHalf - topHalf) * prog) - bw - 14;
        const rx = cxTop + (cxBot - cxTop) * prog + (topHalf + (botHalf - topHalf) * prog) + 14;
        ctx.fillStyle = i % 2 === 0 ? '#cbd5e1' : '#e2e8f0';
        ctx.fillRect(lx, y0, bw, bh);
        ctx.fillRect(rx, y0, bw, bh);
        // Little green tree circles along Kerala road
        ctx.fillStyle = '#86efac';
        ctx.beginPath();
        ctx.arc(lx + bw + 7, y0 + bh * 0.5, 4 + prog * 4, 0, Math.PI * 2);
        ctx.arc(rx - 7, y0 + bh * 0.5, 4 + prog * 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Main tilted 3D asphalt road trapezoid
      ctx.beginPath();
      ctx.moveTo(cxTop - topHalf, vanishY);
      ctx.lineTo(cxTop + topHalf, vanishY);
      ctx.lineTo(cxBot + botHalf, h);
      ctx.lineTo(cxBot - botHalf, h);
      ctx.closePath();
      ctx.fillStyle = '#94a3b8';
      ctx.fill();

      // Road shoulder lines
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cxTop - topHalf, vanishY);
      ctx.lineTo(cxBot - botHalf, h);
      ctx.moveTo(cxTop + topHalf, vanishY);
      ctx.lineTo(cxBot + botHalf, h);
      ctx.stroke();

      // Animated dashed lane dividers
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([14, 16]);
      ctx.lineDashOffset = -dashOffset;
      for (const lane of [-0.34, 0.34]) {
        ctx.beginPath();
        ctx.moveTo(cxTop + topHalf * lane, vanishY);
        ctx.lineTo(cxBot + botHalf * lane, h);
        ctx.stroke();
      }
      ctx.restore();

      // Glowing blue/indigo live navigation route ribbon curving toward turn
      const carY = h * 0.72;
      ctx.save();
      ctx.lineCap = 'round';
      // Ribbon border
      ctx.beginPath();
      ctx.moveTo(cxBot, carY);
      ctx.quadraticCurveTo(cxBot, h * 0.42, cxTop, vanishY + 12);
      ctx.strokeStyle = '#1e1b4b';
      ctx.lineWidth = 14;
      ctx.stroke();
      // Ribbon core
      ctx.strokeStyle = '#4338ca';
      ctx.lineWidth = 10;
      ctx.stroke();
      // Inner highlight
      ctx.strokeStyle = '#818cf8';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();

      // Next stop floating blue badge above curve
      const badgeText = activeStop?.name ? (activeStop.name.length > 18 ? `${activeStop.name.slice(0, 17)}…` : activeStop.name) : 'Kerala Route';
      ctx.font = 'bold 11px system-ui, sans-serif';
      const bw = ctx.measureText(badgeText).width + 18;
      const bx = Math.min(Math.max(8, cxTop - bw / 2), w - bw - 8);
      const by = vanishY + 26;
      ctx.fillStyle = '#3730a3';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, 24, 7);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx + bw / 2, by + 12.5);

      // Top-down crisp white car icon at bottom center
      ctx.save();
      ctx.translate(cxBot, carY);
      // Shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.beginPath();
      ctx.roundRect(-14, -22, 28, 46, 8);
      ctx.fill();
      // Body
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-13, -24, 26, 44, 8);
      ctx.fill();
      ctx.stroke();
      // Windshield
      ctx.fillStyle = '#bae6fd';
      ctx.beginPath();
      ctx.roundRect(-9, -12, 18, 10, 3);
      ctx.fill();
      // Rear glass
      ctx.fillStyle = '#93c5fd';
      ctx.beginPath();
      ctx.roundRect(-8, 8, 16, 6, 2);
      ctx.fill();
      // Tail lights
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-10, 17, 5, 2.5);
      ctx.fillRect(5, 17, 5, 2.5);
      ctx.restore();

      // Current road pill beneath car
      const subText = prevStop?.name ? (prevStop.name.length > 20 ? `${prevStop.name.slice(0, 19)}…` : prevStop.name) : 'Kerala Hwy';
      ctx.font = 'bold 10px system-ui, sans-serif';
      const sw = ctx.measureText(subText).width + 16;
      const sx = cxBot - sw / 2;
      const sy = carY + 28;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, 20, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.fillText(subText, cxBot, sy + 10.5);

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [activeStop?.name, prevStop?.name, turnType, gpsStatus, speedKmh, headingOffset]);

  return (
    <div className="relative w-full h-[500px] rounded-2xl overflow-hidden border border-slate-300 dark:border-slate-700 shadow-lg bg-slate-100 flex flex-col">
      {/* Top dark-teal turn banner */}
      <div className="bg-teal-900 text-white px-3 pt-2.5 pb-2 z-10 shadow-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex flex-col items-center shrink-0">
              {turnType === 'left' ? (
                <CornerUpLeft className="w-7 h-7 text-white" strokeWidth={2.5} />
              ) : turnType === 'right' ? (
                <CornerUpRight className="w-7 h-7 text-white" strokeWidth={2.5} />
              ) : (
                <ArrowUp className="w-7 h-7 text-white" strokeWidth={2.5} />
              )}
              <span className="text-[10px] font-bold text-teal-100 tabular-nums leading-none mt-0.5">
                {distDisplay}
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-base font-bold leading-tight truncate">{activeStop?.name || 'Next Kerala Stop'}</p>
              <p className="text-[10px] text-teal-200 flex items-center gap-1 mt-0.5">
                <Navigation className="w-2.5 h-2.5" />
                {gpsStatus === 'live' ? 'Live GPS Real-Time' : gpsStatus === 'locating' ? 'Acquiring GPS…' : 'Route Preview (GPS off)'}
              </p>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-white/15 text-[9px] font-semibold shrink-0 tabular-nums">
            {targetIdx + 1}/{stops.length}
          </span>
        </div>

        {/* Lane guidance strip */}
        <div className="mt-2 pt-1.5 border-t border-teal-800/80 flex items-center justify-center gap-4 text-teal-400">
          <CornerUpLeft className={`w-4 h-4 ${turnType === 'left' ? 'text-white scale-110' : 'opacity-40'}`} />
          <ArrowUp className={`w-4 h-4 ${turnType === 'straight' ? 'text-white scale-110' : 'opacity-65'}`} />
          <ArrowUp className={`w-4 h-4 ${turnType === 'straight' ? 'text-white scale-110' : 'opacity-65'}`} />
          <CornerUpRight className={`w-4 h-4 ${turnType === 'right' ? 'text-white scale-110' : 'opacity-40'}`} />
        </div>
      </div>

      {/* Live 3D tilted road canvas OR Real 3D Google Map following GPS */}
      <div className="relative flex-1 min-h-0">
        {useRealMap && GOOGLE_MAPS_API_KEY ? (
          <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="en" region="IN">
            <GoogleMap
              center={{ lat: currentLat, lng: currentLng }}
              defaultZoom={16}
              defaultTilt={60}
              heading={livePos?.heading ?? targetBearing}
              mapTypeId="roadmap"
              restriction={{ latLngBounds: KERALA_BOUNDS, strictBounds: true }}
              minZoom={11}
              maxZoom={20}
              mapId="DEMO_MAP_ID"
              gestureHandling="greedy"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              {/* Current live vehicle dot */}
              <AdvancedMarker position={{ lat: currentLat, lng: currentLng }} title="You (Live)">
                <div className="w-7 h-7 rounded-full bg-indigo-600 border-2 border-white shadow-lg flex items-center justify-center">
                  <Navigation className="w-3.5 h-3.5 text-white" />
                </div>
              </AdvancedMarker>
              {/* Route stops with exact names */}
              {stops.map((s, idx) => (
                <AdvancedMarker key={s.id} position={{ lat: s.lat, lng: s.lng }} title={s.name}>
                  <div className="flex flex-col items-center">
                    <span className="mb-0.5 px-1.5 py-0.5 rounded bg-slate-900/90 text-white text-[9px] font-semibold shadow whitespace-nowrap max-w-[115px] truncate">
                      {s.name}
                    </span>
                    <span
                      className={`w-5 h-5 rounded-full border-2 border-white text-[9px] font-bold text-white flex items-center justify-center shadow ${
                        idx === targetIdx ? 'bg-indigo-600 ring-2 ring-indigo-300' : 'bg-emerald-600'
                      }`}
                    >
                      {idx + 1}
                    </span>
                  </div>
                </AdvancedMarker>
              ))}
            </GoogleMap>
          </APIProvider>
        ) : (
          <canvas ref={canvasRef} className="w-full h-full block" />
        )}

        {GOOGLE_MAPS_API_KEY && (
          <button
            type="button"
            onClick={() => setUseRealMap((v) => !v)}
            className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-white/95 border border-slate-300 text-slate-900 text-[10px] font-bold shadow-md z-10"
          >
            {useRealMap ? '3D Lane View' : 'Real 3D Map'}
          </button>
        )}

        {hazardFlash && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold shadow-md">
            Hazard marked on crew alert!
          </div>
        )}

        {/* Right floating circular buttons */}
        <div className="absolute right-2.5 bottom-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setHeadingOffset((v) => (v === 0 ? 12 : 0))}
            className="w-9 h-9 rounded-full bg-white shadow-md border border-slate-200 flex items-center justify-center text-rose-500 hover:bg-slate-50"
            title="Recenter compass"
          >
            <Compass className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setTargetIdx((i) => (i + 1) % Math.max(1, stops.length))}
            className="w-9 h-9 rounded-full bg-white shadow-md border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50"
            title="Next stop"
          >
            <SkipForward className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="w-9 h-9 rounded-full bg-white shadow-md border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50"
            title={muted ? 'Unmute voice guidance' : 'Mute voice guidance'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-slate-800" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setHazardFlash(true);
              setTimeout(() => setHazardFlash(false), 2200);
            }}
            className="w-9 h-9 rounded-full bg-white shadow-md border border-slate-200 flex items-center justify-center text-amber-500 hover:bg-amber-50"
            title="Report road hazard"
          >
            <AlertTriangle className="w-4 h-4" />
          </button>
        </div>

        {/* Bottom-left speed limit / current speed badge */}
        <div className="absolute left-2.5 bottom-4 bg-white rounded-xl shadow-md border border-slate-200 p-1.5 flex items-center gap-1.5">
          <div className="w-7 h-8 rounded border-2 border-slate-800 flex flex-col items-center justify-center leading-none">
            <span className="text-[6px] font-bold text-slate-600">MAX</span>
            <span className="text-xs font-extrabold text-slate-900 tabular-nums">50</span>
          </div>
          <div className="flex flex-col items-center leading-none pr-1">
            <span className="text-sm font-extrabold text-slate-900 tabular-nums">{speedKmh}</span>
            <span className="text-[8px] font-semibold text-slate-500">km/h</span>
          </div>
        </div>
      </div>

      {/* Bottom white ETA & Exit card */}
      <div className="bg-white border-t border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setTargetIdx((i) => (i + 1) % Math.max(1, stops.length))}
          className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 shrink-0"
          title="Switch next stop"
        >
          <SkipForward className="w-4 h-4" />
        </button>

        <div className="text-center min-w-0">
          <p className="text-lg font-extrabold text-emerald-600 leading-none tabular-nums">
            {etaMinutes} min
          </p>
          <p className="text-[11px] font-medium text-slate-500 mt-0.5 tabular-nums truncate">
            {distDisplay} · {arrivalStr}
          </p>
        </div>

        <button
          type="button"
          onClick={onExit}
          className="px-3.5 py-2 rounded-full bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold inline-flex items-center gap-1 shrink-0"
        >
          <X className="w-3.5 h-3.5" />
          Exit
        </button>
      </div>
    </div>
  );
}
