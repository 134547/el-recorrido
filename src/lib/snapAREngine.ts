import {
  FilesetResolver,
  FaceLandmarker,
  ImageSegmenter,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { WAYANAD_ASSETS } from './files.ts';

export type ARLensId =
  | 'none'
  | 'dog'
  | 'bunny'
  | 'cat'
  | 'shades'
  | 'hearts'
  | 'crown'
  | 'gradcap'
  | 'party'
  | 'cowboy'
  | 'halo'
  | 'mustache'
  | 'rainbow'
  | 'fire'
  | 'butterfly'
  | 'blush';

export type VirtualOutfitId =
  | 'none'
  | 'blazer'
  | 'kasavu'
  | 'hoodie'
  | 'jacket'
  | 'goldchain'
  | 'scarf';

export type LiveBgId =
  | 'none'
  | 'blur'
  | 'wayanad'
  | 'waterfall'
  | 'dam'
  | 'chembra'
  | 'neon'
  | 'galaxy'
  | 'sunset'
  | 'custom';

export interface ARLensMeta {
  id: ARLensId;
  label: string;
  emoji: string;
  hint?: string;
}

export const AR_LENSES: ARLensMeta[] = [
  { id: 'none', label: 'Off', emoji: '⭕' },
  { id: 'dog', label: 'Dog', emoji: '🐶', hint: 'Open mouth!' },
  { id: 'bunny', label: 'Bunny', emoji: '🐰' },
  { id: 'cat', label: 'Cat', emoji: '🐱' },
  { id: 'shades', label: 'Shades', emoji: '🕶️' },
  { id: 'hearts', label: 'Hearts', emoji: '😍' },
  { id: 'crown', label: 'Crown', emoji: '👑' },
  { id: 'gradcap', label: 'Grad Cap', emoji: '🎓' },
  { id: 'party', label: 'Party', emoji: '🥳' },
  { id: 'cowboy', label: 'Cowboy', emoji: '🤠' },
  { id: 'halo', label: 'Halo', emoji: '😇' },
  { id: 'mustache', label: 'Stache', emoji: '🥸' },
  { id: 'rainbow', label: 'Rainbow', emoji: '🌈', hint: 'Open mouth!' },
  { id: 'fire', label: 'Fire', emoji: '🔥', hint: 'Open mouth!' },
  { id: 'butterfly', label: 'Butter', emoji: '🦋' },
  { id: 'blush', label: 'Blush', emoji: '💖' },
];

export const VIRTUAL_OUTFITS: Array<{ id: VirtualOutfitId; label: string; emoji: string }> = [
  { id: 'none', label: 'None', emoji: '⭕' },
  { id: 'blazer', label: 'Suit', emoji: '🤵' },
  { id: 'kasavu', label: 'Kasavu', emoji: '🪔' },
  { id: 'hoodie', label: 'Hoodie', emoji: '🧥' },
  { id: 'jacket', label: 'Leather', emoji: '🖤' },
  { id: 'goldchain', label: 'Chain', emoji: '⛓️' },
  { id: 'scarf', label: 'Scarf', emoji: '🧣' },
];

export const LIVE_BACKGROUNDS: Array<{ id: LiveBgId; label: string; emoji: string; src?: string }> = [
  { id: 'none', label: 'Off', emoji: '⭕' },
  { id: 'blur', label: 'DSLR Blur', emoji: '💧' },
  { id: 'wayanad', label: 'Wayanad', emoji: '🏔️', src: WAYANAD_ASSETS.heroSplash },
  { id: 'waterfall', label: 'Falls', emoji: '🌊', src: WAYANAD_ASSETS.soochiparaFalls },
  { id: 'dam', label: 'Dam', emoji: '🏞️', src: WAYANAD_ASSETS.banasuraDam },
  { id: 'chembra', label: 'Heart Lake', emoji: '💚', src: WAYANAD_ASSETS.chembraPeak },
  { id: 'neon', label: 'Neon', emoji: '💜' },
  { id: 'galaxy', label: 'Galaxy', emoji: '🌌' },
  { id: 'sunset', label: 'Sunset', emoji: '🌅' },
  { id: 'custom', label: 'My BG', emoji: '🖼️' },
];

const MP_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const SEG_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

let cachedVisionPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null = null;
let cachedFacePromise: Promise<FaceLandmarker | null> | null = null;
let cachedSegPromise: Promise<ImageSegmenter | null> | null = null;

function getVision() {
  if (!cachedVisionPromise) {
    cachedVisionPromise = FilesetResolver.forVisionTasks(MP_WASM_URL);
  }
  return cachedVisionPromise;
}

export function loadFaceLandmarker(): Promise<FaceLandmarker | null> {
  if (cachedFacePromise) return cachedFacePromise;
  cachedFacePromise = (async () => {
    try {
      const vision = await getVision();
      try {
        return await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numFaces: 3,
          outputFaceBlendshapes: true,
        });
      } catch {
        return await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numFaces: 3,
          outputFaceBlendshapes: true,
        });
      }
    } catch {
      return null;
    }
  })();
  return cachedFacePromise;
}

