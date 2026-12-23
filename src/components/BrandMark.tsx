import React, { useState } from 'react';
import {
  FileText,
  FileSpreadsheet,
  Presentation,
  FileArchive,
  Music,
  Film,
  Image as ImageIcon,
  File as FileIcon,
  Mountain,
} from 'lucide-react';
import type { MediaAttachmentKind } from '../types/index.ts';
import { isSafeMediaUrl } from '../lib/files.ts';

export function TourMateLogo({ className = 'w-8 h-8', textClass = 'text-lg', showTagline = false }: { className?: string; textClass?: string; showTagline?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2 shrink-0">
      <div className={`rounded-xl bg-white p-0.5 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center shadow-sm overflow-hidden ${className}`}>
        <img src="/afnan-logo.png" alt="Afnan Friends" className="w-full h-full object-contain rounded-lg" />
      </div>
      <div className="leading-none">
        <span className={`font-display font-bold tracking-tight whitespace-nowrap ${textClass}`}>
          Afnan <span className="text-emerald-600 dark:text-emerald-400">Friends</span>
        </span>
        {showTagline && (
          <p className="text-[11px] opacity-80 mt-0.5 whitespace-nowrap">Travel · Connect · Remember</p>
        )}
      </div>
    </div>
  );
}

export function UserAvatar({
  src,
  name,
  size = 'md',
  online,
}: {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const sizeClass = {
    xs: 'w-6 h-6 text-[10px]',
    sm: 'w-8 h-8 text-xs',
    md: 'w-10 h-10 text-sm',
    lg: 'w-14 h-14 text-base',
    xl: 'w-20 h-20 text-xl',
  }[size];

  const initials = (name || 'T')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className={`relative shrink-0 ${sizeClass}`}>
      {src && isSafeMediaUrl(src) && !failed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full rounded-full object-cover border border-slate-200/70 dark:border-slate-700"
        />
      ) : (
        <div className="w-full h-full rounded-full bg-gradient-to-br from-emerald-500/90 to-blue-600/90 text-white font-semibold flex items-center justify-center select-none">
          {initials || 'T'}
        </div>
      )}
      {online && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </div>
  );
}

export function SafeMediaImage({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || !isSafeMediaUrl(src) || failed) {
    return (
      <div className={`bg-gradient-to-br from-emerald-900/15 via-slate-200/60 to-blue-900/15 dark:from-emerald-900/30 dark:via-slate-800 dark:to-blue-900/30 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 ${className}`}>
        <Mountain className="w-7 h-7 opacity-60 mb-1" />
        <span className="text-[11px] font-medium px-2 text-center truncate max-w-full">{alt}</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function FileKindIcon({ kind, className = 'w-5 h-5' }: { kind: MediaAttachmentKind; className?: string }) {
  switch (kind) {
    case 'photo':
    case 'gallery_ref':
      return <ImageIcon className={`${className} text-emerald-600 dark:text-emerald-400`} />;
    case 'video':
      return <Film className={`${className} text-purple-600 dark:text-purple-400`} />;
    case 'audio':
      return <Music className={`${className} text-pink-600 dark:text-pink-400`} />;
    case 'spreadsheet':
      return <FileSpreadsheet className={`${className} text-emerald-700 dark:text-emerald-400`} />;
    case 'presentation':
      return <Presentation className={`${className} text-amber-600 dark:text-amber-400`} />;
    case 'archive':
      return <FileArchive className={`${className} text-orange-600 dark:text-orange-400`} />;
    case 'document':
      return <FileText className={`${className} text-blue-600 dark:text-blue-400`} />;
    default:
      return <FileIcon className={`${className} text-slate-600 dark:text-slate-400`} />;
  }
}
