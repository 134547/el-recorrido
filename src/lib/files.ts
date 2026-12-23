import type { MediaAttachmentKind } from '../types/index.ts';

export const ALLOWED_EXTENSIONS = [
  // Images
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'svg',
  // Videos
  'mp4', 'mov', 'webm', 'mkv', 'avi',
  // Documents
  'pdf', 'doc', 'docx', 'txt', 'rtf',
  // Spreadsheets
  'xls', 'xlsx', 'csv',
  // Presentations
  'ppt', 'pptx',
  // Audio
  'mp3', 'wav', 'm4a', 'aac', 'ogg',
  // Archives
  'zip', 'rar', '7z',
] as const;

export const ALLOWED_ACCEPT_ATTR = ALLOWED_EXTENSIONS.map((ext) => `.${ext}`).join(',');

export const MAX_DEFAULT_UPLOAD_MB = 25;

export function getFileExtension(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export function isExtensionAllowed(filename: string): boolean {
  const ext = getFileExtension(filename);
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(ext);
}

export function classifyFileKind(filename: string, mimeType = ''): MediaAttachmentKind {
  const ext = getFileExtension(filename);
  const mime = mimeType.toLowerCase();

  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'svg'].includes(ext) || mime.startsWith('image/')) {
    return 'photo';
  }
  if (['mp4', 'mov', 'webm', 'mkv', 'avi'].includes(ext) || mime.startsWith('video/')) {
    return 'video';
  }
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg'].includes(ext) || mime.startsWith('audio/')) {
    return 'audio';
  }
  if (['xls', 'xlsx', 'csv'].includes(ext) || mime.includes('spreadsheet') || mime === 'text/csv') {
    return 'spreadsheet';
  }
  if (['ppt', 'pptx'].includes(ext) || mime.includes('presentation')) {
    return 'presentation';
  }
  if (['zip', 'rar', '7z'].includes(ext) || mime.includes('zip') || mime.includes('rar') || mime.includes('7z')) {
    return 'archive';
  }
  if (['pdf', 'doc', 'docx', 'txt', 'rtf'].includes(ext) || mime === 'application/pdf' || mime.startsWith('text/')) {
    return 'document';
  }
  return 'other';
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? Math.round(val) : val.toFixed(1)} ${units[i]}`;
}

export function isSafeMediaUrl(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('/')) return !url.startsWith('//');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatClockTime(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export const WAYANAD_ASSETS = {
  heroSplash: '/src/assets/images/wayanad_hero_splash_1797785514129.jpg',
  soochiparaFalls: '/src/assets/images/wayanad_soochipara_falls_1797785515123.jpg',
  banasuraDam: '/src/assets/images/wayanad_banasura_dam_1797785514071.jpg',
  edakkalCaves: '/src/assets/images/wayanad_edakkal_caves_1797785514785.jpg',
  chembraPeak: '/src/assets/images/wayanad_chembra_peak_1797785515613.jpg',
  friendsGroup: '/src/assets/images/wayanad_friends_group_1797785515433.jpg',
} as const;