export function loadImageSegmenter(): Promise<ImageSegmenter | null> {
  if (cachedSegPromise) return cachedSegPromise;
  cachedSegPromise = (async () => {
    try {
      const vision = await getVision();
      try {
        return await ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: SEG_MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      } catch {
        return await ImageSegmenter.createFromOptions(vision, {
          baseOptions: { modelAssetPath: SEG_MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      }
    } catch {
      return null;
    }
  })();
  return cachedSegPromise;
}

// Preload background images cleanly
const bgImageCache = new Map<string, HTMLImageElement>();
export function getBackgroundImage(src: string): HTMLImageElement | null {
  if (!src) return null;
  const cached = bgImageCache.get(src);
  if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  bgImageCache.set(src, img);
  return null;
}

// Pre-generated stars for galaxy background
const GALAXY_STARS = Array.from({ length: 70 }, (_, i) => ({
  x: ((i * 73) % 100) / 100,
  y: ((i * 41 + 17) % 100) / 100,
  r: 1 + (i % 3) * 0.7,
  phase: i * 0.9,
}));

export function drawProceduralOrImageBg(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bgId: LiveBgId,
  customBgSrc: string | null,
  timeSec: number,
  sourceCanvas?: HTMLCanvasElement,
) {
  if (bgId === 'blur' && sourceCanvas) {
    ctx.save();
    ctx.filter = 'blur(16px) brightness(0.95) saturate(1.15)';
    ctx.drawImage(sourceCanvas, -20, -20, w + 40, h + 40);
    ctx.restore();
    return;
  }

  if (bgId === 'neon') {
    const shift = Math.sin(timeSec * 0.9) * 0.5 + 0.5;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, `hsl(${265 + shift * 30}, 85%, 22%)`);
    g.addColorStop(0.5, `hsl(${310 - shift * 40}, 90%, 28%)`);
    g.addColorStop(1, `hsl(${185 + shift * 25}, 90%, 24%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Floating neon rings
    ctx.save();
    ctx.strokeStyle = 'rgba(34,211,238,0.45)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.42, Math.min(w, h) * (0.34 + Math.sin(timeSec * 2) * 0.02), 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232,121,249,0.4)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.42, Math.min(w, h) * (0.42 + Math.cos(timeSec * 1.6) * 0.02), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (bgId === 'galaxy') {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.3, w * 0.05, w * 0.5, h * 0.5, h * 0.85);
    g.addColorStop(0, '#312e81');
    g.addColorStop(0.5, '#0f172a');
    g.addColorStop(1, '#020617');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (const s of GALAXY_STARS) {
      const alpha = 0.35 + 0.65 * Math.abs(Math.sin(timeSec * 2.1 + s.phase));
      ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (bgId === 'sunset') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#4c1d95');
    g.addColorStop(0.38, '#e11d48');
    g.addColorStop(0.68, '#fb923c');
    g.addColorStop(1, '#fef08a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Glowing sun
    ctx.fillStyle = 'rgba(255, 251, 235, 0.9)';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.55, w * 0.22, 0, Math.PI * 2);
    ctx.fill();
    // Horizon ocean
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
    return;
  }

  const presetSrc =
    bgId === 'custom' ? customBgSrc : LIVE_BACKGROUNDS.find((b) => b.id === bgId)?.src || null;
  if (presetSrc) {
    const img = getBackgroundImage(presetSrc);
    if (img) {
      const imgAspect = img.naturalWidth / img.naturalHeight;
      const canvasAspect = w / h;
      let sx = 0;
      let sy = 0;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      if (imgAspect > canvasAspect) {
        sw = img.naturalHeight * canvasAspect;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sh = img.naturalWidth / canvasAspect;
        sy = (img.naturalHeight - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      return;
    }
  }
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);
}

// Landmark helper mapping normalized landmark to canvas coords (with optional horizontal mirror)
function pt(lm: NormalizedLandmark, w: number, h: number, mirror: boolean) {
  return { x: (mirror ? 1 - lm.x : lm.x) * w, y: lm.y * h };
}

function getBlendshape(
  shapes: Array<{ categoryName: string; score: number }> | undefined,
  name: string,
): number {
  if (!shapes) return 0;
  return shapes.find((s) => s.categoryName === name)?.score ?? 0;
}

export function drawVirtualOutfitOnFace(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark[],
  w: number,
  h: number,
  mirror: boolean,
  outfit: VirtualOutfitId,
  timeSec: number,
) {
  if (outfit === 'none') return;
  const chin = pt(landmarks[152], w, h, mirror);
  const leftJaw = pt(landmarks[234], w, h, mirror);
  const rightJaw = pt(landmarks[454], w, h, mirror);
  const faceW = Math.hypot(rightJaw.x - leftJaw.x, rightJaw.y - leftJaw.y);
  // Align anchor cleanly right below chin toward chest/shoulders
  const shoulderW = faceW * 2.55;
  const neckY = faceW * 0.14;
  const bodyH = faceW * 2.2;

  // Guaranteed upright angle from lower-x jaw to higher-x jaw
  const pA = leftJaw.x < rightJaw.x ? leftJaw : rightJaw;
  const pB = leftJaw.x < rightJaw.x ? rightJaw : leftJaw;
  const cleanAngle = Math.atan2(pB.y - pA.y, pB.x - pA.x);

  ctx.save();
  ctx.translate(chin.x, chin.y + neckY);
  ctx.rotate(cleanAngle);

  if (outfit === 'blazer') {
    // White shirt V
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.48, 0);
    ctx.lineTo(faceW * 0.48, 0);
    ctx.lineTo(0, bodyH * 0.65);
    ctx.closePath();
    ctx.fill();
    // Red tie
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.1, faceW * 0.12);
    ctx.lineTo(faceW * 0.1, faceW * 0.12);
    ctx.lineTo(faceW * 0.16, bodyH * 0.56);
    ctx.lineTo(0, bodyH * 0.68);
    ctx.lineTo(-faceW * 0.16, bodyH * 0.56);
    ctx.closePath();
    ctx.fill();
    // Navy blazer shoulders & lapels
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.45, -faceW * 0.04);
    ctx.lineTo(-shoulderW * 0.52, faceW * 0.36);
    ctx.lineTo(-shoulderW * 0.58, bodyH);
    ctx.lineTo(-faceW * 0.06, bodyH);
    ctx.lineTo(-faceW * 0.45, -faceW * 0.04);
    ctx.moveTo(faceW * 0.45, -faceW * 0.04);
    ctx.lineTo(shoulderW * 0.52, faceW * 0.36);
    ctx.lineTo(shoulderW * 0.58, bodyH);
    ctx.lineTo(faceW * 0.06, bodyH);
    ctx.closePath();
    ctx.fill();
    // Satin lapel sheen
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(3, faceW * 0.05);
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.42, 0);
    ctx.lineTo(-faceW * 0.04, bodyH * 0.65);
    ctx.moveTo(faceW * 0.42, 0);
    ctx.lineTo(faceW * 0.04, bodyH * 0.65);
    ctx.stroke();
  } else if (outfit === 'kasavu') {
    // Kerala cream-white shirt with golden kasavu border
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.45, 0);
    ctx.quadraticCurveTo(0, faceW * 0.28, faceW * 0.45, 0);
    ctx.lineTo(shoulderW * 0.54, faceW * 0.38);
    ctx.lineTo(shoulderW * 0.58, bodyH);
    ctx.lineTo(-shoulderW * 0.58, bodyH);
    ctx.lineTo(-shoulderW * 0.54, faceW * 0.38);
    ctx.closePath();
    ctx.fill();
    // Golden kasavu stripe
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = Math.max(6, faceW * 0.08);
    ctx.beginPath();
    ctx.moveTo(-shoulderW * 0.48, faceW * 0.36);
    ctx.quadraticCurveTo(0, faceW * 0.58, shoulderW * 0.48, faceW * 0.36);
    ctx.stroke();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(2, faceW * 0.025);
    ctx.stroke();
  } else if (outfit === 'hoodie') {
    ctx.fillStyle = '#047857';
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.55, -faceW * 0.08);
    ctx.quadraticCurveTo(0, faceW * 0.35, faceW * 0.55, -faceW * 0.08);
    ctx.lineTo(shoulderW * 0.56, faceW * 0.35);
    ctx.lineTo(shoulderW * 0.6, bodyH);
    ctx.lineTo(-shoulderW * 0.6, bodyH);
    ctx.lineTo(-shoulderW * 0.56, faceW * 0.35);
    ctx.closePath();
    ctx.fill();
    // Thick hoodie strings
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = Math.max(3, faceW * 0.04);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.16, faceW * 0.25);
    ctx.lineTo(-faceW * 0.18, faceW * 0.92);
    ctx.moveTo(faceW * 0.16, faceW * 0.25);
    ctx.lineTo(faceW * 0.18, faceW * 0.92);
    ctx.stroke();
  } else if (outfit === 'jacket') {
    ctx.fillStyle = '#18181b';
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.46, -faceW * 0.05);
    ctx.lineTo(-shoulderW * 0.55, faceW * 0.34);
    ctx.lineTo(-shoulderW * 0.6, bodyH);
    ctx.lineTo(shoulderW * 0.6, bodyH);
    ctx.lineTo(shoulderW * 0.55, faceW * 0.34);
    ctx.lineTo(faceW * 0.46, -faceW * 0.05);
    ctx.lineTo(faceW * 0.16, faceW * 0.35);
    ctx.lineTo(-faceW * 0.16, faceW * 0.35);
    ctx.closePath();
    ctx.fill();
    // Silver zipper
    ctx.strokeStyle = '#a1a1aa';
    ctx.lineWidth = Math.max(3, faceW * 0.035);
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(faceW * 0.12, faceW * 0.35);
    ctx.lineTo(faceW * 0.12, bodyH);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (outfit === 'goldchain') {
    const grad = ctx.createLinearGradient(-faceW * 0.5, 0, faceW * 0.5, faceW * 0.7);
    grad.addColorStop(0, '#f59e0b');
    grad.addColorStop(0.5, '#fef08a');
    grad.addColorStop(1, '#d97706');
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(9, faceW * 0.12);
    ctx.setLineDash([faceW * 0.13, faceW * 0.03]);
    ctx.beginPath();
    ctx.moveTo(-faceW * 0.48, faceW * 0.02);
    ctx.quadraticCurveTo(0, faceW * 0.95, faceW * 0.48, faceW * 0.02);
    ctx.stroke();
    ctx.setLineDash([]);
    // Animated diamond shine
    const shine = 0.5 + 0.5 * Math.sin(timeSec * 5);
    ctx.fillStyle = `rgba(255,255,255,${(0.4 + 0.6 * shine).toFixed(2)})`;
    ctx.font = `${Math.round(faceW * 0.34)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✦', 0, faceW * 0.55);
  } else if (outfit === 'scarf') {
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.roundRect(-faceW * 0.62, faceW * 0.02, faceW * 1.24, faceW * 0.38, faceW * 0.16);
    ctx.fill();
    ctx.fillStyle = '#b91c1c';
    ctx.beginPath();
    ctx.roundRect(-faceW * 0.46, faceW * 0.25, faceW * 0.26, faceW * 0.9, faceW * 0.08);
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-faceW * 0.46, faceW * 0.95, faceW * 0.26, faceW * 0.07);
    ctx.fillRect(-faceW * 0.46, faceW * 1.06, faceW * 0.26, faceW * 0.06);
  }

  ctx.restore();
}

export function drawARLensOnFace(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark[],
  blendshapes: Array<{ categoryName: string; score: number }> | undefined,
  w: number,
  h: number,
  mirror: boolean,
  lens: ARLensId,
  timeSec: number,
) {
  if (lens === 'none') return;

  const pLeftEye = pt(landmarks[33], w, h, mirror);
  const pRightEye = pt(landmarks[263], w, h, mirror);
  const pForehead = pt(landmarks[10], w, h, mirror);
  const pNose = pt(landmarks[1], w, h, mirror);
  const pUpperLip = pt(landmarks[13], w, h, mirror);
  const pLowerLip = pt(landmarks[14], w, h, mirror);
  const pLeftCheek = pt(landmarks[50], w, h, mirror);
  const pRightCheek = pt(landmarks[280], w, h, mirror);
  const pLeftJaw = pt(landmarks[234], w, h, mirror);
  const pRightJaw = pt(landmarks[454], w, h, mirror);

  // Ensure upright orientation from left-most eye to right-most eye
  const eyeA = pLeftEye.x < pRightEye.x ? pLeftEye : pRightEye;
  const eyeB = pLeftEye.x < pRightEye.x ? pRightEye : pLeftEye;
  const eyeCenter = { x: (eyeA.x + eyeB.x) / 2, y: (eyeA.y + eyeB.y) / 2 };
  const angle = Math.atan2(eyeB.y - eyeA.y, eyeB.x - eyeA.x);
  const eyeDist = Math.hypot(eyeB.x - eyeA.x, eyeB.y - eyeA.y);
  const faceW = Math.hypot(pRightJaw.x - pLeftJaw.x, pRightJaw.y - pLeftJaw.y);
  const mouthCenter = { x: (pUpperLip.x + pLowerLip.x) / 2, y: (pUpperLip.y + pLowerLip.y) / 2 };
  const jawOpen = getBlendshape(blendshapes, 'jawOpen');
  const mouthOpen = jawOpen > 0.2 || Math.hypot(pLowerLip.x - pUpperLip.x, pLowerLip.y - pUpperLip.y) > faceW * 0.14;
  const smileScore = (getBlendshape(blendshapes, 'mouthSmileLeft') + getBlendshape(blendshapes, 'mouthSmileRight')) / 2;

  const drawEmoji = (emoji: string, x: number, y: number, size: number, rot = angle) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.font = `${Math.round(size)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 0, 0);
    ctx.restore();
  };

  if (lens === 'dog') {
    // Floppy brown ears on sides of forehead
    ctx.save();
    ctx.translate(pForehead.x, pForehead.y - faceW * 0.05);
    ctx.rotate(angle);
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    ctx.ellipse(-faceW * 0.44, faceW * 0.06, faceW * 0.16, faceW * 0.34, 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(faceW * 0.44, faceW * 0.06, faceW * 0.16, faceW * 0.34, -0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.ellipse(-faceW * 0.44, faceW * 0.08, faceW * 0.1, faceW * 0.23, 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(faceW * 0.44, faceW * 0.08, faceW * 0.1, faceW * 0.23, -0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Brown nose
    ctx.save();
    ctx.translate(pNose.x, pNose.y);
    ctx.rotate(angle);
    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.ellipse(0, 0, faceW * 0.13, faceW * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(-faceW * 0.04, -faceW * 0.025, faceW * 0.035, faceW * 0.02, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Pink tongue when mouth opens!
    if (mouthOpen) {
      const bounce = Math.sin(timeSec * 12) * faceW * 0.02;
      ctx.save();
      ctx.translate(mouthCenter.x, mouthCenter.y + faceW * 0.14 + bounce);
      ctx.rotate(angle);
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.ellipse(0, 0, faceW * 0.13, faceW * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#be123c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -faceW * 0.12);
      ctx.lineTo(0, faceW * 0.16);
      ctx.stroke();
      ctx.restore();
    }
  } else if (lens === 'bunny') {
    ctx.save();
    ctx.translate(pForehead.x, pForehead.y - faceW * 0.14);
    ctx.rotate(angle);
    for (const side of [-1, 1]) {
      const wag = Math.sin(timeSec * 3.5 + side) * 0.06;
      ctx.save();
      ctx.translate(side * faceW * 0.24, -faceW * 0.22);
      ctx.rotate(side * 0.18 + wag);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0, -faceW * 0.18, faceW * 0.11, faceW * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fda4af';
      ctx.beginPath();
      ctx.ellipse(0, -faceW * 0.16, faceW * 0.06, faceW * 0.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    // Rosy cheeks & pink nose
    ctx.fillStyle = 'rgba(251, 113, 133, 0.35)';
    ctx.beginPath();
    ctx.arc(pLeftCheek.x, pLeftCheek.y, faceW * 0.13, 0, Math.PI * 2);
    ctx.arc(pRightCheek.x, pRightCheek.y, faceW * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(pNose.x, pNose.y, faceW * 0.06, 0, Math.PI * 2);
    ctx.fill();
  } else if (lens === 'cat') {
    ctx.save();
    ctx.translate(pForehead.x, pForehead.y - faceW * 0.06);
    ctx.rotate(angle);
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#18181b';
      ctx.beginPath();
      ctx.moveTo(side * faceW * 0.14, 0);
      ctx.lineTo(side * faceW * 0.42, -faceW * 0.44);
      ctx.lineTo(side * faceW * 0.48, faceW * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.moveTo(side * faceW * 0.2, 0);
      ctx.lineTo(side * faceW * 0.38, -faceW * 0.3);
      ctx.lineTo(side * faceW * 0.41, faceW * 0.02);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Whiskers
    ctx.save();
    ctx.translate(pNose.x, pNose.y);
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = Math.max(2, faceW * 0.015);
    for (const side of [-1, 1]) {
      for (const dy of [-0.05, 0.02, 0.09]) {
        ctx.beginPath();
        ctx.moveTo(side * faceW * 0.16, faceW * dy);
        ctx.lineTo(side * faceW * 0.46, faceW * (dy + dy * 0.6));
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.moveTo(0, faceW * 0.04);
    ctx.lineTo(-faceW * 0.05, -faceW * 0.02);
    ctx.lineTo(faceW * 0.05, -faceW * 0.02);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (lens === 'shades') {
    ctx.save();
    ctx.translate(eyeCenter.x, eyeCenter.y);
    ctx.rotate(angle);
    const lensW = eyeDist * 0.56;
    const lensH = eyeDist * 0.38;
    // Frame bar
    ctx.fillStyle = '#09090b';
    ctx.fillRect(-eyeDist * 0.65, -lensH * 0.45, eyeDist * 1.3, lensH * 0.16);
    for (const side of [-1, 1]) {
      const cx = side * eyeDist * 0.34;
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.roundRect(cx - lensW / 2, -lensH / 2, lensW, lensH, [6, 6, 18, 18]);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = Math.max(2.5, faceW * 0.02);
      ctx.stroke();
      // Glare streak
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.beginPath();
      ctx.moveTo(cx - lensW * 0.25, -lensH * 0.35);
      ctx.lineTo(cx - lensW * 0.05, -lensH * 0.35);
      ctx.lineTo(cx - lensW * 0.28, lensH * 0.25);
      ctx.lineTo(cx - lensW * 0.42, lensH * 0.25);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else if (lens === 'hearts') {
    const pulse = 1 + Math.sin(timeSec * 8) * 0.14;
    drawEmoji('❤️', eyeA.x, eyeA.y, eyeDist * 0.52 * pulse);
    drawEmoji('❤️', eyeB.x, eyeB.y, eyeDist * 0.52 * pulse);
    if (smileScore > 0.35) {
      drawEmoji('💕', pLeftCheek.x - faceW * 0.12, pLeftCheek.y - faceW * 0.1, faceW * 0.22);
      drawEmoji('💕', pRightCheek.x + faceW * 0.12, pRightCheek.y - faceW * 0.1, faceW * 0.22);
    }
  } else if (lens === 'crown') {
    drawEmoji('👑', pForehead.x, pForehead.y - faceW * 0.28, faceW * 0.72);
    const sparkle = Math.sin(timeSec * 6) > 0 ? '✨' : '⭐';
    drawEmoji(sparkle, pForehead.x - faceW * 0.42, pForehead.y - faceW * 0.46, faceW * 0.2);
    drawEmoji(sparkle, pForehead.x + faceW * 0.42, pForehead.y - faceW * 0.46, faceW * 0.2);
  } else if (lens === 'gradcap') {
    drawEmoji('🎓', pForehead.x, pForehead.y - faceW * 0.25, faceW * 0.92);
  } else if (lens === 'party') {
    drawEmoji('🎉', pForehead.x, pForehead.y - faceW * 0.28, faceW * 0.65);
    // Falling animated confetti
    for (let i = 0; i < 12; i++) {
      const cx = ((i * 97 + timeSec * 30 * (i % 2 ? 1 : -1)) % w + w) % w;
      const cy = ((i * 63 + timeSec * (85 + i * 7)) % h);
      ctx.fillStyle = ['#f43f5e', '#fbbf24', '#10b981', '#3b82f6', '#a855f7'][i % 5];
      ctx.fillRect(cx, cy, 7, 11);
    }
  } else if (lens === 'cowboy') {
    drawEmoji('🤠', pForehead.x, pForehead.y - faceW * 0.15, faceW * 1.05);
  } else if (lens === 'halo') {
    const bob = Math.sin(timeSec * 4) * faceW * 0.03;
    ctx.save();
    ctx.translate(pForehead.x, pForehead.y - faceW * 0.44 + bob);
    ctx.rotate(angle);
    ctx.shadowColor = '#fde047';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(6, faceW * 0.065);
    ctx.beginPath();
    ctx.ellipse(0, 0, faceW * 0.36, faceW * 0.1, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else if (lens === 'mustache') {
    const stacheY = (pNose.y + pUpperLip.y) / 2;
    ctx.save();
    ctx.translate(pNose.x, stacheY);
    ctx.rotate(angle);
    ctx.fillStyle = '#18181b';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, -faceW * 0.03);
      ctx.bezierCurveTo(
        side * faceW * 0.18,
        -faceW * 0.12,
        side * faceW * 0.34,
        faceW * 0.08,
        side * faceW * 0.38,
        -faceW * 0.04,
      );
      ctx.bezierCurveTo(
        side * faceW * 0.32,
        faceW * 0.14,
        side * faceW * 0.12,
        faceW * 0.08,
        0,
        faceW * 0.04,
      );
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else if (lens === 'rainbow') {
    if (mouthOpen) {
      const colors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'];
      ctx.save();
      ctx.translate(mouthCenter.x, mouthCenter.y);
      ctx.rotate(angle);
      const streamW = faceW * 0.38;
      const streamH = h * 0.55;
      const bandW = streamW / colors.length;
      colors.forEach((c, idx) => {
        ctx.fillStyle = c;
        const wobble = Math.sin(timeSec * 14 + idx) * 6;
        ctx.beginPath();
        ctx.moveTo(-streamW / 2 + idx * bandW, 0);
        ctx.lineTo(-streamW / 2 + (idx + 1) * bandW, 0);
        ctx.lineTo(-streamW / 2 + (idx + 1) * bandW + wobble, streamH);
        ctx.lineTo(-streamW / 2 + idx * bandW + wobble, streamH);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();
    }
  } else if (lens === 'fire') {
    if (mouthOpen) {
      ctx.save();
      ctx.translate(mouthCenter.x, mouthCenter.y);
      ctx.rotate(angle);
      for (let i = 0; i < 9; i++) {
        const phase = (timeSec * 5 + i * 0.18) % 1;
        const size = faceW * (0.28 + phase * 0.55);
        const spread = (i - 4) * faceW * 0.06 * phase;
        ctx.globalAlpha = 1 - phase;
        drawEmoji(i % 2 === 0 ? '🔥' : '💥', spread, phase * h * 0.42, size, 0);
      }
      ctx.restore();
    }
  } else if (lens === 'butterfly') {
    for (let i = 0; i < 3; i++) {
      const orbit = timeSec * 1.8 + (i * Math.PI * 2) / 3;
      const bx = pForehead.x + Math.cos(orbit) * faceW * 0.46;
      const by = pForehead.y - faceW * 0.22 + Math.sin(orbit * 2) * faceW * 0.1;
      drawEmoji('🦋', bx, by, faceW * 0.28, 0);
    }
    ctx.fillStyle = 'rgba(244, 114, 182, 0.28)';
    ctx.beginPath();
    ctx.arc(pLeftCheek.x, pLeftCheek.y, faceW * 0.14, 0, Math.PI * 2);
    ctx.arc(pRightCheek.x, pRightCheek.y, faceW * 0.14, 0, Math.PI * 2);
    ctx.fill();
  } else if (lens === 'blush') {
    ctx.fillStyle = 'rgba(251, 113, 133, 0.36)';
    ctx.beginPath();
    ctx.ellipse(pLeftCheek.x, pLeftCheek.y, faceW * 0.16, faceW * 0.1, angle, 0, Math.PI * 2);
    ctx.ellipse(pRightCheek.x, pRightCheek.y, faceW * 0.16, faceW * 0.1, angle, 0, Math.PI * 2);
    ctx.fill();
    drawEmoji('✨', pLeftCheek.x - faceW * 0.08, pLeftCheek.y - faceW * 0.08, faceW * 0.18, 0);
    drawEmoji('✨', pRightCheek.x + faceW * 0.08, pRightCheek.y - faceW * 0.08, faceW * 0.18, 0);
    if (smileScore > 0.3) {
      drawEmoji('💖', pForehead.x, pForehead.y - faceW * 0.28, faceW * 0.28, 0);
    }
  }
}

export function drawFrameOnCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  frame: 'none' | 'afnan' | 'gold' | 'polaroid' | 'timestamp',
) {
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
    ctx.font = `600 ${Math.round(w * 0.034)}px monospace`;
    const pad = w * 0.035;
    const tw = ctx.measureText(nowStr).width;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(w - tw - pad * 2, h - h * 0.085, tw + pad * 1.3, h * 0.055);
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'right';
    ctx.fillText(nowStr, w - pad * 1.35, h - h * 0.048);
  }
}
