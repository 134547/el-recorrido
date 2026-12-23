import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  RefreshCw,
  Download,
  Upload,
  Sparkles,
  Smile,
  SlidersHorizontal,
  Shirt,
  Image as ImageIcon,
  Wand2,
  Zap,
  ZapOff,
  Timer,
  Grid3X3,
  Check,
  X,
  RotateCcw,
  Loader2,
  Globe,
  Lock,
  FlipHorizontal2,
  FolderOpen,
  Trash2,
} from 'lucide-react';
import { addDoc, collection } from '../lib/firestoreBridge.ts';
import { db, getAuthBearerHeaders } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DEFAULT_TOUR_ID, logActivity } from '../lib/tourService.ts';
import { uploadFileWithProgress } from '../lib/uploadClient.ts';

type CameraToolTab = 'filters' | 'props' | 'outfit' | 'bg' | 'style';
type FrameStyle = 'none' | 'afnan' | 'gold' | 'polaroid' | 'timestamp';

interface FilterPreset {
  id: string;
  label: string;
  css: string;
  swatch: string;
}

interface PlacedProp {
  id: string;
  emoji: string;
  label: string;
  x: number; // 0..1 relative to canvas width
  y: number; // 0..1 relative to canvas height
  scale: number; // 0.5..2.5
}

const FILTER_PRESETS: FilterPreset[] = [
  { id: 'normal', label: 'Normal', css: 'none', swatch: 'from-slate-200 to-slate-400' },
  { id: 'beauty', label: 'Beauty', css: 'brightness(1.08) contrast(0.96) saturate(1.1) blur(0.35px)', swatch: 'from-pink-200 to-amber-100' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(1.45) contrast(1.12)', swatch: 'from-emerald-400 to-cyan-400' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.24) saturate(1.25) brightness(1.05)', swatch: 'from-amber-300 to-orange-400' },
  { id: 'kerala', label: 'Kerala', css: 'hue-rotate(-8deg) saturate(1.38) contrast(1.08)', swatch: 'from-green-500 to-emerald-700' },
  { id: 'mist', label: 'Mist', css: 'brightness(1.06) contrast(0.88) saturate(0.85)', swatch: 'from-slate-200 to-blue-200' },
  { id: 'vintage', label: '90s', css: 'sepia(0.42) contrast(1.08) brightness(0.98)', swatch: 'from-yellow-700 to-amber-400' },
  { id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.25)', swatch: 'from-slate-900 to-slate-400' },
  { id: 'sunset', label: 'Sunset', css: 'sepia(0.3) hue-rotate(-18deg) saturate(1.45) brightness(1.04)', swatch: 'from-rose-500 to-amber-400' },
  { id: 'dreamy', label: 'Dreamy', css: 'brightness(1.12) saturate(1.2) hue-rotate(8deg)', swatch: 'from-violet-300 to-pink-300' },
  { id: 'crisp', label: 'Crisp', css: 'contrast(1.22) saturate(1.15) brightness(1.02)', swatch: 'from-sky-400 to-indigo-500' },
  { id: 'neon', label: 'Neon', css: 'contrast(1.25) saturate(1.65) hue-rotate(25deg)', swatch: 'from-fuchsia-500 to-cyan-400' },
];

const AR_PROPS: Array<{ emoji: string; label: string; defaultY: number; defaultScale: number }> = [
  { emoji: '🕶️', label: 'Shades', defaultY: 0.38, defaultScale: 1.3 },
  { emoji: '👑', label: 'Crown', defaultY: 0.18, defaultScale: 1.2 },
  { emoji: '🎓', label: 'Grad Cap', defaultY: 0.18, defaultScale: 1.35 },
  { emoji: '🥳', label: 'Party Hat', defaultY: 0.2, defaultScale: 1.15 },
  { emoji: '🤠', label: 'Cowboy', defaultY: 0.19, defaultScale: 1.35 },
  { emoji: '😇', label: 'Halo', defaultY: 0.17, defaultScale: 1.2 },
  { emoji: '😍', label: 'Hearts', defaultY: 0.38, defaultScale: 1.15 },
  { emoji: '🥸', label: 'Mustache', defaultY: 0.45, defaultScale: 1.25 },
  { emoji: '✨', label: 'Sparkle', defaultY: 0.28, defaultScale: 1.1 },
  { emoji: '🔥', label: 'Fire', defaultY: 0.72, defaultScale: 1.15 },
  { emoji: '🦋', label: 'Butterfly', defaultY: 0.28, defaultScale: 1.1 },
  { emoji: '🌺', label: 'Flower', defaultY: 0.25, defaultScale: 1.05 },
  { emoji: '😈', label: 'Horns', defaultY: 0.2, defaultScale: 1.15 },
  { emoji: '⭐', label: 'Star', defaultY: 0.3, defaultScale: 1.05 },
  { emoji: '💖', label: 'Love', defaultY: 0.72, defaultScale: 1.05 },
  { emoji: '✌️', label: 'Peace', defaultY: 0.72, defaultScale: 1.05 },
];

