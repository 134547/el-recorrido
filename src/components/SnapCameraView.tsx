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
  Video,
  Square,
  PenLine,
  Type,
  Send,
  Undo2,
  Wand2,
} from 'lucide-react';
import { addDoc, collection, doc, updateDoc } from '../lib/firestoreBridge.ts';
import { db, getAuthBearerHeaders } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { DEFAULT_TOUR_ID, MAIN_GROUP_ID, logActivity } from '../lib/tourService.ts';
import { uploadFileWithProgress } from '../lib/uploadClient.ts';
import {
  AR_LENSES,
  VIRTUAL_OUTFITS,
  LIVE_BACKGROUNDS,
  loadFaceLandmarker,
  loadImageSegmenter,
  drawProceduralOrImageBg,
  drawVirtualOutfitOnFace,
  drawARLensOnFace,
  drawFrameOnCanvas,
  type ARLensId,
  type VirtualOutfitId,
  type LiveBgId,
} from '../lib/snapAREngine.ts';
import type { FaceLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';

type CameraToolTab = 'lens' | 'bg' | 'outfit' | 'filters' | 'sticker';
type CaptureMode = 'photo' | 'video';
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
  x: number;
  y: number;
  scale: number;
}

interface DoodleStroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

const FILTER_PRESETS: FilterPreset[] = [
  { id: 'normal', label: 'Normal', css: 'none', swatch: 'from-slate-200 to-slate-400' },
  { id: 'beauty', label: 'Beauty', css: 'brightness(1.08) contrast(0.96) saturate(1.1)', swatch: 'from-pink-200 to-amber-100' },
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

const DOODLE_COLORS = ['#10b981', '#ffffff', '#ef4444', '#facc15', '#3b82f6', '#09090b'];

const AI_OUTFITS = [
  { id: 'kasavu', label: 'Kerala Mundu', prompt: 'Dress the person(s) naturally in an authentic Kerala traditional white and gold kasavu shirt and mundu outfit while keeping their exact faces, identities, hair, and pose unchanged.' },
  { id: 'sherwani', label: 'Royal Sherwani', prompt: 'Change the person(s) clothing into an elegant royal embroidered cream-and-gold Indian sherwani outfit, keeping their exact faces, identities, hair, and expression completely unchanged.' },
  { id: 'blazer', label: 'Smart Suit', prompt: 'Change the person(s) outfit into a sharp tailored dark navy designer blazer suit with crisp white shirt, keeping faces, identities, hair, and pose identical.' },
  { id: 'hoodie', label: 'Street Hoodie', prompt: 'Dress the person(s) in a stylish oversized emerald green streetwear hoodie, preserving their exact faces, hair, and natural lighting.' },
  { id: 'leather', label: 'Leather Jacket', prompt: 'Change the person(s) clothing into a sleek black biker leather jacket over a white tee, keeping faces, pose, and identity identical.' },
  { id: 'kurta', label: 'Festive Kurta', prompt: 'Change the person(s) clothing into a rich teal cotton-silk festive kurta with subtle embroidery, keeping faces and pose completely identical.' },
];

const AI_BACKGROUNDS = [
  { id: 'wayanad', label: 'Wayanad Hills', prompt: 'Replace the background with breathtaking misty emerald hills and tea plantations of Wayanad, Kerala at golden morning light. Keep the person(s) in the foreground exactly the same with realistic edge lighting.' },
  { id: 'houseboat', label: 'Houseboat', prompt: 'Replace the background with serene Kerala backwaters, palm trees, and a traditional wooden houseboat at sunset. Keep the person(s) exactly unchanged.' },
  { id: 'dubai', label: 'Dubai Night', prompt: 'Replace the background with the glittering Dubai Marina skyline and Burj Khalifa at night. Keep the person(s) exactly unchanged with natural night lighting.' },
  { id: 'paris', label: 'Paris Eiffel', prompt: 'Replace the background with the Eiffel Tower in Paris at romantic twilight with warm glowing lights. Keep the person(s) completely unchanged.' },
  { id: 'snow', label: 'Snow Peaks', prompt: 'Replace the background with majestic snow-capped Himalayan mountain peaks under a clear blue sky. Keep the person(s) exactly unchanged.' },
];

const AI_STYLES = [
  { id: 'cartoon', label: '3D Cartoon', prompt: 'Transform this photo into a charming, high-detail 3D animated movie portrait style while preserving the person(s) likeness, pose, and smile.' },
  { id: 'anime', label: 'Anime Art', prompt: 'Transform this photo into a crisp modern Japanese anime illustration with vibrant colors and expressive eyes, preserving likeness and pose.' },
  { id: 'cinema', label: 'Cinematic', prompt: 'Enhance this photo into a dramatic cinematic movie portrait with rich teal-and-orange color grading, shallow depth of field, and crisp studio lighting. Keep identity identical.' },
];

const MAX_RECORD_SECONDS = 30;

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
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const personCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskImageDataRef = useRef<ImageData | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);
  const lastFaceCountRef = useRef<number>(0);

  const faceLandmarkerRef = useRef<FaceLandmarker | null>(null);
  const segmenterRef = useRef<ImageSegmenter | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordMimeRef = useRef<string>('video/webm');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const customBgInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  // Camera state
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mirrorFront, setMirrorFront] = useState(true);
  const [flashEnabled, setFlashEnabled] = useState(false);
  const [flashScreen, setFlashScreen] = useState(false);
  const [timerSec, setTimerSec] = useState<0 | 3 | 5>(0);
  const [countdownVal, setCountdownVal] = useState<number | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode>('photo');

  // AR Engine status
  const [arStatus, setArStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [facesDetected, setFacesDetected] = useState(0);

  // Active live effects
  const [toolTab, setToolTab] = useState<CameraToolTab>('lens');
  const [arLens, setArLens] = useState<ARLensId>('dog');
  const [virtualOutfit, setVirtualOutfit] = useState<VirtualOutfitId>('none');
  const [liveBg, setLiveBg] = useState<LiveBgId>('none');
  const [customBgSrc, setCustomBgSrc] = useState<string | null>(null);
  const [filterId, setFilterId] = useState<string>('normal');
  const [brightness, setBrightness] = useState(100);
  const [beautyBlur, setBeautyBlur] = useState(0);
  const [frameStyle, setFrameStyle] = useState<FrameStyle>('none');

  // Manual draggable stickers
  const [placedProps, setPlacedProps] = useState<PlacedProp[]>([]);
  const [draggingPropId, setDraggingPropId] = useState<string | null>(null);
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);

  // Video recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  // Photo review / editor state
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [originalCapturedUrl, setOriginalCapturedUrl] = useState<string | null>(null);
  const [showingOriginal, setShowingOriginal] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [doodleColor, setDoodleColor] = useState<string>(DOODLE_COLORS[0]);
  const [strokes, setStrokes] = useState<DoodleStroke[]>([]);
  const activeStrokeRef = useRef<DoodleStroke | null>(null);
  const [doodleTick, setDoodleTick] = useState(0);

  const [textBarOpen, setTextBarOpen] = useState(false);
  const [snapText, setSnapText] = useState('');
  const [snapTextY, setSnapTextY] = useState(0.55);

  // Optional AI Magic state
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiTab, setAiTab] = useState<'outfit' | 'bg' | 'style'>('outfit');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiLabel, setAiLabel] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState('');

  // Save & Share state
  const [caption, setCaption] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [autoSaveDevice, setAutoSaveDevice] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingGroup, setSendingGroup] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Keep live settings inside refs so the 60fps rAF loop never restarts
  const liveRef = useRef({
    arLens,
    virtualOutfit,
    liveBg,
    customBgSrc,
    filterCss: 'none',
    facingMode,
    mirrorFront,
    frameStyle,
    placedProps,
  });

  const activeFilter = FILTER_PRESETS.find((f) => f.id === filterId) || FILTER_PRESETS[0];
  const combinedCssFilter =
    `${activeFilter.css === 'none' ? '' : activeFilter.css} brightness(${brightness}%)${beautyBlur > 0 ? ` blur(${beautyBlur}px)` : ''}`.trim() ||
    'none';

  useEffect(() => {
    liveRef.current = {
      arLens,
      virtualOutfit,
      liveBg,
      customBgSrc,
      filterCss: combinedCssFilter,
      facingMode,
      mirrorFront,
      frameStyle,
      placedProps,
    };
  }, [arLens, virtualOutfit, liveBg, customBgSrc, combinedCssFilter, facingMode, mirrorFront, frameStyle, placedProps]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  // Load FaceLandmarker lazily whenever a lens or virtual outfit is active
  useEffect(() => {
    if (arLens === 'none' && virtualOutfit === 'none') return;
    if (faceLandmarkerRef.current) return;
    let cancelled = false;
    setArStatus('loading');
    loadFaceLandmarker()
      .then((lm) => {
        if (cancelled) return;
        if (lm) {
          faceLandmarkerRef.current = lm;
          setArStatus('ready');
        } else {
          setArStatus('error');
        }
      })
      .catch(() => {
        if (!cancelled) setArStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [arLens, virtualOutfit]);

  // Load ImageSegmenter lazily whenever a live background is active
  useEffect(() => {
    if (liveBg === 'none') return;
    if (segmenterRef.current) return;
    let cancelled = false;
    setArStatus('loading');
    loadImageSegmenter()
      .then((seg) => {
        if (cancelled) return;
        if (seg) {
          segmenterRef.current = seg;
          setArStatus('ready');
        } else {
          setArStatus('error');
        }
      })
      .catch(() => {
        if (!cancelled) setArStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [liveBg]);

  const stopRecordingInternal = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // already stopped
      }
    }
    setIsRecording(false);
  }, []);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    stopRecordingInternal();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamActive(false);
  }, [stopRecordingInternal]);

  const startCamera = useCallback(
    async (mode: 'user' | 'environment') => {
      stopCamera();
      setCamError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCamError('Camera not available here. Tap Upload to pick a photo.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 720 },
            height: { ideal: 960 },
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
    },
    [stopCamera],
  );

  // Start / stop camera when entering/leaving review mode
  const inReview = Boolean(capturedUrl || recordedUrl);
  useEffect(() => {
    if (!inReview) {
      startCamera(facingMode);
    }
    return () => {
      stopCamera();
    };
  }, [facingMode, inReview, startCamera, stopCamera]);

  // Revoke recorded object URL on change/unmount
  useEffect(() => {
    return () => {
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }
    };
  }, [recordedUrl]);

  // Real-time 30–60 FPS AR Rendering Loop
  useEffect(() => {
    if (!camActive || inReview) return;

    const renderFrame = () => {
      const video = videoRef.current;
      const canvas = displayCanvasRef.current;
      if (video && canvas && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        const cfg = liveRef.current;
        const maxDim = 720;
        const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
        const w = Math.round(video.videoWidth * scale);
        const h = Math.round(video.videoHeight * scale);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }

        // Prepare mirrored offscreen workCanvas so video, segmentation mask & face landmarks align 100%
        if (!workCanvasRef.current) workCanvasRef.current = document.createElement('canvas');
        const work = workCanvasRef.current;
        if (work.width !== w || work.height !== h) {
          work.width = w;
          work.height = h;
        }
        const wCtx = work.getContext('2d')!;
        wCtx.save();
        wCtx.clearRect(0, 0, w, h);
        if (cfg.facingMode === 'user' && cfg.mirrorFront) {
          wCtx.translate(w, 0);
          wCtx.scale(-1, 1);
        }
        wCtx.drawImage(video, 0, 0, w, h);
        wCtx.restore();

        const ctx = canvas.getContext('2d')!;
        const nowMs = Math.round(performance.now());
        const tsMs = Math.max(lastTsRef.current + 1, nowMs);
        lastTsRef.current = tsMs;
        const timeSec = tsMs / 1000;

        // 1. Background Replacement / DSLR Blur via ImageSegmenter soft confidence mask
        let drewWithBg = false;
        const seg = segmenterRef.current;
        if (cfg.liveBg !== 'none' && seg) {
          try {
            seg.segmentForVideo(work, tsMs, (result) => {
              const masks = result.confidenceMasks;
              if (!masks || masks.length === 0) return;
              // Use index 1 when model outputs [bg, person], else index 0 (single-channel foreground)
              const personMask = masks.length > 1 ? masks[1] : masks[0];
              const mw = personMask.width;
              const mh = personMask.height;
              const probs = personMask.getAsFloat32Array();

              if (!maskCanvasRef.current) maskCanvasRef.current = document.createElement('canvas');
              const mc = maskCanvasRef.current;
              if (mc.width !== mw || mc.height !== mh || !maskImageDataRef.current) {
                mc.width = mw;
                mc.height = mh;
                maskImageDataRef.current = mc.getContext('2d')!.createImageData(mw, mh);
              }
              const mCtx = mc.getContext('2d')!;
              const imgData = maskImageDataRef.current!;
              const d = imgData.data;

              // Check mask polarity from corners vs center if single-channel
              let invert = false;
              if (masks.length === 1) {
                const cTop = (probs[2] + probs[mw - 3]) * 0.5;
                const cMid = probs[Math.floor(mh / 2) * mw + Math.floor(mw / 2)];
                if (cTop > 0.7 && cMid < 0.3) invert = true;
              }

              for (let i = 0; i < probs.length; i++) {
                const raw = invert ? 1 - probs[i] : probs[i];
                // Smooth feathered matte around hair & shoulders
                const alpha = Math.max(0, Math.min(1, (raw - 0.32) / 0.36));
                const idx = i * 4;
                d[idx] = 255;
                d[idx + 1] = 255;
                d[idx + 2] = 255;
                d[idx + 3] = Math.round(alpha * 255);
              }
              mCtx.putImageData(imgData, 0, 0);

              if (!personCanvasRef.current) personCanvasRef.current = document.createElement('canvas');
              const pc = personCanvasRef.current;
              if (pc.width !== w || pc.height !== h) {
                pc.width = w;
                pc.height = h;
              }
              const pCtx = pc.getContext('2d')!;
              pCtx.clearRect(0, 0, w, h);
              pCtx.filter = cfg.filterCss;
              pCtx.drawImage(work, 0, 0, w, h);
              pCtx.filter = 'none';
              pCtx.globalCompositeOperation = 'destination-in';
              pCtx.drawImage(mc, 0, 0, w, h);
              pCtx.globalCompositeOperation = 'source-over';

              // Paint background then composite crisp person cutout
              ctx.clearRect(0, 0, w, h);
              drawProceduralOrImageBg(ctx, w, h, cfg.liveBg, cfg.customBgSrc, timeSec, work);
              ctx.drawImage(pc, 0, 0, w, h);
              drewWithBg = true;
            });
          } catch {
            drewWithBg = false;
          }
        }

        if (!drewWithBg) {
          ctx.save();
          ctx.clearRect(0, 0, w, h);
          ctx.filter = cfg.filterCss;
          ctx.drawImage(work, 0, 0, w, h);
          ctx.restore();
        }

        // 2. Real-time Face Tracking (up to 3 faces) for Virtual Outfits & AR Lenses
        const lm = faceLandmarkerRef.current;
        if (lm && (cfg.arLens !== 'none' || cfg.virtualOutfit !== 'none')) {
          try {
            const detection = lm.detectForVideo(work, tsMs);
            const count = detection.faceLandmarks.length;
            if (count !== lastFaceCountRef.current) {
              lastFaceCountRef.current = count;
              setFacesDetected(count);
            }
            for (let i = 0; i < count; i++) {
              const landmarks = detection.faceLandmarks[i];
              const blendshapes = detection.faceBlendshapes?.[i]?.categories;
              if (cfg.virtualOutfit !== 'none') {
                drawVirtualOutfitOnFace(ctx, landmarks, w, h, false, cfg.virtualOutfit, timeSec);
              }
              if (cfg.arLens !== 'none') {
                drawARLensOnFace(ctx, landmarks, blendshapes, w, h, false, cfg.arLens, timeSec);
              }
            }
          } catch {
            // Skip single transient detection hiccup
          }
        } else if (lastFaceCountRef.current !== 0) {
          lastFaceCountRef.current = 0;
          setFacesDetected(0);
        }

        // 3. Placed manual emoji stickers baked directly into live stream (so videos record them!)
        if (cfg.placedProps.length > 0) {
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const p of cfg.placedProps) {
            const fontSize = Math.round(w * 0.14 * p.scale);
            ctx.font = `${fontSize}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
            ctx.fillText(p.emoji, p.x * w, p.y * h);
          }
          ctx.restore();
        }

        // 4. Tour Frame overlay baked live
        if (cfg.frameStyle !== 'none') {
          drawFrameOnCanvas(ctx, w, h, cfg.frameStyle);
        }
      }
      rafRef.current = requestAnimationFrame(renderFrame);
    };

    rafRef.current = requestAnimationFrame(renderFrame);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [camActive, inReview]);

  // Capture instant photo from the live AR canvas
  const doPhotoCapture = useCallback(async () => {
    const canvas = displayCanvasRef.current;
    if (!canvas || !canvas.width || !canvas.height) return;
    try {
      if (flashEnabled) {
        setFlashScreen(true);
        await new Promise((r) => setTimeout(r, 140));
      }
      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      setFlashScreen(false);
      stopCamera();
      setCapturedUrl(dataUrl);
      setOriginalCapturedUrl(dataUrl);
      setShowingOriginal(false);
      setStrokes([]);
      setAiError(null);
    } catch {
      setFlashScreen(false);
      showToast('Could not capture snap.');
    }
  }, [flashEnabled, stopCamera, showToast]);

  // Start real-time video recording directly from live AR canvas
  const startVideoRecording = useCallback(() => {
    const canvas = displayCanvasRef.current;
    if (!canvas || !canvas.captureStream) {
      showToast('Video recording is not supported on this browser.');
      return;
    }
    try {
      const stream = canvas.captureStream(30);
      const preferredTypes = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
        'video/mp4',
      ];
      const mimeType = preferredTypes.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordMimeRef.current = recorder.mimeType || mimeType || 'video/webm';
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        const blob = new Blob(recordChunksRef.current, { type: recordMimeRef.current });
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          setRecordedBlob(blob);
          setRecordedUrl(url);
          stopCamera();
        }
      };
      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordSeconds(0);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORD_SECONDS) {
            stopRecordingInternal();
          }
          return next;
        });
      }, 1000);
    } catch {
      showToast('Could not start video recorder.');
    }
  }, [showToast, stopCamera, stopRecordingInternal]);

  const handleShutter = () => {
    if (!camActive) {
      fileInputRef.current?.click();
      return;
    }
    if (captureMode === 'video') {
      if (isRecording) {
        stopRecordingInternal();
      } else {
        startVideoRecording();
      }
      return;
    }
    if (timerSec === 0) {
      doPhotoCapture();
      return;
    }
    setCountdownVal(timerSec);
    let left = timerSec;
    const id = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        window.clearInterval(id);
        setCountdownVal(null);
        doPhotoCapture();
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
        setRecordedBlob(null);
        setRecordedUrl(null);
        setCapturedUrl(dataUrl);
        setOriginalCapturedUrl(dataUrl);
        setShowingOriginal(false);
        setStrokes([]);
        setAiError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handlePickCustomBg = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result || '');
      if (src) {
        setCustomBgSrc(src);
        setLiveBg('custom');
        showToast('Custom live BG ready!');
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

  // Pointer handlers: support both dragging emoji stickers and freehand Doodle drawing
  const getRelPoint = (e: React.PointerEvent) => {
    const rect = previewContainerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleContainerPointerDown = (e: React.PointerEvent) => {
    if (!capturedUrl || !drawMode) return;
    const p = getRelPoint(e);
    if (!p) return;
    const stroke: DoodleStroke = { color: doodleColor, width: 6, points: [p] };
    activeStrokeRef.current = stroke;
    setStrokes((prev) => [...prev, stroke]);
  };

  const handleContainerPointerMove = (e: React.PointerEvent) => {
    const p = getRelPoint(e);
    if (!p) return;
    if (drawMode && activeStrokeRef.current) {
      activeStrokeRef.current.points.push(p);
      setDoodleTick((t) => t + 1);
      return;
    }
    if (draggingPropId) {
      setPlacedProps((prev) =>
        prev.map((prop) =>
          prop.id === draggingPropId
            ? { ...prop, x: Math.max(0.06, Math.min(0.94, p.x)), y: Math.max(0.06, Math.min(0.94, p.y)) }
            : prop,
        ),
      );
    }
  };

  const handleContainerPointerUp = () => {
    activeStrokeRef.current = null;
    setDraggingPropId(null);
  };

  // Bake final photo with filter (only if uploaded), doodles, Snapchat black-bar text, stickers, and frame
  const renderFinalPhotoDataUrl = useCallback(async (): Promise<string> => {
    const activeSrc = showingOriginal && originalCapturedUrl ? originalCapturedUrl : capturedUrl;
    if (!activeSrc) throw new Error('No photo available.');
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = activeSrc;
    });
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // Draw freehand doodles
    if (strokes.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const s of strokes) {
        if (s.points.length < 2) continue;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = Math.max(4, (s.width / 360) * canvas.width);
        ctx.beginPath();
        ctx.moveTo(s.points[0].x * canvas.width, s.points[0].y * canvas.height);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x * canvas.width, s.points[i].y * canvas.height);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw post-capture added stickers (if any)
    if (placedProps.length > 0) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const p of placedProps) {
        const fontSize = Math.round(canvas.width * 0.14 * p.scale);
        ctx.font = `${fontSize}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        ctx.fillText(p.emoji, p.x * canvas.width, p.y * canvas.height);
      }
      ctx.restore();
    }

    // Classic Snapchat translucent black-bar caption overlay
    if (snapText.trim()) {
      ctx.save();
      const barH = Math.round(canvas.height * 0.082);
      const barY = Math.round(snapTextY * canvas.height - barH / 2);
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      ctx.fillRect(0, barY, canvas.width, barH);
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${Math.round(canvas.width * 0.052)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(snapText.trim(), canvas.width / 2, barY + barH / 2);
      ctx.restore();
    }

    // Frame overlay (if photo was uploaded, bake it cleanly)
    drawFrameOnCanvas(ctx, canvas.width, canvas.height, frameStyle);
    return canvas.toDataURL('image/jpeg', 0.92);
  }, [capturedUrl, originalCapturedUrl, showingOriginal, strokes, placedProps, snapText, snapTextY, frameStyle]);

  const triggerDownloadUrl = (url: string, fileName: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const uploadMediaAndSaveToGallery = async (sendToGroupAfter = false) => {
    if (guestView || !firebaseUser || !profile) {
      if (recordedUrl) {
        const ext = recordMimeRef.current.includes('mp4') ? 'mp4' : 'webm';
        triggerDownloadUrl(recordedUrl, `Afnan_Friends_Snap_${Date.now()}.${ext}`);
        showToast('Video saved to your device!');
      } else if (capturedUrl) {
        const finalUrl = await renderFinalPhotoDataUrl();
        triggerDownloadUrl(finalUrl, `Afnan_Friends_Snap_${Date.now()}.jpg`);
        showToast('Photo saved to your device!');
      }
      return;
    }

    if (sendToGroupAfter) setSendingGroup(true);
    else setSaving(true);

    try {
      let file: File;
      let isVideo = false;
      let mimeType = 'image/jpeg';
      let fileName = `Afnan_Friends_${Date.now()}.jpg`;

      if (recordedBlob) {
        isVideo = true;
        const ext = recordMimeRef.current.includes('mp4') ? 'mp4' : 'webm';
        mimeType = recordMimeRef.current || 'video/webm';
        fileName = `Afnan_Friends_Snap_${Date.now()}.${ext}`;
        if (autoSaveDevice && !sendToGroupAfter && recordedUrl) {
          triggerDownloadUrl(recordedUrl, fileName);
        }
        file = new File([recordedBlob], fileName, { type: mimeType });
      } else {
        const finalUrl = await renderFinalPhotoDataUrl();
        if (autoSaveDevice && !sendToGroupAfter) {
          triggerDownloadUrl(finalUrl, fileName);
        }
        const blob = await (await fetch(finalUrl)).blob();
        file = new File([blob], fileName, { type: 'image/jpeg' });
      }

      const uploaded = await uploadFileWithProgress(file, {
        isPublic,
        maxSizeMb: settings.maxUploadSizeMb || 25,
        driveContext: 'gallery',
      }).promise;

      const now = new Date().toISOString();
      const titleText = caption.trim() || (isVideo ? `Snap video by ${profile.displayName}` : `Snap by ${profile.displayName}`);
      const docRef = await addDoc(collection(db, 'media'), {
        tourId,
        title: titleText,
        url: uploaded.url,
        hdUrl: uploaded.hdUrl || uploaded.url,
        fileId: uploaded.fileId,
        mediaType: isVideo ? 'video' : 'photo',
        mimeType,
        originalName: fileName,
        uploaderId: firebaseUser.uid,
        uploaderName: profile.displayName,
        uploaderPhoto: profile.photoURL || '',
        sizeBytes: uploaded.sizeBytes,
        caption: caption.trim() || (snapText.trim() || 'Live AR Snap · Afnan Friends'),
        locationName: 'Wayanad, Kerala',
        tags: ['camera', 'live-ar', ...(isVideo ? ['video'] : ['snap']), ...(aiLabel ? ['ai-studio'] : [])],
        faceLabels: [],
        detectedFacesCount: facesDetected,
        favoriteBy: [],
        likesCount: 0,
        commentsCount: 0,
        isContestEntry: false,
        contestVotes: 0,
        isPublic,
        isDeleted: false,
        uploadedAt: now,
      });

      if (sendToGroupAfter) {
        await addDoc(collection(db, 'groups', MAIN_GROUP_ID, 'messages'), {
          senderId: firebaseUser.uid,
          senderName: profile.displayName,
          senderPhoto: profile.photoURL || '',
          text: snapText.trim() || caption.trim() || (isVideo ? 'Sent a live AR snap video!' : 'Sent a live AR snap!'),
          mediaUrl: uploaded.url,
          mediaType: 'gallery_ref',
          mediaName: titleText,
          galleryMediaId: docRef.id,
          attachments: [
            {
              id: docRef.id,
              galleryMediaId: docRef.id,
              fileId: uploaded.fileId,
              name: titleText,
              url: uploaded.url,
              mimeType,
              sizeBytes: uploaded.sizeBytes || 0,
              kind: isVideo ? 'video' : 'gallery_ref',
            },
          ],
          deleted: false,
          reactions: {},
          createdAt: now,
        });
        await updateDoc(doc(db, 'groups', MAIN_GROUP_ID), {
          lastMessageText: isVideo ? 'Sent a Snap video' : 'Sent a Snap photo',
          lastMessageAt: now,
        });
        showToast('Sent to Afnan Friends Group!');
      } else {
        await logActivity(
          firebaseUser.uid,
          profile.displayName,
          isVideo ? 'recorded & saved a Snap video to Gallery' : 'captured & saved a live AR snap to Gallery',
          'photo',
          profile.photoURL,
        );
        showToast(autoSaveDevice ? 'Saved to App Gallery & Device!' : 'Saved to App Gallery!');
      }
      setCaption('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
      setSendingGroup(false);
    }
  };

  const handleDownloadOnly = async () => {
    try {
      if (recordedUrl) {
        const ext = recordMimeRef.current.includes('mp4') ? 'mp4' : 'webm';
        triggerDownloadUrl(recordedUrl, `Afnan_Friends_Snap_${Date.now()}.${ext}`);
        showToast('Video saved to your device!');
      } else if (capturedUrl) {
        const finalUrl = await renderFinalPhotoDataUrl();
        triggerDownloadUrl(finalUrl, `Afnan_Friends_Snap_${Date.now()}.jpg`);
        showToast('Photo saved to your device!');
      }
    } catch {
      showToast('Could not export media.');
    }
  };

  const handleAiTransform = async (mode: 'outfit' | 'background' | 'style' | 'custom', label: string, prompt: string) => {
    if (guestView) {
      onRequestLogin?.();
      return;
    }
    const baseImg = originalCapturedUrl || capturedUrl;
    if (!baseImg || !prompt.trim()) return;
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

  const handleRetake = () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedBlob(null);
    setRecordedUrl(null);
    setCapturedUrl(null);
    setOriginalCapturedUrl(null);
    setShowingOriginal(false);
    setDrawMode(false);
    setStrokes([]);
    setTextBarOpen(false);
    setSnapText('');
    setAiPanelOpen(false);
    setAiError(null);
    setAiLabel('');
  };

  const activeLensMeta = AR_LENSES.find((l) => l.id === arLens);
  const selectedProp = placedProps.find((p) => p.id === selectedPropId) || null;
  const activePreviewSrc = showingOriginal && originalCapturedUrl ? originalCapturedUrl : capturedUrl;

  const formatTimer = (sec: number) => `0:${String(sec).padStart(2, '0')}`;

  return (
    <div className="w-full max-w-[540px] mx-auto space-y-2 pb-4">
      {toast && (
        <div className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-semibold shadow-lg flex items-center gap-1.5 whitespace-nowrap">
          <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-white" />
          {toast}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-1">
        <div>
          <h1 className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
            <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Live AR Camera
          </h1>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Real-time Lenses · Live BG · Video · Doodle</p>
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
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handlePickFile} className="hidden" />
          <input ref={customBgInputRef} type="file" accept="image/*" onChange={handlePickCustomBg} className="hidden" />
        </div>
      </div>

      {/* Main Viewport */}
      <div
        ref={previewContainerRef}
        onPointerDown={handleContainerPointerDown}
        onPointerMove={handleContainerPointerMove}
        onPointerUp={handleContainerPointerUp}
        onPointerLeave={handleContainerPointerUp}
        className={`relative w-full aspect-[3/4] max-h-[440px] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200/30 dark:border-slate-800 shadow-lg select-none touch-none ${
          drawMode ? 'cursor-crosshair' : ''
        }`}
      >
        {/* Hidden raw video element feeding the real-time AR canvas */}
        <video ref={videoRef} playsInline muted autoPlay className="hidden" />

        {!inReview ? (
          <>
            <canvas ref={displayCanvasRef} className="w-full h-full object-cover block" />
            {!camActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-white/80 bg-slate-900/90 gap-2.5">
                <Camera className="w-10 h-10 text-emerald-400" />
                <p className="text-xs font-medium max-w-[230px]">{camError || 'Starting live AR camera...'}</p>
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
        ) : recordedUrl ? (
          <video
            src={recordedUrl}
            controls
            playsInline
            autoPlay
            loop
            className="w-full h-full object-cover bg-black"
          />
        ) : (
          <img
            src={activePreviewSrc || ''}
            alt="Snap preview"
            className="w-full h-full object-cover"
            draggable={false}
          />
        )}

        {/* SVG Doodle Overlay in Photo Review */}
        {capturedUrl && strokes.length > 0 && (
          <svg
            key={doodleTick}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none z-20"
          >
            {strokes.map((s, idx) =>
              s.points.length >= 2 ? (
                <polyline
                  key={idx}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={s.points.map((p) => `${(p.x * 100).toFixed(2)},${(p.y * 100).toFixed(2)}`).join(' ')}
                />
              ) : null,
            )}
          </svg>
        )}

        {/* Classic Snapchat Translucent Black-Bar Text Overlay */}
        {capturedUrl && snapText.trim() && (
          <div
            style={{ top: `${snapTextY * 100}%` }}
            className="absolute left-0 right-0 -translate-y-1/2 z-20 bg-black/60 py-2 px-3 text-center pointer-events-none"
          >
            <p className="text-white font-semibold text-base leading-tight drop-shadow">{snapText}</p>
          </div>
        )}

        {/* Live AR Status Pill (top-left) */}
        {!inReview && camActive && (
          <div className="absolute top-2.5 left-2.5 z-20 flex flex-col gap-1 items-start">
            <span className="px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-white text-[10px] font-semibold inline-flex items-center gap-1">
              {arStatus === 'loading' ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin text-emerald-400" />
                  Loading AR...
                </>
              ) : isRecording ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                  REC {formatTimer(recordSeconds)} / {formatTimer(MAX_RECORD_SECONDS)}
                </>
              ) : (
                <>
                  <span className={`w-1.5 h-1.5 rounded-full ${facesDetected > 0 ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                  {arStatus === 'error'
                    ? 'Filter mode'
                    : facesDetected > 0
                      ? `AR Live · ${facesDetected} face${facesDetected > 1 ? 's' : ''}`
                      : arLens !== 'none' || virtualOutfit !== 'none'
                        ? 'Show face'
                        : 'AR Ready'}
                </>
              )}
            </span>
            {activeLensMeta?.hint && facesDetected > 0 && !isRecording && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-600/90 text-white text-[10px] font-bold shadow">
                {activeLensMeta.emoji} {activeLensMeta.hint}
              </span>
            )}
          </div>
        )}

        {/* Rule of thirds grid */}
        {showGrid && !inReview && (
          <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 z-10">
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

        {/* Draggable Sticker Handles */}
        {capturedUrl &&
          !drawMode &&
          placedProps.map((p) => (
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
                selectedPropId === p.id ? 'drop-shadow-[0_0_8px_rgba(16,185,129,0.95)]' : ''
              }`}
            >
              {p.emoji}
            </button>
          ))}

        {/* Top-Right Camera Control Rail */}
        {!inReview && (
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

        {/* Review Top Controls (Retake + Doodle + Text + AI Magic) */}
        {inReview && (
          <div className="absolute top-2.5 left-2.5 right-2.5 z-30 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleRetake}
              className="px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-white text-[10px] font-semibold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              Retake
            </button>
            {capturedUrl && (
              <div className="flex items-center gap-1">
                {originalCapturedUrl && originalCapturedUrl !== capturedUrl && (
                  <button
                    type="button"
                    onClick={() => setShowingOriginal((v) => !v)}
                    className="px-2 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-semibold"
                  >
                    {showingOriginal ? 'AI' : 'Orig'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDrawMode((d) => !d);
                    setTextBarOpen(false);
                  }}
                  className={`w-7 h-7 rounded-full backdrop-blur-md flex items-center justify-center ${
                    drawMode ? 'bg-emerald-500 text-white' : 'bg-black/60 text-white'
                  }`}
                  title="Draw / Doodle"
                >
                  <PenLine className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTextBarOpen((t) => !t);
                    setDrawMode(false);
                  }}
                  className={`w-7 h-7 rounded-full backdrop-blur-md flex items-center justify-center ${
                    textBarOpen || snapText ? 'bg-emerald-500 text-white' : 'bg-black/60 text-white'
                  }`}
                  title="Snapchat Text Bar"
                >
                  <Type className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setAiPanelOpen((a) => !a)}
                  className={`w-7 h-7 rounded-full backdrop-blur-md flex items-center justify-center ${
                    aiPanelOpen ? 'bg-purple-600 text-white' : 'bg-black/60 text-white'
                  }`}
                  title="AI Outfit / BG / Style"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Mode Switcher + Shutter Controls when Live */}
        {!inReview && (
          <div className="absolute bottom-2.5 left-0 right-0 z-20 flex flex-col items-center gap-2">
            {/* Photo / Video Pill Toggle */}
            {!isRecording && (
              <div className="inline-flex rounded-full bg-black/50 backdrop-blur-md p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setCaptureMode('photo')}
                  className={`px-3 py-0.5 rounded-full transition-colors ${
                    captureMode === 'photo' ? 'bg-white text-slate-950' : 'text-white/80'
                  }`}
                >
                  PHOTO
                </button>
                <button
                  type="button"
                  onClick={() => setCaptureMode('video')}
                  className={`px-3 py-0.5 rounded-full transition-colors inline-flex items-center gap-1 ${
                    captureMode === 'video' ? 'bg-red-500 text-white' : 'text-white/80'
                  }`}
                >
                  <Video className="w-3 h-3" />
                  VIDEO
                </button>
              </div>
            )}
            <div className="flex items-center justify-center gap-5">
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
                aria-label={captureMode === 'video' ? (isRecording ? 'Stop recording' : 'Record video') : 'Take photo'}
                className={`w-16 h-16 rounded-full border-4 active:scale-95 transition-all flex items-center justify-center shadow-lg ${
                  captureMode === 'video'
                    ? isRecording
                      ? 'border-red-500 bg-red-500/25'
                      : 'border-white bg-red-500/30'
                    : 'border-white bg-white/25 hover:bg-white/40'
                }`}
              >
                {captureMode === 'video' ? (
                  isRecording ? (
                    <Square className="w-6 h-6 fill-red-500 text-red-500 rounded-xs" />
                  ) : (
                    <span className="w-11 h-11 rounded-full bg-red-500" />
                  )
                ) : (
                  <span className="w-12 h-12 rounded-full bg-white" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setToolTab('bg')}
                className={`w-10 h-10 rounded-full backdrop-blur-md text-white flex items-center justify-center ${
                  liveBg !== 'none' ? 'bg-purple-600' : 'bg-emerald-600/85'
                }`}
                title="Live Backgrounds"
              >
                <Sparkles className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Doodle Toolbar (only when Draw Mode is active on snapped photo) */}
      {capturedUrl && drawMode && (
        <div className="px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {DOODLE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDoodleColor(c)}
                style={{ backgroundColor: c }}
                className={`w-6 h-6 rounded-full border-2 transition-transform ${
                  doodleColor === c ? 'border-emerald-500 scale-115 shadow' : 'border-slate-300 dark:border-slate-600'
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setStrokes((prev) => prev.slice(0, -1))}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              title="Undo"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setStrokes([])}
              className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 text-[10px] font-semibold"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Snapchat Text Bar Editor */}
      {capturedUrl && textBarOpen && (
        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <input
            type="text"
            value={snapText}
            onChange={(e) => setSnapText(e.target.value)}
            placeholder="Type your Snapchat bar caption..."
            maxLength={60}
            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs outline-none"
          />
          <div className="flex items-center gap-2 text-[10px] text-slate-500">
            <span>Position</span>
            <input
              type="range"
              min={0.18}
              max={0.85}
              step={0.02}
              value={snapTextY}
              onChange={(e) => setSnapTextY(Number(e.target.value))}
              className="flex-1 accent-emerald-600"
            />
            {snapText && (
              <button type="button" onClick={() => setSnapText('')} className="text-red-500 font-semibold">
                Remove
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional AI Magic Panel (Outfit / BG / Style) */}
      {capturedUrl && aiPanelOpen && (
        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-purple-200 dark:border-purple-900/60 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1">
              <Wand2 className="w-3.5 h-3.5" />
              AI Magic Transform
            </span>
            <div className="flex gap-1 text-[10px] font-semibold">
              {(['outfit', 'bg', 'style'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAiTab(t)}
                  className={`px-2 py-0.5 rounded-md ${
                    aiTab === t ? 'bg-purple-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t === 'outfit' ? 'Outfit' : t === 'bg' ? 'BG' : 'Style'}
                </button>
              ))}
            </div>
          </div>
          {aiError && (
            <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-[10px] text-amber-800 dark:text-amber-300 flex justify-between gap-2">
              <span>{aiError}</span>
              <button type="button" onClick={() => setAiError(null)}>
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {(aiTab === 'outfit' ? AI_OUTFITS : aiTab === 'bg' ? AI_BACKGROUNDS : AI_STYLES).map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={aiBusy}
                onClick={() =>
                  handleAiTransform(
                    aiTab === 'outfit' ? 'outfit' : aiTab === 'bg' ? 'background' : 'style',
                    preset.label,
                    preset.prompt,
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-200 hover:bg-purple-600 hover:text-white text-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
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
              placeholder="Custom: red jacket at snowy mountains..."
              className="flex-1 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] outline-none"
            />
            <button
              type="submit"
              disabled={aiBusy || !customPrompt.trim()}
              className="px-2.5 py-1 rounded-lg bg-purple-600 text-white text-[10px] font-semibold disabled:opacity-50"
            >
              Go
            </button>
          </form>
        </div>
      )}

      {/* Selected Sticker Size Control */}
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

      {/* Live Tool Bar (visible while camera is live OR photo is being decorated) */}
      {!recordedUrl && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2 space-y-2 shadow-xs">
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                { id: 'lens', label: 'AR Lens', icon: Smile },
                { id: 'bg', label: 'Live BG', icon: ImageIcon },
                { id: 'outfit', label: 'Outfit', icon: Shirt },
                { id: 'filters', label: 'Filter', icon: SlidersHorizontal },
                { id: 'sticker', label: 'Sticker', icon: Sparkles },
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

          {/* 16 REAL-TIME FACE-TRACKED AR LENSES */}
          {toolTab === 'lens' && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {AR_LENSES.map((lens) => (
                <button
                  key={lens.id}
                  type="button"
                  onClick={() => setArLens(lens.id)}
                  className="flex flex-col items-center gap-1 shrink-0 min-w-[48px]"
                >
                  <div
                    className={`w-11 h-11 rounded-full flex items-center justify-center text-2xl border-2 transition-all bg-slate-100 dark:bg-slate-800 ${
                      arLens === lens.id ? 'border-emerald-500 scale-105 shadow-md bg-emerald-50 dark:bg-emerald-950/60' : 'border-transparent'
                    }`}
                  >
                    {lens.emoji}
                  </div>
                  <span className={`text-[9px] font-semibold ${arLens === lens.id ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                    {lens.label}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* 10 LIVE BACKGROUNDS (DSLR Blur, Wayanad, Falls, Neon, Galaxy, Sunset, Custom) */}
          {toolTab === 'bg' && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {LIVE_BACKGROUNDS.map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => {
                    if (bg.id === 'custom') {
                      customBgInputRef.current?.click();
                    } else {
                      setLiveBg(bg.id);
                    }
                  }}
                  className="flex flex-col items-center gap-1 shrink-0 min-w-[54px]"
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center text-xl border-2 overflow-hidden transition-all bg-slate-100 dark:bg-slate-800 ${
                      liveBg === bg.id ? 'border-emerald-500 scale-105 shadow-md' : 'border-transparent'
                    }`}
                  >
                    {bg.src ? (
                      <img src={bg.src} alt={bg.label} className="w-full h-full object-cover" />
                    ) : bg.id === 'custom' && customBgSrc ? (
                      <img src={customBgSrc} alt="Custom BG" className="w-full h-full object-cover" />
                    ) : (
                      bg.emoji
                    )}
                  </div>
                  <span className={`text-[9px] font-semibold ${liveBg === bg.id ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                    {bg.label}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* 6 LIVE VIRTUAL OUTFITS */}
          {toolTab === 'outfit' && (
            <div className="space-y-1.5">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {VIRTUAL_OUTFITS.map((outfit) => (
                  <button
                    key={outfit.id}
                    type="button"
                    onClick={() => setVirtualOutfit(outfit.id)}
                    className="flex flex-col items-center gap-1 shrink-0 min-w-[54px]"
                  >
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center text-2xl border-2 transition-all bg-slate-100 dark:bg-slate-800 ${
                        virtualOutfit === outfit.id
                          ? 'border-emerald-500 scale-105 shadow-md bg-emerald-50 dark:bg-emerald-950/60'
                          : 'border-transparent'
                      }`}
                    >
                      {outfit.emoji}
                    </div>
                    <span className={`text-[9px] font-semibold ${virtualOutfit === outfit.id ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                      {outfit.label}
                    </span>
                  </button>
                ))}
              </div>
              {capturedUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setAiTab('outfit');
                    setAiPanelOpen(true);
                  }}
                  className="w-full py-1.5 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 text-[10px] font-semibold flex items-center justify-center gap-1"
                >
                  <Wand2 className="w-3 h-3" />
                  Try Full AI Outfit Change (Mundu, Sherwani, Suit)
                </button>
              )}
            </div>
          )}

          {/* 12 LIVE COLOR FILTERS + BEAUTY + LIGHT */}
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
              <div className="grid grid-cols-2 gap-2 px-1 text-[10px] text-slate-500">
                <label className="flex items-center gap-1.5">
                  <span>Light</span>
                  <input
                    type="range"
                    min={70}
                    max={135}
                    value={brightness}
                    onChange={(e) => setBrightness(Number(e.target.value))}
                    className="flex-1 accent-emerald-600 min-w-0"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span>Soft</span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.2}
                    value={beautyBlur}
                    onChange={(e) => setBeautyBlur(Number(e.target.value))}
                    className="flex-1 accent-emerald-600 min-w-0"
                  />
                </label>
              </div>
            </div>
          )}

          {/* FRAMES & DRAGGABLE STICKERS */}
          {toolTab === 'sticker' && (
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
                  <span>{capturedUrl ? 'Drag stickers on photo' : 'Added to live snap!'}</span>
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
        </div>
      )}

      {/* DUAL SAVE & 1-TAP GROUP SHARE PANEL (when Photo or Video is ready) */}
      {inReview && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 space-y-2 shadow-xs">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add caption (optional)..."
              className="flex-1 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs outline-none"
            />
            {!guestView && (
              <button
                type="button"
                onClick={() => setIsPublic((p) => !p)}
                className={`px-2 py-1.5 rounded-xl text-[10px] font-semibold inline-flex items-center gap-1 border shrink-0 ${
                  isPublic
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {isPublic ? <Globe className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                {isPublic ? 'Public' : 'Private'}
              </button>
            )}
          </div>

          {!guestView && (
            <label className="flex items-center gap-2 text-[10px] text-slate-600 dark:text-slate-400 px-0.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSaveDevice}
                onChange={(e) => setAutoSaveDevice(e.target.checked)}
                className="accent-emerald-600"
              />
              Also auto-download copy to Phone / Computer
            </label>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleDownloadOnly}
              disabled={saving || sendingGroup}
              className="py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold inline-flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Save to Device
            </button>
            <button
              type="button"
              onClick={() => uploadMediaAndSaveToGallery(false)}
              disabled={saving || sendingGroup}
              className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {guestView ? 'Save Photo' : autoSaveDevice ? 'Save Both' : 'Save Gallery'}
            </button>
          </div>

          {!guestView && (
            <button
              type="button"
              onClick={() => uploadMediaAndSaveToGallery(true)}
              disabled={saving || sendingGroup}
              className="w-full py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {sendingGroup ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Send to Afnan Friends Group
            </button>
          )}
        </div>
      )}
    </div>
  );
}
