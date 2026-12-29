import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mountain, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { isSafeMediaUrl } from '../lib/files.ts';

export const MIN_PHOTO_ZOOM = 1;
export const MAX_PHOTO_ZOOM = 10;

/**
 * Removes CDN downscale transform params (e.g. ImageKit ?tr=w-1600,q-85)
 * so deep zoom always fetches the full-resolution original asset.
 */
export function getFullQualityImageUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  if (!isSafeMediaUrl(rawUrl)) return '';
  if (rawUrl.startsWith('/') || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) {
    return rawUrl;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.searchParams.has('tr')) {
      parsed.searchParams.delete('tr');
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

interface Point {
  x: number;
  y: number;
}

interface ZoomableImageProps {
  src?: string;
  alt: string;
  /** Optional reset key (e.g. media id) so zoom resets automatically when switching photos */
  resetKey?: string | number;
  maxZoom?: number;
  onZoomChange?: (zoom: number) => void;
  className?: string;
  showControls?: boolean;
  showResolutionBadge?: boolean;
  enableKeyboard?: boolean;
  /** Optional click handler when user single-clicks/taps outside zoom gesture */
  onBackgroundClick?: () => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function touchDistance(a: React.Touch | Touch, b: React.Touch | Touch): number {
  const dx = a.clientX - b.clientX;
  const dy = a.clientY - b.clientY;
  return Math.hypot(dx, dy);
}

function touchMidpoint(a: React.Touch | Touch, b: React.Touch | Touch): Point {
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
  };
}

export function ZoomableImage({
  src,
  alt,
  resetKey,
  maxZoom = MAX_PHOTO_ZOOM,
  onZoomChange,
  className = '',
  showControls = true,
  showResolutionBadge = true,
  enableKeyboard = true,
  onBackgroundClick,
}: ZoomableImageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fullSrc = useMemo(() => getFullQualityImageUrl(src), [src]);

  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);

  const zoomRef = useRef(1);
  const panRef = useRef<Point>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; originX: number; originY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });
  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    startPan: Point;
    startMidLocal: Point;
  }>({
    active: false,
    startDist: 0,
    startZoom: 1,
    startPan: { x: 0, y: 0 },
    startMidLocal: { x: 0, y: 0 },
  });
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });

  useEffect(() => {
    zoomRef.current = zoom;
    onZoomChange?.(zoom);
  }, [zoom, onZoomChange]);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  // Reset image load state when source changes
  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    setNaturalSize({ w: 0, h: 0 });
  }, [fullSrc]);

  // Reset zoom/pan when switching photos
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
  }, [fullSrc, resetKey]);

  // Observe stage container size
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ w: rect.width, h: rect.height });
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Base "fit inside stage" rendered size (1x zoom)
  const fitSize = useMemo(() => {
    if (!stageSize.w || !stageSize.h || !naturalSize.w || !naturalSize.h) {
      return { w: 0, h: 0 };
    }
    const ratio = naturalSize.w / naturalSize.h;
    let w = stageSize.w;
    let h = w / ratio;
    if (h > stageSize.h) {
      h = stageSize.h;
      w = h * ratio;
    }
    return { w, h };
  }, [stageSize, naturalSize]);

  // Native 1:1 CSS pixel ratio relative to fit size (accounting for devicePixelRatio for true crispness)
  const nativeZoomFactor = useMemo(() => {
    if (!fitSize.w || !naturalSize.w) return 1;
    const dpr = typeof window !== 'undefined' ? Math.max(1, window.devicePixelRatio || 1) : 1;
    return clamp(naturalSize.w / (fitSize.w * dpr), 1, maxZoom);
  }, [fitSize.w, naturalSize.w, maxZoom]);

  const clampPan = useCallback(
    (nextPan: Point, nextZoom: number): Point => {
      if (nextZoom <= 1.001 || !fitSize.w || !fitSize.h || !stageSize.w || !stageSize.h) {
        return { x: 0, y: 0 };
      }
      const scaledW = fitSize.w * nextZoom;
      const scaledH = fitSize.h * nextZoom;
      const maxX = Math.max(0, (scaledW - stageSize.w) / 2);
      const maxY = Math.max(0, (scaledH - stageSize.h) / 2);
      return {
        x: clamp(nextPan.x, -maxX, maxX),
        y: clamp(nextPan.y, -maxY, maxY),
      };
    },
    [fitSize, stageSize],
  );

  // Re-clamp pan if container resizes while zoomed
  useEffect(() => {
    setPan((prev) => {
      const clamped = clampPan(prev, zoomRef.current);
      if (clamped.x === prev.x && clamped.y === prev.y) return prev;
      return clamped;
    });
  }, [clampPan]);

  const applyZoomAtPoint = useCallback(
    (targetZoom: number, localPointFromCenter?: Point) => {
      const nextZoom = clamp(targetZoom, MIN_PHOTO_ZOOM, maxZoom);
      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;

      if (nextZoom <= 1.001) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }

      const ratio = nextZoom / prevZoom;
      const focalX = localPointFromCenter?.x ?? 0;
      const focalY = localPointFromCenter?.y ?? 0;
      const rawNextPan: Point = {
        x: focalX - (focalX - prevPan.x) * ratio,
        y: focalY - (focalY - prevPan.y) * ratio,
      };
      const nextPan = clampPan(rawNextPan, nextZoom);
      setZoom(nextZoom);
      setPan(nextPan);
    },
    [clampPan, maxZoom],
  );

  const resetZoom = useCallback(() => {
    setIsInteracting(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const stepZoom = useCallback(
    (direction: 'in' | 'out') => {
      setIsInteracting(false);
      const cur = zoomRef.current;
      const factor = 1.45;
      const target = direction === 'in' ? cur * factor : cur / factor;
      applyZoomAtPoint(target);
    },
    [applyZoomAtPoint],
  );

  const toggleDoubleTapZoom = useCallback(
    (clientX: number, clientY: number) => {
      setIsInteracting(false);
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const localFromCenter = {
        x: clientX - (rect.left + rect.width / 2),
        y: clientY - (rect.top + rect.height / 2),
      };
      if (zoomRef.current > 1.2) {
        resetZoom();
      } else {
        const smartTarget = clamp(Math.max(2.6, nativeZoomFactor), 2.5, Math.min(4.5, maxZoom));
        applyZoomAtPoint(smartTarget, localFromCenter);
      }
    },
    [applyZoomAtPoint, maxZoom, nativeZoomFactor, resetZoom],
  );

  // Mouse wheel / trackpad pinch zoom centered at cursor
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      if (!loaded || failed) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = stage.getBoundingClientRect();
      const localFromCenter = {
        x: e.clientX - (rect.left + rect.width / 2),
        y: e.clientY - (rect.top + rect.height / 2),
      };
      // Smooth exponential wheel sensitivity (handles trackpad pinch ctrlKey smoothly too)
      const delta = clamp(e.deltaY, -120, 120);
      const intensity = e.ctrlKey ? 0.012 : 0.0028;
      const factor = Math.exp(-delta * intensity);
      setIsInteracting(true);
      applyZoomAtPoint(zoomRef.current * factor, localFromCenter);
      window.clearTimeout((onWheel as { _t?: number })._t);
      (onWheel as { _t?: number })._t = window.setTimeout(() => setIsInteracting(false), 120);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [applyZoomAtPoint, loaded, failed]);

  // Keyboard zoom controls (+, -, 0)
  useEffect(() => {
    if (!enableKeyboard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        stepZoom('in');
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        stepZoom('out');
      } else if (e.key === '0') {
        e.preventDefault();
        resetZoom();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enableKeyboard, stepZoom, resetZoom]);

  // Pointer drag (desktop mouse pan)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return; // Touch handled by dedicated multi-touch handlers
    if (e.button !== 0) return;
    if (zoomRef.current <= 1.01) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsInteracting(true);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: panRef.current.x,
      originY: panRef.current.y,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
    const nextPan = clampPan(
      { x: dragRef.current.originX + dx, y: dragRef.current.originY + dy },
      zoomRef.current,
    );
    setPan(nextPan);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (dragRef.current.active) {
      dragRef.current.active = false;
      setIsInteracting(false);
    }
  };

  // Multi-touch pinch + 1-finger pan + double-tap
  const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    if (e.touches.length === 2) {
      const dist = touchDistance(e.touches[0], e.touches[1]);
      const mid = touchMidpoint(e.touches[0], e.touches[1]);
      const rect = stage.getBoundingClientRect();
      setIsInteracting(true);
      dragRef.current.active = false;
      pinchRef.current = {
        active: true,
        startDist: Math.max(10, dist),
        startZoom: zoomRef.current,
        startPan: { ...panRef.current },
        startMidLocal: {
          x: mid.x - (rect.left + rect.width / 2),
          y: mid.y - (rect.top + rect.height / 2),
        },
      };
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const now = Date.now();
      const dt = now - lastTapRef.current.time;
      const dist = Math.hypot(t.clientX - lastTapRef.current.x, t.clientY - lastTapRef.current.y);
      if (dt < 280 && dist < 28) {
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        toggleDoubleTapZoom(t.clientX, t.clientY);
        return;
      }
      lastTapRef.current = { time: now, x: t.clientX, y: t.clientY };

      if (zoomRef.current > 1.01) {
        setIsInteracting(true);
        dragRef.current = {
          active: true,
          startX: t.clientX,
          startY: t.clientY,
          originX: panRef.current.x,
          originY: panRef.current.y,
          moved: false,
        };
      }
    }
  };

  const onTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    if (e.touches.length === 2 && pinchRef.current.active) {
      e.preventDefault();
      const dist = touchDistance(e.touches[0], e.touches[1]);
      const mid = touchMidpoint(e.touches[0], e.touches[1]);
      const rect = stage.getBoundingClientRect();
      const curMidLocal = {
        x: mid.x - (rect.left + rect.width / 2),
        y: mid.y - (rect.top + rect.height / 2),
      };
      const scaleFactor = dist / pinchRef.current.startDist;
      const nextZoom = clamp(pinchRef.current.startZoom * scaleFactor, MIN_PHOTO_ZOOM, maxZoom);
      const ratio = nextZoom / pinchRef.current.startZoom;
      const rawPan = {
        x: curMidLocal.x - (pinchRef.current.startMidLocal.x - pinchRef.current.startPan.x) * ratio,
        y: curMidLocal.y - (pinchRef.current.startMidLocal.y - pinchRef.current.startPan.y) * ratio,
      };
      setZoom(nextZoom);
      setPan(clampPan(rawPan, nextZoom));
      return;
    }

    if (e.touches.length === 1 && dragRef.current.active) {
      e.preventDefault();
      const t = e.touches[0];
      const dx = t.clientX - dragRef.current.startX;
      const dy = t.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
      setPan(
        clampPan(
          { x: dragRef.current.originX + dx, y: dragRef.current.originY + dy },
          zoomRef.current,
        ),
      );
    }
  };

  const onTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchRef.current.active = false;
    }
    if (e.touches.length === 0) {
      dragRef.current.active = false;
      setIsInteracting(false);
    }
  };

  const handleImgLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
    }
    setLoaded(true);
    setFailed(false);
  };

  // Explicit layout pixel sizing (NO CSS scale() GPU blur) so the browser always rasterizes from full native resolution!
  const hasFit = fitSize.w > 0 && fitSize.h > 0;
  const renderedWidth = hasFit ? fitSize.w * zoom : undefined;
  const renderedHeight = hasFit ? fitSize.h * zoom : undefined;
  const isZoomed = zoom > 1.01;
  const zoomPercent = Math.round(zoom * 100);

  if (!fullSrc || failed) {
    return (
      <div className={`flex flex-col items-center justify-center text-slate-300 ${className}`}>
        <Mountain className="w-12 h-12 opacity-60 mb-2" />
        <span className="text-xs font-medium opacity-80">{alt}</span>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full h-full select-none overflow-hidden ${className}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onBackgroundClick?.();
      }}
    >
      {/* Interactive Stage */}
      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        onDoubleClick={(e) => {
          e.stopPropagation();
          toggleDoubleTapZoom(e.clientX, e.clientY);
        }}
        className={`w-full h-full flex items-center justify-center touch-none ${
          isZoomed ? (isInteracting ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
        }`}
      >
        {!loaded && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/75 text-white text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              Loading HD original...
            </div>
          </div>
        )}

        <img
          src={fullSrc}
          alt={alt}
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={handleImgLoad}
          onError={() => {
            setLoaded(true);
            setFailed(true);
          }}
          style={{
            width: renderedWidth ? `${renderedWidth}px` : undefined,
            height: renderedHeight ? `${renderedHeight}px` : undefined,
            maxWidth: hasFit ? 'none' : '100%',
            maxHeight: hasFit ? 'none' : '100%',
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
            transition: isInteracting ? 'none' : 'width 180ms ease-out, height 180ms ease-out, transform 180ms ease-out',
            willChange: isInteracting ? 'transform' : 'auto',
          }}
          className={`block shrink-0 rounded-lg shadow-2xl object-contain pointer-events-none ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>

      {/* Floating HD Zoom Controls */}
      {showControls && loaded && (
        <div
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 px-2 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 text-white shadow-xl"
        >
          <button
            type="button"
            onClick={() => stepZoom('out')}
            disabled={zoom <= MIN_PHOTO_ZOOM + 0.01}
            className="p-1.5 rounded-full hover:bg-white/15 disabled:opacity-35 transition-colors"
            title="Zoom out (-)"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={resetZoom}
            className="min-w-[52px] px-2 py-1 rounded-full hover:bg-white/15 text-[11px] font-mono font-semibold tabular-nums text-center"
            title="Reset zoom (0)"
          >
            {zoomPercent}%
          </button>

          <button
            type="button"
            onClick={() => stepZoom('in')}
            disabled={zoom >= maxZoom - 0.01}
            className="p-1.5 rounded-full hover:bg-white/15 disabled:opacity-35 transition-colors"
            title="Zoom in (+)"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          {nativeZoomFactor > 1.15 && (
            <>
              <span className="w-px h-4 bg-white/20 mx-0.5" />
              <button
                type="button"
                onClick={() => {
                  setIsInteracting(false);
                  if (Math.abs(zoomRef.current - nativeZoomFactor) < 0.15) {
                    resetZoom();
                  } else {
                    applyZoomAtPoint(nativeZoomFactor);
                  }
                }}
                className={`px-2 py-1 rounded-full text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  Math.abs(zoom - nativeZoomFactor) < 0.15
                    ? 'bg-emerald-500 text-white'
                    : 'hover:bg-white/15 text-white/90'
                }`}
                title="View actual 1:1 original pixels"
              >
                1:1 HD
              </button>
            </>
          )}

          {isZoomed && (
            <button
              type="button"
              onClick={resetZoom}
              className="p-1.5 rounded-full hover:bg-white/15 text-white/90 transition-colors"
              title="Reset to fit (0)"
              aria-label="Reset zoom"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Subtle Native Resolution Badge */}
      {showResolutionBadge && loaded && naturalSize.w > 0 && (
        <div className="hidden sm:flex absolute bottom-3.5 right-4 z-10 pointer-events-none items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/60 backdrop-blur-md border border-white/10 text-[10px] font-mono text-white/75 tabular-nums">
          <span>
            {naturalSize.w}×{naturalSize.h}
          </span>
          <span className="text-emerald-400">HD</span>
        </div>
      )}
    </div>
  );
}