const FRAME_STYLES: Array<{ id: FrameStyle; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'afnan', label: 'Afnan Friends' },
  { id: 'gold', label: 'Kerala Gold' },
  { id: 'polaroid', label: 'Polaroid' },
  { id: 'timestamp', label: 'Live Date' },
];

const AI_OUTFITS = [
  { id: 'kasavu', label: 'Kerala Mundu', prompt: 'Dress the person(s) naturally in an authentic Kerala traditional white and gold kasavu shirt and mundu outfit while keeping their exact faces, identities, hair, and pose unchanged.' },
  { id: 'sherwani', label: 'Royal Sherwani', prompt: 'Change the person(s) clothing into an elegant royal embroidered cream-and-gold Indian sherwani outfit, keeping their exact faces, identities, hair, and expression completely unchanged.' },
  { id: 'blazer', label: 'Smart Suit', prompt: 'Change the person(s) outfit into a sharp tailored dark navy designer blazer suit with crisp white shirt, keeping faces, identities, hair, and pose identical.' },
  { id: 'hoodie', label: 'Street Hoodie', prompt: 'Dress the person(s) in a stylish oversized emerald green streetwear hoodie, preserving their exact faces, hair, and natural lighting.' },
  { id: 'leather', label: 'Leather Jacket', prompt: 'Change the person(s) clothing into a sleek black biker leather jacket over a white tee, keeping faces, pose, and identity identical.' },
  { id: 'beach', label: 'Beach Shirt', prompt: 'Dress the person(s) in a vibrant tropical printed resort button-up shirt suitable for vacation, preserving exact faces and pose.' },
  { id: 'kurta', label: 'Festive Kurta', prompt: 'Change the person(s) clothing into a rich teal cotton-silk festive kurta with subtle embroidery, keeping faces and pose completely identical.' },
  { id: 'varsity', label: 'Varsity Jacket', prompt: 'Dress the person(s) in a cool college varsity bomber jacket (forest green and cream), keeping exact faces, hair, and pose unchanged.' },
];

const AI_BACKGROUNDS = [
  { id: 'wayanad', label: 'Wayanad Hills', prompt: 'Replace the background with breathtaking misty emerald hills and tea plantations of Wayanad, Kerala at golden morning light. Keep the person(s) in the foreground exactly the same with realistic edge lighting.' },
  { id: 'munnar', label: 'Munnar Tea', prompt: 'Replace the background with lush rolling green tea gardens of Munnar, Kerala under soft clouds. Preserve the person(s) completely unchanged.' },
  { id: 'houseboat', label: 'Houseboat', prompt: 'Replace the background with serene Kerala backwaters, palm trees, and a traditional wooden houseboat at sunset. Keep the person(s) exactly unchanged.' },
  { id: 'paris', label: 'Paris Eiffel', prompt: 'Replace the background with the Eiffel Tower in Paris at romantic twilight with warm glowing lights. Keep the person(s) completely unchanged.' },
  { id: 'dubai', label: 'Dubai Night', prompt: 'Replace the background with the glittering Dubai Marina skyline and Burj Khalifa at night. Keep the person(s) exactly unchanged with natural night lighting.' },
  { id: 'snow', label: 'Snow Peaks', prompt: 'Replace the background with majestic snow-capped Himalayan mountain peaks under a clear blue sky. Keep the person(s) exactly unchanged.' },
  { id: 'beach', label: 'Beach Sunset', prompt: 'Replace the background with a tropical golden-hour beach, turquoise waves, and palm silhouettes. Keep the person(s) completely unchanged.' },
  { id: 'tokyo', label: 'Tokyo Neon', prompt: 'Replace the background with a vibrant rain-glowing neon street in Tokyo at night with soft bokeh lights. Keep the person(s) unchanged.' },
  { id: 'palace', label: 'Royal Palace', prompt: 'Replace the background with a grand sandstone heritage royal palace courtyard with arches and warm lantern light. Keep the person(s) unchanged.' },
  { id: 'waterfall', label: 'Waterfall', prompt: 'Replace the background with a dramatic lush rainforest waterfall cascading down mossy cliffs. Keep the person(s) completely unchanged.' },
];

