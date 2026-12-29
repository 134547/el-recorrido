import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ExternalLink, X } from 'lucide-react';
import { ZoomableImage, getFullQualityImageUrl } from './ZoomableImage.tsx';
import { triggerSingleDownload } from '../lib/uploadClient.ts';

export interface ZoomPhotoItem {
  id?: string;
  url: string;
  title?: string;
  subtitle?: string;
  filename?: string;
}

interface PhotoZoomModalProps {
  open: boolean;
  items: ZoomPhotoItem[];
  initialIndex?: number;
  onClose: () => void;
  canDownload?: boolean;
  extraAction?: {
    label: string;
    onClick: (item: ZoomPhotoItem) => void;
  };
}

export function PhotoZoomModal({
  open,
  items,
  initialIndex = 0,
  onClose,
  canDownload = true,
  extraAction,
}: PhotoZoomModalProps) {
  const [index, setIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (open) {
      setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1)));
      setZoom(1);
    }
  }, [open, initialIndex, items.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && items.length > 1 && zoom <= 1.05) {
        setIndex((i) => (i + 1) % items.length);
      } else if (e.key === 'ArrowLeft' && items.length > 1 && zoom <= 1.05) {
        setIndex((i) => (i - 1 + items.length) % items.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items.length, zoom, onClose]);

  if (!open || items.length === 0) return null;

  const current = items[Math.min(index, items.length - 1)];
  const originalUrl = getFullQualityImageUrl(current.url);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.title || 'Photo viewer'}
      className="fixed inset-0 z-[70] bg-slate-950/96 backdrop-blur-md flex flex-col"
    >
      {/* Top Bar */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-3 sm:px-5 py-3 border-b border-white/10 text-white">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-semibold truncate">
            {current.title || 'Photo'}
          </p>
          <p className="text-[11px] text-white/60 truncate">
            {items.length > 1 ? `${index + 1} / ${items.length}` : ''}
            {items.length > 1 && current.subtitle ? ' · ' : ''}
            {current.subtitle || (zoom > 1.05 ? 'Drag to pan · Double-tap or 0 to reset' : 'Pinch, scroll, or double-tap to zoom')}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {extraAction && (
            <button
              type="button"
              onClick={() => extraAction.onClick(current)}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white transition-colors"
            >
              {extraAction.label}
            </button>
          )}
          {canDownload && originalUrl && (
            <button
              type="button"
              onClick={() => triggerSingleDownload(originalUrl, current.filename || `${current.title || 'tourmate'}.jpg`, 'original')}
              className="p-2 rounded-xl bg-emerald-600/90 hover:bg-emerald-500 text-white transition-colors"
              title="Download Original Quality"
              aria-label="Download original"
            >
              <Download className="w-4 h-4" />
            </button>
          )}
          {originalUrl && (
            <a
              href={originalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
              title="Open original file"
              aria-label="Open original"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
            aria-label="Close photo viewer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Zoomable Stage */}
      <div className="relative flex-1 min-h-0 p-2 sm:p-5">
        <ZoomableImage
          src={current.url}
          alt={current.title || 'Photo'}
          resetKey={current.id || `${index}-${current.url}`}
          onZoomChange={setZoom}
        />

        {items.length > 1 && zoom <= 1.05 && (
          <>
            <button
              type="button"
              onClick={() => setIndex((i) => (i - 1 + items.length) % items.length)}
              className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/12 hover:bg-white/25 text-white z-20 transition-colors"
              aria-label="Previous photo"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setIndex((i) => (i + 1) % items.length)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/12 hover:bg-white/25 text-white z-20 transition-colors"
              aria-label="Next photo"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