const AI_STYLES = [
  { id: 'cartoon', label: '3D Cartoon', prompt: 'Transform this photo into a charming, high-detail 3D animated movie portrait style while preserving the person(s) likeness, pose, and smile.' },
  { id: 'anime', label: 'Anime Art', prompt: 'Transform this photo into a crisp modern Japanese anime illustration with vibrant colors and expressive eyes, preserving likeness and pose.' },
  { id: 'cinema', label: 'Cinematic', prompt: 'Enhance this photo into a dramatic cinematic movie portrait with rich teal-and-orange color grading, shallow depth of field, and crisp studio lighting. Keep identity identical.' },
  { id: 'oil', label: 'Oil Painting', prompt: 'Transform this photo into a classic rich oil painting portrait with textured brush strokes while keeping the person(s) recognizable.' },
  { id: 'sketch', label: 'Pencil Sketch', prompt: 'Transform this photo into an artistic detailed graphite pencil sketch portrait on textured cream paper.' },
];

interface SnapCameraViewProps {
  isGuestMode?: boolean;
  onRequestLogin?: () => void;
  onOpenGallery?: () => void;
}

export function SnapCameraView({
  isGuestMode = false,
  onRequestLogin,
  onOpenGallery,
}: SnapCameraViewProps) {
  const { firebaseUser, profile, settings } = useAuth();
  const tourId = settings.activeTourId || DEFAULT_TOUR_ID;
  const guestView = isGuestMode || !firebaseUser;

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mirrorFront, setMirrorFront] = useState(true);
  const [flashEnabled, setFlashEnabled] = useState(false);
  const [flashScreen, setFlashScreen] = useState(false);
  const [timerSec, setTimerSec] = useState<0 | 3 | 5>(0);
  const [countdownVal, setCountdownVal] = useState<number | null>(null);
  const [showGrid, setShowGrid] = useState(false);

  const [toolTab, setToolTab] = useState<CameraToolTab>('filters');
  const [filterId, setFilterId] = useState<string>('normal');
  const [brightness, setBrightness] = useState(100);
  const [frameStyle, setFrameStyle] = useState<FrameStyle>('none');
  const [placedProps, setPlacedProps] = useState<PlacedProp[]>([]);
  const [draggingPropId, setDraggingPropId] = useState<string | null>(null);
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);

  // Captured / AI editing state
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [originalCapturedUrl, setOriginalCapturedUrl] = useState<string | null>(null);
  const [showingOriginal, setShowingOriginal] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiLabel, setAiLabel] = useState<string>('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState('');

  // Save state
  const [caption, setCaption] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [autoSaveDevice, setAutoSaveDevice] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const activeFilter = FILTER_PRESETS.find((f) => f.id === filterId) || FILTER_PRESETS[0];
  const combinedCssFilter = `${activeFilter.css === 'none' ? '' : activeFilter.css} brightness(${brightness}%)`.trim() || 'none';

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamActive(false);
  }, []);

  const startCamera = useCallback(async (mode: 'user' | 'environment') => {
    stopCamera();
    setCamError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCamError('Camera not available in this browser. Tap Upload to pick a photo.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1080 },
          height: { ideal: 1440 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCamActive(true);
    } catch {
      setCamError('Allow camera permission or tap Upload Photo to edit any picture.');
    }
  }, [stopCamera]);

  useEffect(() => {
    if (!capturedUrl) {
      startCamera(facingMode);
    }
    return () => {
      stopCamera();
    };
  }, [facingMode, capturedUrl, startCamera, stopCamera]);

  const drawFrameOverlay = (ctx: CanvasRenderingContext2D, w: number, h: number, frame: FrameStyle) => {
    if (frame === 'none') return;
    if (frame === 'afnan') {
      const grad = ctx.createLinearGradient(0, h - h * 0.16, 0, h);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(6, 78, 59, 0.88)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, h - h * 0.16, w, h * 0.16);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.85)';
      ctx.lineWidth = Math.max(4, w * 0.012);
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(w * 0.055)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('Afnan Friends', w / 2, h - h * 0.068);
      ctx.fillStyle = '#a7f3d0';
      ctx.font = `600 ${Math.round(w * 0.028)}px system-ui, sans-serif`;
      ctx.fillText('Wayanad, Kerala · 2026', w / 2, h - h * 0.032);
    } else if (frame === 'gold') {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(8, w * 0.022);
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = Math.max(2, w * 0.005);
      const inset = w * 0.035;
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
      ctx.fillStyle = '#fef3c7';
      ctx.font = `bold ${Math.round(w * 0.034)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.fillText('Kerala Memories', w / 2, h - h * 0.045);
    } else if (frame === 'polaroid') {
      const border = Math.round(w * 0.045);
      const bottom = Math.round(h * 0.12);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, border);
      ctx.fillRect(0, 0, border, h);
      ctx.fillRect(w - border, 0, border, h);
      ctx.fillRect(0, h - bottom, w, bottom);
      ctx.fillStyle = '#0f172a';
      ctx.font = `italic bold ${Math.round(w * 0.044)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.fillText('Afnan Friends ♥', w / 2, h - bottom * 0.4);
    } else if (frame === 'timestamp') {
      const nowStr = new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      const pad = w * 0.035;
      ctx.font = `600 ${Math.round(w * 0.034)}px monospace`;
      const tw = ctx.measureText(nowStr).width;
      ctx.fillRect(w - tw - pad * 2, h - h * 0.085, tw + pad * 1.3, h * 0.055);
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'right';
      ctx.fillText(nowStr, w - pad * 1.35, h - h * 0.048);
    }
  };

  const renderCompositeDataUrl = useCallback(async (sourceDataUrl?: string): Promise<string> => {
    const canvas = document.createElement('canvas');
    if (sourceDataUrl) {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = sourceDataUrl;
      });
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.filter = combinedCssFilter;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      ctx.filter = 'none';
      // Draw props
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const p of placedProps) {
        const px = p.x * canvas.width;
        const py = p.y * canvas.height;
        const fontSize = Math.round(canvas.width * 0.14 * p.scale);
        ctx.font = `${fontSize}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        ctx.fillText(p.emoji, px, py);
      }
      drawFrameOverlay(ctx, canvas.width, canvas.height, frameStyle);
      return canvas.toDataURL('image/jpeg', 0.92);
    }

    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) throw new Error('Camera not ready.');
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.filter = combinedCssFilter;
    if (facingMode === 'user' && mirrorFront) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'none';
    return canvas.toDataURL('image/jpeg', 0.92);
  }, [combinedCssFilter, facingMode, mirrorFront, placedProps, frameStyle]);

  const doCapture = useCallback(async () => {
    try {
      if (flashEnabled) {
        setFlashScreen(true);
        await new Promise((r) => setTimeout(r, 140));
      }
      // Capture raw frame cleanly so filter/props remain live-editable on review screen
      const v = videoRef.current;
      if (!v || !v.videoWidth || !v.videoHeight) return;
      const canvas = document.createElement('canvas');
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      const ctx = canvas.getContext('2d')!;
      if (facingMode === 'user' && mirrorFront) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const rawUrl = canvas.toDataURL('image/jpeg', 0.9);
      setFlashScreen(false);
      stopCamera();
      setCapturedUrl(rawUrl);
      setOriginalCapturedUrl(rawUrl);
      setShowingOriginal(false);
      setAiError(null);
    } catch {
      setFlashScreen(false);
      showToast('Could not capture photo.');
    }
  }, [flashEnabled, facingMode, mirrorFront, stopCamera, showToast]);

  const handleShutter = () => {
    if (!camActive) {
      fileInputRef.current?.click();
      return;
    }
    if (timerSec === 0) {
      doCapture();
      return;
    }
    setCountdownVal(timerSec);
    let left = timerSec;
    const id = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        window.clearInterval(id);
        setCountdownVal(null);
        doCapture();
      } else {
        setCountdownVal(left);
      }
    }, 1000);
  };

  const handlePickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (dataUrl) {
        stopCamera();
        setCapturedUrl(dataUrl);
        setOriginalCapturedUrl(dataUrl);
        setShowingOriginal(false);
        setAiError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAddProp = (p: (typeof AR_PROPS)[number]) => {
    const id = `${p.label}-${Date.now()}`;
    setPlacedProps((prev) => [
      ...prev.slice(-7),
      { id, emoji: p.emoji, label: p.label, x: 0.5, y: p.defaultY, scale: p.defaultScale },
    ]);
    setSelectedPropId(id);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingPropId || !previewContainerRef.current) return;
    const rect = previewContainerRef.current.getBoundingClientRect();
    const x = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / rect.height));
    setPlacedProps((prev) => prev.map((p) => (p.id === draggingPropId ? { ...p, x, y } : p)));
  };

  const triggerDeviceDownload = (dataUrl: string, fileName: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const dataUrlToFile = async (dataUrl: string, fileName: string): Promise<File> => {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], fileName, { type: 'image/jpeg' });
  };

  const handleAiTransform = async (mode: 'outfit' | 'background' | 'style' | 'custom', label: string, prompt: string) => {
    if (guestView) {
      onRequestLogin?.();
      return;
    }
    const baseImg = originalCapturedUrl || capturedUrl;
    if (!baseImg) {
      showToast('Take or upload a photo first!');
      return;
    }
    if (!prompt.trim()) return;
    setAiBusy(true);
    setAiLabel(label);
    setAiError(null);
    try {
      const headers = await getAuthBearerHeaders();
      const res = await fetch('/api/ai/camera-transform', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          base64Data: baseImg,
          mimeType: 'image/jpeg',
          mode,
          prompt: prompt.trim(),
        }),
      });
      const data = (await res.json()) as { imageDataUrl?: string; error?: string };
      if (!res.ok || !data.imageDataUrl) {
        setAiError(data.error || 'AI transform could not complete.');
        return;
      }
      setCapturedUrl(data.imageDataUrl);
      setShowingOriginal(false);
      showToast(`${label} applied!`);
    } catch {
      setAiError('Network error during AI transform.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleDownloadOnly = async () => {
    if (!capturedUrl) return;
    try {
      const finalUrl = await renderCompositeDataUrl(showingOriginal && originalCapturedUrl ? originalCapturedUrl : capturedUrl);
      const name = `Afnan_Friends_${Date.now()}.jpg`;
      triggerDeviceDownload(finalUrl, name);
      showToast('Saved to your device!');
    } catch {
      showToast('Could not export photo.');
    }
  };

  const handleSaveBoth = async () => {
    if (!capturedUrl) return;
    if (guestView || !firebaseUser || !profile) {
      await handleDownloadOnly();
      return;
    }
    setSaving(true);
    try {
      const activeSrc = showingOriginal && originalCapturedUrl ? originalCapturedUrl : capturedUrl;
      const finalUrl = await renderCompositeDataUrl(activeSrc);
      const fileName = `Afnan_Friends_${Date.now()}.jpg`;
      if (autoSaveDevice) {
        triggerDeviceDownload(finalUrl, fileName);
      }
      const file = await dataUrlToFile(finalUrl, fileName);
      const uploaded = await uploadFileWithProgress(file, {
        isPublic,
        maxSizeMb: settings.maxUploadSizeMb || 25,
      }).promise;
      const now = new Date().toISOString();
      await addDoc(collection(db, 'media'), {
        tourId,
        title: caption.trim() || `Snap by ${profile.displayName}`,
        url: uploaded.url,
        hdUrl: uploaded.hdUrl || uploaded.url,
        fileId: uploaded.fileId,
        mediaType: 'photo',
        mimeType: 'image/jpeg',
        originalName: fileName,
        uploaderId: firebaseUser.uid,
        uploaderName: profile.displayName,
        uploaderPhoto: profile.photoURL || '',
        sizeBytes: uploaded.sizeBytes,
        caption: caption.trim() || 'Captured with Afnan Friends Camera',
        locationName: 'Wayanad, Kerala',
        tags: ['camera', 'snap', ...(aiLabel ? ['ai-studio'] : [])],
        faceLabels: [],
        detectedFacesCount: 0,
        favoriteBy: [],
        likesCount: 0,
        commentsCount: 0,
        isContestEntry: false,
        contestVotes: 0,
        isPublic,
        isDeleted: false,
        uploadedAt: now,
      });
      await logActivity(firebaseUser.uid, profile.displayName, 'captured & saved a camera photo to Gallery', 'photo', profile.photoURL);
      showToast(autoSaveDevice ? 'Saved to App Gallery & Device!' : 'Saved to App Gallery!');
      setCaption('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleRetake = () => {
    setCapturedUrl(null);
    setOriginalCapturedUrl(null);
    setShowingOriginal(false);
    setAiError(null);
    setAiLabel('');
  };

  const selectedProp = placedProps.find((p) => p.id === selectedPropId) || null;
  const activePreviewSrc = showingOriginal && originalCapturedUrl ? originalCapturedUrl : capturedUrl;

  return (
    <div className="space-y-2 pb-4">
      {toast && (
        <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-semibold shadow-lg flex items-center gap-1.5 whitespace-nowrap">
          <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-white" />
          {toast}
        </div>
      )}

      {/* Camera Header Bar */}
      <div className="flex items-center justify-between px-1">
        <div>
          <h1 className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
            <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Snap Studio
          </h1>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Filters · AR Props · AI Outfit &amp; BG</p>
        </div>
        <div className="flex items-center gap-1">
          {onOpenGallery && (
            <button
              type="button"
              onClick={onOpenGallery}
              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
            >
              <FolderOpen className="w-3 h-3" />
              Gallery
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold inline-flex items-center gap-1"
          >
            <Upload className="w-3 h-3" />
            Upload
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handlePickFile}
            className="hidden"
          />
        </div>
      </div>

      {/* Main Camera / Review Viewport */}
      <div
        ref={previewContainerRef}
        onPointerMove={handlePointerMove}
        onPointerUp={() => setDraggingPropId(null)}
        onPointerLeave={() => setDraggingPropId(null)}
        className="relative w-full aspect-[3/4] max-h-[430px] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200/30 dark:border-slate-800 shadow-lg select-none touch-none"
      >
        {/* Live video or captured image */}
        {!capturedUrl ? (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover transition-all"
              style={{
                filter: combinedCssFilter,
                transform: facingMode === 'user' && mirrorFront ? 'scaleX(-1)' : 'none',
              }}
            />
            {!camActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-white/80 bg-slate-900/90 gap-2.5">
                <Camera className="w-10 h-10 text-emerald-400" />
                <p className="text-xs font-medium max-w-[230px]">{camError || 'Starting camera...'}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => startCamera(facingMode)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-semibold"
                  >
                    Retry Cam
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold"
                  >
                    Upload Photo
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <img
            src={activePreviewSrc || ''}
            alt="Captured preview"
            className="w-full h-full object-cover transition-all"
            style={{ filter: combinedCssFilter }}
            draggable={false}
          />
        )}

        {/* Rule of thirds grid */}
        {showGrid && !capturedUrl && (
          <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
            {Array.from({ length: 9 }).map((_, i) => (
              <div key={i} className="border border-white/20" />
            ))}
          </div>
        )}

        {/* Screen Flash overlay */}
        {flashScreen && <div className="absolute inset-0 bg-white z-40" />}

        {/* Timer Countdown */}
        {countdownVal !== null && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/30">
            <span className="text-7xl font-black text-white drop-shadow-lg animate-pulse">{countdownVal}</span>
          </div>
        )}

        {/* AI Processing Overlay */}
        {aiBusy && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-slate-950/75 backdrop-blur-xs text-white gap-2 p-4 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
            <p className="text-xs font-bold">Applying AI {aiLabel}...</p>
            <p className="text-[10px] text-slate-300">Keeping your face intact while transforming the scene</p>
          </div>
        )}

        {/* Draggable AR Props Overlay */}
        {placedProps.map((p) => (
          <button
            key={p.id}
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              setSelectedPropId(p.id);
              setDraggingPropId(p.id);
            }}
            style={{
              left: `${p.x * 100}%`,
              top: `${p.y * 100}%`,
              transform: `translate(-50%, -50%) scale(${p.scale})`,
            }}
            className={`absolute z-20 text-5xl leading-none cursor-grab active:cursor-grabbing ${
              selectedPropId === p.id ? 'drop-shadow-[0_0_8px_rgba(16,185,129,0.9)]' : ''
            }`}
          >
            {p.emoji}
          </button>
        ))}

        {/* Live Frame Preview */}
        {frameStyle === 'afnan' && (
          <div className="absolute inset-0 pointer-events-none z-10 border-[5px] border-emerald-500/85 rounded-2xl flex flex-col justify-end">
            <div className="bg-gradient-to-t from-emerald-950/90 to-transparent pt-8 pb-2.5 text-center">
              <p className="text-white font-display font-extrabold text-base leading-tight">Afnan Friends</p>
              <p className="text-emerald-200 text-[10px] font-semibold">Wayanad, Kerala · 2026</p>
            </div>
          </div>
        )}
        {frameStyle === 'gold' && (
          <div className="absolute inset-0 pointer-events-none z-10 border-[6px] border-amber-400 rounded-2xl flex flex-col justify-end p-2">
            <p className="text-center text-amber-100 font-serif font-bold text-xs drop-shadow">Kerala Memories</p>
          </div>
        )}
        {frameStyle === 'polaroid' && (
          <div className="absolute inset-0 pointer-events-none z-10 border-x-[12px] border-t-[12px] border-b-[40px] border-white rounded-2xl flex items-end justify-center">
            <p className="text-slate-900 font-serif italic font-bold text-xs -mb-7">Afnan Friends ♥</p>
          </div>
        )}
        {frameStyle === 'timestamp' && (
          <div className="absolute bottom-3 right-3 pointer-events-none z-10 px-2 py-0.5 rounded bg-black/55 text-amber-200 font-mono text-[10px]">
            {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
          </div>
        )}

        {/* Top-Right Camera Control Rail */}
        {!capturedUrl && (
          <div className="absolute top-2.5 right-2.5 z-20 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
              className="w-8 h-8 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center"
              title="Flip Camera"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFlashEnabled((f) => !f)}
              className={`w-8 h-8 rounded-full backdrop-blur-md flex items-center justify-center ${flashEnabled ? 'bg-amber-400 text-slate-950' : 'bg-black/45 text-white'}`}
              title="Flash"
            >
              {flashEnabled ? <Zap className="w-3.5 h-3.5" /> : <ZapOff className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setTimerSec((t) => (t === 0 ? 3 : t === 3 ? 5 : 0))}
              className={`w-8 h-8 rounded-full backdrop-blur-md flex items-center justify-center text-[10px] font-bold ${timerSec > 0 ? 'bg-emerald-500 text-white' : 'bg-black/45 text-white'}`}
              title="Timer"
            >
              {timerSec > 0 ? `${timerSec}s` : <Timer className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setShowGrid((g) => !g)}
              className={`w-8 h-8 rounded-full backdrop-blur-md flex items-center justify-center ${showGrid ? 'bg-emerald-500 text-white' : 'bg-black/45 text-white'}`}
              title="Grid"
            >
              <Grid3X3 className="w-3.5 h-3.5" />
            </button>
            {facingMode === 'user' && (
              <button
                type="button"
                onClick={() => setMirrorFront((m) => !m)}
                className={`w-8 h-8 rounded-full backdrop-blur-md flex items-center justify-center ${mirrorFront ? 'bg-white/25 text-white' : 'bg-black/45 text-white/70'}`}
                title="Mirror Selfie"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Captured Top Controls */}
        {capturedUrl && (
          <div className="absolute top-2.5 left-2.5 right-2.5 z-20 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleRetake}
              className="px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md text-white text-[10px] font-semibold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              Retake
            </button>
            {originalCapturedUrl && originalCapturedUrl !== capturedUrl && (
              <button
                type="button"
                onClick={() => setShowingOriginal((v) => !v)}
                className="px-2.5 py-1 rounded-full bg-emerald-600/90 text-white text-[10px] font-semibold"
              >
                {showingOriginal ? 'Show AI' : 'Original'}
              </button>
            )}
          </div>
        )}

        {/* Active Shutter Button when Live */}
        {!capturedUrl && (
          <div className="absolute bottom-3 left-0 right-0 z-20 flex items-center justify-center gap-5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-md text-white flex items-center justify-center"
              title="Upload photo"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleShutter}
              aria-label="Take photo"
              className="w-16 h-16 rounded-full border-4 border-white bg-white/25 hover:bg-white/40 active:scale-95 transition-all flex items-center justify-center shadow-lg"
            >
              <span className="w-12 h-12 rounded-full bg-white" />
            </button>
            <button
              type="button"
              onClick={() => setToolTab('outfit')}
              className="w-10 h-10 rounded-full bg-emerald-600/85 backdrop-blur-md text-white flex items-center justify-center"
              title="AI Outfits"
            >
              <Sparkles className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Selected AR Prop size control */}
      {selectedProp && (
        <div className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[10px]">
          <span className="font-semibold text-slate-700 dark:text-slate-200">{selectedProp.emoji} Size</span>
          <input
            type="range"
            min={0.5}
            max={2.4}
            step={0.1}
            value={selectedProp.scale}
            onChange={(e) =>
              setPlacedProps((prev) =>
                prev.map((p) => (p.id === selectedProp.id ? { ...p, scale: Number(e.target.value) } : p)),
              )
            }
            className="flex-1 accent-emerald-600"
          />
          <button
            type="button"
            onClick={() => {
              setPlacedProps((prev) => prev.filter((p) => p.id !== selectedProp.id));
              setSelectedPropId(null);
            }}
            className="p-1 text-red-500"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* AI Error Banner */}
      {aiError && (
        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10px] text-amber-800 dark:text-amber-300 flex items-start justify-between gap-2">
          <span className="leading-snug">{aiError}</span>
          <button type="button" onClick={() => setAiError(null)} className="shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Snapchat Tool Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2 space-y-2 shadow-xs">
        <div className="grid grid-cols-5 gap-1">
          {(
            [
              { id: 'filters', label: 'Filters', icon: SlidersHorizontal },
              { id: 'props', label: 'AR Props', icon: Smile },
              { id: 'outfit', label: 'Outfit', icon: Shirt },
              { id: 'bg', label: 'AI BG', icon: ImageIcon },
              { id: 'style', label: 'Style', icon: Wand2 },
            ] as { id: CameraToolTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setToolTab(t.id)}
              className={`py-1.5 px-1 rounded-xl flex flex-col items-center gap-0.5 text-[9px] font-semibold transition-colors ${
                toolTab === t.id
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <t.icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          ))}
        </div>

        {/* FILTERS */}
        {toolTab === 'filters' && (
          <div className="space-y-2">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {FILTER_PRESETS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterId(f.id)}
                  className="flex flex-col items-center gap-1 shrink-0"
                >
                  <div
                    className={`w-10 h-10 rounded-full bg-gradient-to-br ${f.swatch} border-2 transition-all ${
                      filterId === f.id ? 'border-emerald-500 scale-105 shadow' : 'border-transparent'
                    }`}
                  />
                  <span className={`text-[9px] font-semibold ${filterId === f.id ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                    {f.label}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 px-1 text-[10px] text-slate-500">
              <span>Light</span>
              <input
                type="range"
                min={70}
                max={135}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="flex-1 accent-emerald-600"
              />
              <span className="font-mono w-8 text-right">{brightness}%</span>
            </div>
          </div>
        )}

        {/* AR PROPS & FRAMES */}
        {toolTab === 'props' && (
          <div className="space-y-2">
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {FRAME_STYLES.map((fr) => (
                <button
                  key={fr.id}
                  type="button"
                  onClick={() => setFrameStyle(fr.id)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold whitespace-nowrap shrink-0 border ${
                    frameStyle === fr.id
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {fr.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-8 gap-1">
              {AR_PROPS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => handleAddProp(p)}
                  title={p.label}
                  className="aspect-square rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-xl flex items-center justify-center transition-colors"
                >
                  {p.emoji}
                </button>
              ))}
            </div>
            {placedProps.length > 0 && (
              <div className="flex justify-between items-center px-1 text-[10px] text-slate-500">
                <span>Drag emojis on photo to position</span>
                <button
                  type="button"
                  onClick={() => {
                    setPlacedProps([]);
                    setSelectedPropId(null);
                  }}
                  className="text-red-500 font-semibold"
                >
                  Clear All
                </button>
              </div>
            )}
          </div>
        )}

        {/* AI OUTFITS / BACKGROUNDS / STYLES */}
        {(toolTab === 'outfit' || toolTab === 'bg' || toolTab === 'style') && (
          <div className="space-y-2">
            {!capturedUrl && (
              <p className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-2 py-1">
                First take or upload a photo, then tap any preset to transform!
              </p>
            )}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(toolTab === 'outfit' ? AI_OUTFITS : toolTab === 'bg' ? AI_BACKGROUNDS : AI_STYLES).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={aiBusy || !capturedUrl}
                  onClick={() =>
                    handleAiTransform(
                      toolTab === 'outfit' ? 'outfit' : toolTab === 'bg' ? 'background' : 'style',
                      preset.label,
                      preset.prompt,
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white disabled:opacity-45 text-[10px] font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                >
                  ✨ {preset.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAiTransform('custom', 'Custom AI', customPrompt);
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                placeholder="Custom: red jacket on snowy mountain..."
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={aiBusy || !capturedUrl || !customPrompt.trim()}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-[10px] font-semibold shrink-0"
              >
                Apply
              </button>
            </form>
            {guestView && (
              <p className="text-[10px] text-slate-500 text-center">
                Login required for AI Magic &amp; App Gallery save.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Save Panel (After Capture / Upload) */}
      {capturedUrl && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-2.5 shadow-xs">
          {!guestView && (
            <>
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add caption for Gallery..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
                  <input
                    type="checkbox"
                    checked={autoSaveDevice}
                    onChange={(e) => setAutoSaveDevice(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  Also save to Phone / PC
                </label>
                <button
                  type="button"
                  onClick={() => setIsPublic((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${
                    isPublic
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isPublic ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                  {isPublic ? 'Public' : 'Private'}
                </button>
              </div>
            </>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadOnly}
              disabled={saving}
              className="py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Save to Device
            </button>
            <button
              type="button"
              onClick={guestView ? () => onRequestLogin?.() : handleSaveBoth}
              disabled={saving}
              className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {guestView ? 'Login to Save' : autoSaveDevice ? 'Save Both' : 'Save to Gallery'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
