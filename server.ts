import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import JSZip from 'jszip';
import { z } from 'zod';
import {
  ADMIN_USERNAME,
  ADMIN_UID,
  initStoreBackend,
  getDatabaseStatus,
  ensureSeededDefaults,
  ensureAdminUserInSupabase,
  isEnvAdminPasswordSet,
  isAdminClaimed,
  normalizeUsername,
  hashPassword,
  verifyPasswordHash,
  verifyPlainSecretTimingSafe,
  readCredentials,
  writeCredentials,
  findCredentialByUsername,
  findCredentialLive,
  createSession,
  createSessionAsync,
  verifySessionHeader,
  verifySessionHeaderLive,
  revokeSessionHeader,
  revokeSessionsForUser,
  splitDocPath,
  isValidCollectionPath,
  getDocData,
  setDocData,
  updateDocData,
  deleteDocData,
  newDocId,
  runCollectionQuery,
  canReadDoc,
  canListCollection,
  canWriteDoc,
  exportStoreSnapshot,
  restoreStoreSnapshot,
  type SessionRecord,
  type QueryFilter,
  type QueryOrder,
} from './server/authStore.ts';
import {
  isImageKitConfigured,
  getImageKitConfigStatus,
  uploadToImageKit,
  deleteFromImageKit,
  isAllowedImageKitUrl,
} from './server/imagekit.ts';
import {
  isSupabaseConfigured,
  getSupabaseConfigStatus,
  supabaseCheckTables,
  supabaseCheckStorageTables,
  supabaseFetchUsers,
  supabaseUpsertUser,
  supabaseRecordUserLoginSuccess,
  supabaseDeleteUser,
  supabaseRecordLoginLog,
  supabaseFetchLoginLogs,
  supabaseUpsertMediaFile,
  supabasePatchMediaFile,
  supabaseDeleteMediaFile,
  supabaseFetchMediaFiles,
  supabaseInsertBackup,
  supabaseFetchBackups,
  supabaseFetchBackupById,
  type SupabaseLoginLogRow,
} from './server/supabaseDb.ts';
import {
  isTursoConfigured,
  ensureTursoMediaSchema,
  saveMediaToTurso,
  getMediaMetaFromTurso,
  getMediaBufferFromTurso,
  updateMediaVisibilityInTurso,
  deleteMediaFromTurso,
  getTursoMediaStats,
} from './server/tursoDb.ts';

const IS_VERCEL = Boolean(process.env.VERCEL);
const PORT = Number(process.env.PORT) || 3000;
const WORKSPACE_ROOT = process.cwd();
const ASSETS_IMAGES_DIR = path.resolve(WORKSPACE_ROOT, 'src', 'assets', 'images');
const UPLOADS_DIR = IS_VERCEL
  ? path.resolve('/tmp', 'tourmate-uploads')
  : path.resolve(WORKSPACE_ROOT, 'uploads');
const UPLOAD_INDEX_FILE = path.resolve(UPLOADS_DIR, '.index.json');

try {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
} catch {
  // Ignore on read-only serverless runtimes; Turso stores uploaded binary media
}

// Initialize server-side Gemini client
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface UploadRecord {
  fileId: string;
  storedName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  uploaderId: string;
  isPublic: boolean;
  uploadedAt: string;
}

function readUploadIndex(): Record<string, UploadRecord> {
  try {
    if (!fs.existsSync(UPLOAD_INDEX_FILE)) return {};
    return JSON.parse(fs.readFileSync(UPLOAD_INDEX_FILE, 'utf8')) as Record<string, UploadRecord>;
  } catch {
    return {};
  }
}

function writeUploadIndex(index: Record<string, UploadRecord>): void {
  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    fs.writeFileSync(UPLOAD_INDEX_FILE, JSON.stringify(index, null, 2), 'utf8');
  } catch {
    // Ignore on read-only serverless runtimes
  }
}

interface AuthedRequest extends Request {
  user?: SessionRecord;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const sess = await verifySessionHeaderLive(req.headers.authorization);
    if (!sess) {
      res.status(401).json({ error: 'Please sign in with your username and password.' });
      return;
    }
    req.user = sess;
    next();
  } catch {
    res.status(401).json({ error: 'Please sign in with your username and password.' });
  }
}

// Simple in-memory rate limiter for auth endpoints (anti brute-force)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxAttempts = 15, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxAttempts) return false;
  entry.count += 1;
  return true;
}

const ALLOWED_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'svg',
  'mp4', 'mov', 'webm', 'mkv', 'avi',
  'pdf', 'doc', 'docx', 'txt', 'rtf',
  'xls', 'xlsx', 'csv',
  'ppt', 'pptx',
  'mp3', 'wav', 'm4a', 'aac', 'ogg',
  'zip', 'rar', '7z',
]);

function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._\- ]/g, '_').trim();
  return base.slice(0, 140) || 'file';
}

function getExtension(name: string): string {
  const parts = name.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function isSafeResolvedPath(targetPath: string, baseDir: string): boolean {
  const resolved = path.resolve(targetPath);
  const resolvedBase = path.resolve(baseDir);
  return resolved.startsWith(resolvedBase + path.sep);
}

function scanFileBuffer(buffer: Buffer, originalName: string, ext: string): { ok: boolean; reason?: string } {
  const lower = originalName.toLowerCase();
  const dangerous = ['.php', '.exe', '.sh', '.bat', '.cmd', '.ps1', '.vbs', '.js', '.mjs', '.dll', '.scr', '.jar'];
  for (const bad of dangerous) {
    if (lower.includes(bad + '.') || lower.endsWith(bad)) {
      return { ok: false, reason: 'Potentially executable file name blocked by security scanner.' };
    }
  }
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    return { ok: false, reason: 'Windows executable header blocked.' };
  }
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return { ok: false, reason: 'Linux executable header blocked.' };
  }
  if (ext === 'svg') {
    const text = buffer.toString('utf8').toLowerCase();
    if (text.includes('<script') || text.includes('javascript:') || /\bon[a-z]+\s*=/.test(text) || text.includes('<foreignobject')) {
      return { ok: false, reason: 'SVG contains active scripts and was blocked.' };
    }
  }
  return { ok: true };
}

const BUNDLED_SHOWCASE_MEDIA = [
  {
    id: 'wayanad-sunrise',
    filename: 'wayanad_hero_splash_1797785514129.jpg',
    title: 'Wayanad Misty Sunrise',
    location: 'Lakkidi Viewpoint, Wayanad',
    caption: 'Golden hour over the emerald tea plantations and misty hills of Wayanad.',
    isPublic: true,
    tags: ['sunrise', 'tea-gardens', 'landscape'],
  },
  {
    id: 'soochipara-falls',
    filename: 'wayanad_soochipara_falls_1797785515123.jpg',
    title: 'Soochipara Waterfalls',
    location: 'Vellarimala, Wayanad',
    caption: 'Three-tiered cascade surrounded by dense emerald rainforest.',
    isPublic: true,
    tags: ['waterfall', 'nature', 'day-1'],
  },
  {
    id: 'banasura-dam',
    filename: 'wayanad_banasura_dam_1797785514071.jpg',
    title: 'Banasura Sagar Reservoir',
    location: 'Padinjarathara, Wayanad',
    caption: 'Forested island reflections beneath the towering Western Ghats at dusk.',
    isPublic: true,
    tags: ['dam', 'sunset', 'boating'],
  },
  {
    id: 'edakkal-ridge',
    filename: 'wayanad_edakkal_caves_1797785514785.jpg',
    title: 'Edakkal Ridge Overlook',
    location: 'Ambukuthi Hills, Wayanad',
    caption: 'Sweeping valley vista from the historic granite boulder trail.',
    isPublic: true,
    tags: ['trek', 'viewpoint', 'day-2'],
  },
  {
    id: 'chembra-heart-lake',
    filename: 'wayanad_chembra_peak_1797785515613.jpg',
    title: 'Chembra Heart Lake',
    location: 'Chembra Peak, Wayanad',
    caption: 'Iconic heart-shaped mountain tarn cradled in misty green meadows.',
    isPublic: true,
    tags: ['chembra', 'lake', 'trek'],
  },
  {
    id: 'friends-waterfall',
    filename: 'wayanad_friends_group_1797785515433.jpg',
    title: 'Squad at the Falls',
    location: 'Meenmutty Trail, Wayanad',
    caption: 'Best moments together in front of the cascading Wayanad mist.',
    isPublic: true,
    tags: ['group', 'friends', 'memories'],
  },
];

let weatherCache: { expiresAt: number; payload: Record<string, unknown> } | null = null;

function getUserPayload(uid: string) {
  const profile = getDocData(`users/${uid}`);
  const privateInfo = getDocData(`users/${uid}/private/info`) || {
    uid,
    email: '',
    phone: '',
    birthday: '',
    emergencyContact: '',
    updatedAt: new Date().toISOString(),
  };
  return { profile, privateInfo };
}

async function buildExpressApp(withWebSockets: boolean): Promise<{
  app: express.Express;
  server: http.Server | null;
  wss: WebSocketServer | null;
}> {
  await initStoreBackend();
  ensureSeededDefaults();
  if (isTursoConfigured()) {
    ensureTursoMediaSchema(true)
      .then((tursoMedia) => {
        if (tursoMedia.ready) {
          console.log(`Turso media storage ready (tables: ${tursoMedia.tables.join(', ')}).`);
        } else {
          console.warn(`Turso media schema warning: ${tursoMedia.error || 'unknown error'}`);
        }
      })
      .catch((err) => {
        console.warn('Turso media schema init error:', err instanceof Error ? err.message : String(err));
      });
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '40mb' }));

  const server = withWebSockets ? http.createServer(app) : null;
  const wss = server ? new WebSocketServer({ server, path: '/ws' }) : null;

  interface WsClientMeta {
    ws: WebSocket;
    uid: string;
    name: string;
    photoURL?: string;
    verified: boolean;
  }
  const clients = new Map<string, Set<WsClientMeta>>();
  const socketMeta = new WeakMap<WebSocket, WsClientMeta>();

  function broadcastAll(payload: Record<string, unknown>, excludeWs?: WebSocket) {
    if (!wss) return;
    const raw = JSON.stringify(payload);
    wss.clients.forEach((client) => {
      if (client.readyState === 1 && client !== excludeWs) {
        if (socketMeta.get(client)?.verified) {
          client.send(raw);
        }
      }
    });
  }

  function broadcastDbChange(paths: string[]) {
    const uniqueCols = Array.from(
      new Set(
        paths.map((p) => {
          const parts = p.replace(/^\/+|\/+$/g, '').split('/');
          return parts.length >= 2 && parts.length % 2 === 0 ? parts.slice(0, -1).join('/') : p;
        }),
      ),
    );
    broadcastAll({ type: 'db_change', paths, collections: uniqueCols });
  }

  function broadcastPresence() {
    broadcastAll({ type: 'presence', onlineUids: Array.from(clients.keys()) });
  }

  // Helper: record login event in Supabase login_logs (when configured) and local loginLogs store
  function recordLoginAudit(req: Request, entry: {
    uid?: string | null;
    username: string;
    displayName: string;
    role: string;
    status: 'success' | 'failed' | 'blocked';
    reason?: string;
  }) {
    const now = new Date().toISOString();
    const row: SupabaseLoginLogRow = {
      uid: entry.uid || null,
      username: entry.username,
      display_name: entry.displayName,
      role: entry.role,
      status: entry.status,
      reason: entry.reason || '',
      ip_address: String(req.ip || req.headers['x-forwarded-for'] || '').slice(0, 80),
      user_agent: String(req.headers['user-agent'] || '').slice(0, 200),
      logged_in_at: now,
    };
    const logId = newDocId();
    setDocData(`loginLogs/${logId}`, { id: logId, ...row });
    if (isSupabaseConfigured() && getDatabaseStatus().supabaseReady) {
      (async () => {
        if (entry.uid === ADMIN_UID) {
          await ensureAdminUserInSupabase();
        }
        await supabaseRecordLoginLog(row);
        if (entry.status === 'success' && entry.uid) {
          await supabaseRecordUserLoginSuccess(entry.uid, now).catch(() => {});
        }
      })().catch((err) => {
        console.error('Supabase login log sync failed:', err instanceof Error ? err.message : String(err));
      });
    }
  }

  function syncCredToSupabase(uid: string, phone = '') {
    if (!isSupabaseConfigured() || !getDatabaseStatus().supabaseReady) return;
    const cred = readCredentials()[uid];
    if (!cred) return;
    const profile = getDocData(`users/${uid}`);
    supabaseUpsertUser({
      uid: cred.uid,
      username: cred.username,
      display_name: cred.displayName,
      role: cred.role,
      status: cred.status,
      password_salt: cred.passwordSalt,
      password_hash: cred.passwordHash,
      phone: String(phone || ''),
      bio: String(profile?.bio || ''),
      photo_url: String(profile?.photoURL || ''),
      created_at: cred.createdAt,
      updated_at: cred.updatedAt,
    }).catch((err) => {
      console.error('Supabase user sync failed:', err instanceof Error ? err.message : String(err));
    });
  }

  // Health check
  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      const [tursoMedia, sbStorage] = await Promise.all([
        isTursoConfigured()
          ? ensureTursoMediaSchema().catch(() => ({ ready: false, tables: [] as string[] }))
          : Promise.resolve({ ready: false, tables: [] as string[] }),
        isSupabaseConfigured()
          ? supabaseCheckStorageTables().catch(() => ({ mediaFilesTable: false, appBackupsTable: false }))
          : Promise.resolve({ mediaFilesTable: false, appBackupsTable: false }),
      ]);
      res.json({
        ok: true,
        service: 'tourmate-api',
        auth: 'supabase-app-users',
        database: getDatabaseStatus(),
        supabase: getSupabaseConfigStatus(),
        supabaseStorageTables: sbStorage,
        tursoMedia: { ready: tursoMedia.ready, tables: tursoMedia.tables },
        storage: getImageKitConfigStatus(),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Health check failed.' });
    }
  });

  // ---------------------------------------------------------
  // Username + Password Authentication Endpoints
  // ---------------------------------------------------------
  app.get('/api/auth/status', async (req: Request, res: Response) => {
    try {
      const sess = await verifySessionHeaderLive(req.headers.authorization);
      res.json({
        adminUsername: ADMIN_USERNAME,
        adminClaimed: isAdminClaimed(),
        envAdminConfigured: isEnvAdminPasswordSet(),
        database: getDatabaseStatus(),
        storage: getImageKitConfigStatus(),
        authenticated: Boolean(sess),
        ...(sess ? getUserPayload(sess.uid) : {}),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Status check failed.' });
    }
  });

  const setupAdminSchema = z.object({
    password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
    displayName: z.string().min(1).max(80).optional(),
  });

  // One-time Super Admin password claim (locks itself immediately once claimed or when ADMIN_PASSWORD env is set)
  app.post('/api/auth/setup-admin', async (req: Request, res: Response) => {
    if (isAdminClaimed()) {
      res.status(409).json({ error: 'Super Admin password is already set. Please login with username and password.' });
      return;
    }
    const parsed = setupAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password.' });
      return;
    }
    const now = new Date().toISOString();
    const { salt, hash } = hashPassword(parsed.data.password);
    const displayName = (parsed.data.displayName || 'Dilshad (Super Admin)').trim().slice(0, 80);
    const creds = readCredentials();
    creds[ADMIN_UID] = {
      uid: ADMIN_UID,
      username: ADMIN_USERNAME,
      displayName,
      role: 'super_admin',
      status: 'active',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      updatedAt: now,
    };
    writeCredentials(creds);
    ensureSeededDefaults();
    updateDocData(`users/${ADMIN_UID}`, { displayName, username: ADMIN_USERNAME, role: 'super_admin', status: 'active', updatedAt: now });
    syncCredToSupabase(ADMIN_UID);

    const token = await createSessionAsync({ uid: ADMIN_UID, username: ADMIN_USERNAME, displayName, role: 'super_admin' });
    recordLoginAudit(req, { uid: ADMIN_UID, username: ADMIN_USERNAME, displayName, role: 'super_admin', status: 'success', reason: 'Admin setup' });
    res.status(201).json({ token, ...getUserPayload(ADMIN_UID) });
  });

  const loginSchema = z.object({
    username: z.string().min(2).max(60),
    password: z.string().min(1).max(128),
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const ipKey = req.ip || 'local';
      if (!checkRateLimit(`login:${ipKey}`)) {
        res.status(429).json({ error: 'Too many login attempts. Please try again in a few minutes.' });
        return;
      }
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Enter both username and password.' });
        return;
      }
      const normUser = normalizeUsername(parsed.data.username);
      const pass = parsed.data.password;

      // 1. Check process.env.ADMIN_PASSWORD override first (always takes precedence for ADMIN_USERNAME)
      if (normUser === ADMIN_USERNAME && isEnvAdminPasswordSet()) {
        const ok = verifyPlainSecretTimingSafe(pass, process.env.ADMIN_PASSWORD!);
        if (!ok) {
          recordLoginAudit(req, { uid: ADMIN_UID, username: normUser, displayName: 'Super Admin', role: 'super_admin', status: 'failed', reason: 'Wrong password' });
          res.status(401).json({ error: 'Wrong username or password.' });
          return;
        }
        ensureSeededDefaults();
        const profile = getDocData(`users/${ADMIN_UID}`);
        const displayName = String(profile?.displayName || 'Dilshad (Super Admin)');
        const token = await createSessionAsync({ uid: ADMIN_UID, username: ADMIN_USERNAME, displayName, role: 'super_admin' });
        recordLoginAudit(req, { uid: ADMIN_UID, username: ADMIN_USERNAME, displayName, role: 'super_admin', status: 'success' });
        res.json({ token, authSource: 'supabase', ...getUserPayload(ADMIN_UID) });
        return;
      }

      // 2. Verify live against Supabase app_users (falls back to cache if Supabase unreachable)
      const { cred, source } = await findCredentialLive(normUser);
      if (!cred || !verifyPasswordHash(pass, cred.passwordSalt, cred.passwordHash)) {
        recordLoginAudit(req, {
          uid: cred?.uid || null,
          username: normUser,
          displayName: cred?.displayName || normUser,
          role: cred?.role || 'unknown',
          status: 'failed',
          reason: cred ? 'Wrong password' : 'User not found',
        });
        res.status(401).json({ error: 'Wrong username or password.' });
        return;
      }
      if (cred.status === 'inactive') {
        recordLoginAudit(req, { uid: cred.uid, username: cred.username, displayName: cred.displayName, role: cred.role, status: 'blocked', reason: 'Deactivated' });
        res.status(403).json({ error: 'This account has been deactivated by the Super Admin.' });
        return;
      }
      const token = await createSessionAsync({
        uid: cred.uid,
        username: cred.username,
        displayName: cred.displayName,
        role: cred.role,
      });
      recordLoginAudit(req, { uid: cred.uid, username: cred.username, displayName: cred.displayName, role: cred.role, status: 'success' });
      res.json({ token, authSource: source, ...getUserPayload(cred.uid) });
    } catch (err) {
      console.error('Login handler error:', err instanceof Error ? err.message : String(err));
      res.status(500).json({ error: 'Login service temporarily unavailable. Please try again.' });
    }
  });

  const createUserSchema = z.object({
    displayName: z.string().min(2).max(80),
    username: z.string().min(3).max(40),
    password: z.string().min(6).max(128),
    phone: z.string().max(32).optional().default(''),
    role: z.enum(['member', 'super_admin']).optional().default('member'),
  });

  // Public self-signup is disabled — only Super Admin creates accounts from Admin Dashboard -> Users
  app.post('/api/auth/register', (_req: Request, res: Response) => {
    res.status(403).json({
      error: 'Public sign-up is disabled. Please ask the Super Admin to create your username & password.',
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    revokeSessionHeader(req.headers.authorization);
    res.json({ ok: true });
  });

  const changeCredsSchema = z.object({
    currentPassword: z.string().min(1).max(128),
    newUsername: z.string().min(3).max(40).optional(),
    newPassword: z.string().min(6).max(128).optional(),
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res: Response) => {
    const parsed = changeCredsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter your current password and a valid new password (min 6 chars).' });
      return;
    }
    const uid = req.user!.uid;
    const creds = readCredentials();
    const cred = creds[uid];
    if (uid === ADMIN_UID && isEnvAdminPasswordSet() && !cred) {
      res.status(400).json({ error: 'Admin password is managed by the ADMIN_PASSWORD secret in Settings -> Secrets.' });
      return;
    }
    if (!cred || !verifyPasswordHash(parsed.data.currentPassword, cred.passwordSalt, cred.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (parsed.data.newUsername) {
      const nextU = normalizeUsername(parsed.data.newUsername);
      const conflict = findCredentialByUsername(nextU);
      if (conflict && conflict.uid !== uid) {
        res.status(409).json({ error: 'That username is already taken.' });
        return;
      }
      cred.username = nextU;
      updateDocData(`users/${uid}`, { username: nextU, updatedAt: new Date().toISOString() });
    }
    if (parsed.data.newPassword) {
      const { salt, hash } = hashPassword(parsed.data.newPassword);
      cred.passwordSalt = salt;
      cred.passwordHash = hash;
    }
    cred.updatedAt = new Date().toISOString();
    writeCredentials(creds);
    syncCredToSupabase(uid);
    res.json({ ok: true, username: cred.username });
  });

  // Super Admin: create user account with username & password directly
  app.post('/api/admin/users', requireAuth, (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter name, username (min 3 chars), and password (min 6 chars).' });
      return;
    }
    const normUser = normalizeUsername(parsed.data.username);
    if (normUser.length < 3 || normUser === ADMIN_USERNAME || findCredentialByUsername(normUser)) {
      res.status(409).json({ error: 'Username already exists.' });
      return;
    }
    const now = new Date().toISOString();
    const uid = `usr_${newDocId()}`;
    const { salt, hash } = hashPassword(parsed.data.password);
    const displayName = parsed.data.displayName.trim().slice(0, 80);
    const role = parsed.data.role === 'super_admin' ? 'super_admin' : 'member';

    const creds = readCredentials();
    creds[uid] = {
      uid,
      username: normUser,
      displayName,
      role,
      status: 'active',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: now,
      updatedAt: now,
    };
    writeCredentials(creds);

    const profile = {
      uid,
      displayName,
      username: normUser,
      role,
      status: 'active',
      bio: role === 'super_admin' ? 'TourMate Admin' : 'TourMate Crew Member',
      photoURL: '',
      locationSharingEnabled: false,
      faceConsent: false,
      joinedAt: now,
      updatedAt: now,
    };
    setDocData(`users/${uid}`, profile);
    setDocData(`users/${uid}/private/info`, {
      uid,
      email: '',
      phone: parsed.data.phone.trim().slice(0, 32),
      birthday: '',
      emergencyContact: '',
      updatedAt: now,
    });
    setDocData(`groups/wayanad-main-group/members/${uid}`, {
      uid,
      displayName,
      role: role === 'super_admin' ? 'admin' : 'member',
      muted: false,
      joinedAt: now,
    });
    if (role === 'super_admin') {
      setDocData(`admins/${uid}`, { uid, username: normUser, grantedAt: now });
    }
    broadcastDbChange([`users/${uid}`, `groups/wayanad-main-group/members/${uid}`]);
    syncCredToSupabase(uid, parsed.data.phone.trim().slice(0, 32));
    res.status(201).json({ profile });
  });

  // Super Admin only: list usernames & password reset status (never returns hashes/salts or plaintext passwords)
  app.get('/api/admin/users/credentials', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    try {
      const dbStatus = getDatabaseStatus();
      const envAdminSet = isEnvAdminPasswordSet();
      if (isSupabaseConfigured() && dbStatus.supabaseReady) {
        const sbUsers = await supabaseFetchUsers();
        const users = sbUsers.map((u) => {
          const isEnvAdmin = u.username.toLowerCase() === ADMIN_USERNAME && envAdminSet;
          return {
            uid: u.uid,
            username: u.username,
            displayName: u.display_name || u.username,
            role: u.role || 'member',
            status: u.status || 'active',
            phone: u.phone || '',
            passwordSet: Boolean(u.password_hash) || isEnvAdmin,
            passwordSource: isEnvAdmin ? ('env' as const) : ('hashed' as const),
            createdAt: u.created_at,
            updatedAt: u.updated_at,
            lastLoginAt: u.last_login_at || undefined,
          };
        });
        res.json({ source: 'supabase', users });
        return;
      }

      const creds = readCredentials();
      const users = Object.values(creds).map((u) => {
        const isEnvAdmin = u.username.toLowerCase() === ADMIN_USERNAME && envAdminSet;
        const priv = getDocData(`users/${u.uid}/private/info`);
        return {
          uid: u.uid,
          username: u.username,
          displayName: u.displayName || u.username,
          role: u.role || 'member',
          status: u.status || 'active',
          phone: String(priv?.phone || ''),
          passwordSet: Boolean(u.passwordHash) || isEnvAdmin,
          passwordSource: isEnvAdmin ? ('env' as const) : ('hashed' as const),
          createdAt: u.createdAt,
          updatedAt: u.updatedAt,
        };
      });
      res.json({ source: 'cache', users });
    } catch (err) {
      console.error('Admin credentials list error:', err instanceof Error ? err.message : String(err));
      res.status(500).json({ error: 'Could not load user credentials.' });
    }
  });

  app.post('/api/admin/users/:uid/reset-password', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    const uid = String(req.params.uid || '');
    const pw = String((req.body as { password?: unknown })?.password || '');
    if (pw.length < 6 || pw.length > 128) {
      res.status(400).json({ error: 'New password must be 6 to 128 characters.' });
      return;
    }
    const creds = readCredentials();
    let target = creds[uid];
    let sbExisting: Awaited<ReturnType<typeof supabaseFetchUsers>>[number] | undefined;
    if (isSupabaseConfigured() && getDatabaseStatus().supabaseReady) {
      try {
        const sbUsers = await supabaseFetchUsers();
        sbExisting = sbUsers.find((u) => u.uid === uid);
        if (!target && sbExisting) {
          target = {
            uid: sbExisting.uid,
            username: sbExisting.username.toLowerCase(),
            displayName: sbExisting.display_name,
            role: sbExisting.role || 'member',
            status: sbExisting.status || 'active',
            passwordSalt: sbExisting.password_salt,
            passwordHash: sbExisting.password_hash,
            createdAt: sbExisting.created_at,
            updatedAt: sbExisting.updated_at,
          };
          creds[uid] = target;
        }
      } catch {
        // Fall through to local cache / 404 check
      }
    }
    if (!target) {
      res.status(404).json({ error: 'User credential not found.' });
      return;
    }
    if (target.username.toLowerCase() === ADMIN_USERNAME && isEnvAdminPasswordSet()) {
      res.status(400).json({ error: 'Primary Super Admin password is managed in server secrets (ADMIN_PASSWORD).' });
      return;
    }
    const { salt, hash } = hashPassword(pw);
    const now = new Date().toISOString();
    target.passwordSalt = salt;
    target.passwordHash = hash;
    target.updatedAt = now;
    creds[uid] = target;
    writeCredentials(creds);
    if (isSupabaseConfigured() && getDatabaseStatus().supabaseReady) {
      try {
        const profile = getDocData(`users/${uid}`);
        const priv = getDocData(`users/${uid}/private/info`);
        await supabaseUpsertUser({
          uid: target.uid,
          username: target.username,
          display_name: target.displayName,
          role: target.role,
          status: target.status,
          password_salt: target.passwordSalt,
          password_hash: target.passwordHash,
          phone: String(sbExisting?.phone || priv?.phone || ''),
          bio: String(sbExisting?.bio || profile?.bio || ''),
          photo_url: String(sbExisting?.photo_url || profile?.photoURL || ''),
          last_login_at: sbExisting?.last_login_at ?? undefined,
          login_count: sbExisting?.login_count ?? undefined,
          created_at: target.createdAt,
          updated_at: target.updatedAt,
        });
      } catch (err) {
        console.error('Supabase password reset sync failed:', err instanceof Error ? err.message : String(err));
        res.status(502).json({ error: 'Could not save new password to Supabase.' });
        return;
      }
    }
    revokeSessionsForUser(uid);
    res.json({ ok: true });
  });

  app.delete('/api/admin/users/:uid', requireAuth, (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    const uid = String(req.params.uid || '');
    if (!uid || uid === req.user!.uid || uid === ADMIN_UID) {
      res.status(400).json({ error: 'Cannot delete the primary Super Admin account.' });
      return;
    }
    const creds = readCredentials();
    if (creds[uid]) {
      delete creds[uid];
      writeCredentials(creds);
    }
    revokeSessionsForUser(uid);
    deleteDocData(`users/${uid}`);
    deleteDocData(`users/${uid}/private/info`);
    deleteDocData(`admins/${uid}`);
    deleteDocData(`groups/wayanad-main-group/members/${uid}`);
    if (isSupabaseConfigured()) {
      supabaseDeleteUser(uid).catch(() => {});
    }
    broadcastDbChange([`users/${uid}`, `groups/wayanad-main-group/members/${uid}`]);
    res.json({ ok: true });
  });

  // Super Admin: recent login logs (reads Supabase login_logs if configured & ready, else local loginLogs)
  app.get('/api/admin/login-logs', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    const dbStatus = getDatabaseStatus();
    const supabaseStatus = getSupabaseConfigStatus();
    if (dbStatus.supabaseReady) {
      try {
        const logs = await supabaseFetchLoginLogs(40);
        res.json({ source: 'supabase', supabase: supabaseStatus, logs });
        return;
      } catch (err) {
        console.error('Supabase fetch login-logs error:', err instanceof Error ? err.message : String(err));
      }
    }
    const localRows = runCollectionQuery('loginLogs', [], [{ field: 'logged_in_at', dir: 'desc' }], 40).map((r) => r.data);
    res.json({ source: 'local', supabase: supabaseStatus, logs: localRows });
  });

  // Super Admin: live Supabase & database connection diagnostics (no secrets exposed)
  app.get('/api/admin/database-status', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    const baseStatus = getDatabaseStatus();
    const supabaseCheck = baseStatus.supabaseConfigured ? await supabaseCheckTables() : null;
    res.json({
      ...baseStatus,
      supabaseCheck,
    });
  });

  // ---------------------------------------------------------
  // Authenticated Real-Time Document Store API (/api/db/*)
  // ---------------------------------------------------------
  app.post('/api/db/get', (req: Request, res: Response) => {
    const user = verifySessionHeader(req.headers.authorization);
    const docPath = String((req.body as { path?: unknown })?.path || '');
    if (!splitDocPath(docPath)) {
      res.status(400).json({ error: 'Invalid document path.' });
      return;
    }
    const data = getDocData(docPath);
    if (!canReadDoc(docPath, user, data)) {
      res.status(403).json({ error: 'Not authorized to read this document.' });
      return;
    }
    const parts = docPath.replace(/^\/+|\/+$/g, '').split('/');
    res.json({ exists: Boolean(data), id: parts[parts.length - 1], data });
  });

  const querySchema = z.object({
    path: z.string().min(1).max(300),
    filters: z
      .array(
        z.object({
          field: z.string().min(1).max(80),
          op: z.enum(['==', '!=', '<', '<=', '>', '>=', 'array-contains', 'in']),
          value: z.unknown(),
        }),
      )
      .max(10)
      .optional()
      .default([]),
    orders: z
      .array(z.object({ field: z.string().min(1).max(80), dir: z.enum(['asc', 'desc']) }))
      .max(5)
      .optional()
      .default([]),
    limitCount: z.number().int().min(1).max(1000).optional(),
  });

  app.post('/api/db/query', (req: Request, res: Response) => {
    const user = verifySessionHeader(req.headers.authorization);
    const parsed = querySchema.safeParse(req.body);
    if (!parsed.success || !isValidCollectionPath(parsed.data.path)) {
      res.status(400).json({ error: 'Invalid query request.' });
      return;
    }
    if (!canListCollection(parsed.data.path, user)) {
      res.status(403).json({ error: 'Not authorized to list this collection.' });
      return;
    }
    const rows = runCollectionQuery(
      parsed.data.path,
      parsed.data.filters as QueryFilter[],
      parsed.data.orders as QueryOrder[],
      parsed.data.limitCount,
    ).filter((row) => canReadDoc(`${parsed.data.path}/${row.id}`, user, row.data));
    res.json({ docs: rows });
  });

  app.post('/api/db/write', requireAuth, (req: AuthedRequest, res: Response) => {
    const body = req.body as {
      op?: string;
      path?: string;
      data?: Record<string, unknown>;
      merge?: boolean;
    };
    const op = body?.op;
    const targetPath = String(body?.path || '');
    const data = body?.data && typeof body.data === 'object' ? body.data : {};

    try {
      if (op === 'add') {
        if (!isValidCollectionPath(targetPath)) {
          res.status(400).json({ error: 'Invalid collection path.' });
          return;
        }
        const docId = newDocId();
        const fullPath = `${targetPath.replace(/^\/+|\/+$/g, '')}/${docId}`;
        if (!canWriteDoc(fullPath, 'create', req.user!, data)) {
          res.status(403).json({ error: 'Permission denied.' });
          return;
        }
        setDocData(fullPath, data, false);
        broadcastDbChange([fullPath]);
        res.status(201).json({ id: docId, path: fullPath });
        return;
      }

      if (!splitDocPath(targetPath)) {
        res.status(400).json({ error: 'Invalid document path.' });
        return;
      }

      if (op === 'set') {
        if (!canWriteDoc(targetPath, 'set', req.user!, data)) {
          res.status(403).json({ error: 'Permission denied.' });
          return;
        }
        setDocData(targetPath, data, Boolean(body.merge));
        broadcastDbChange([targetPath]);
        res.json({ ok: true });
        return;
      }

      if (op === 'update') {
        if (!canWriteDoc(targetPath, 'update', req.user!, data)) {
          res.status(403).json({ error: 'Permission denied.' });
          return;
        }
        updateDocData(targetPath, data);
        broadcastDbChange([targetPath]);
        res.json({ ok: true });
        return;
      }

      if (op === 'delete') {
        if (!canWriteDoc(targetPath, 'delete', req.user!)) {
          res.status(403).json({ error: 'Permission denied.' });
          return;
        }
        deleteDocData(targetPath);
        broadcastDbChange([targetPath]);
        res.json({ ok: true });
        return;
      }

      res.status(400).json({ error: 'Unsupported write operation.' });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Write failed.' });
    }
  });

  app.post('/api/db/batch', requireAuth, (req: AuthedRequest, res: Response) => {
    const ops = (req.body as { ops?: Array<{ op: 'set' | 'update' | 'delete'; path: string; data?: Record<string, unknown>; merge?: boolean }> })?.ops;
    if (!Array.isArray(ops) || ops.length === 0 || ops.length > 500) {
      res.status(400).json({ error: 'Invalid batch payload.' });
      return;
    }
    for (const item of ops) {
      if (!splitDocPath(String(item.path || ''))) {
        res.status(400).json({ error: 'Invalid document path in batch.' });
        return;
      }
      if (!canWriteDoc(item.path, item.op, req.user!, item.data)) {
        res.status(403).json({ error: 'Permission denied for one or more batch operations.' });
        return;
      }
    }
    const changed: string[] = [];
    for (const item of ops) {
      if (item.op === 'set') setDocData(item.path, item.data || {}, Boolean(item.merge));
      else if (item.op === 'update') updateDocData(item.path, item.data || {});
      else if (item.op === 'delete') deleteDocData(item.path);
      changed.push(item.path);
    }
    broadcastDbChange(changed);
    res.json({ ok: true, count: ops.length });
  });

  // ---------------------------------------------------------
  // Live Wayanad Weather
  // ---------------------------------------------------------
  app.get('/api/weather', async (_req: Request, res: Response) => {
    if (weatherCache && Date.now() < weatherCache.expiresAt) {
      res.json(weatherCache.payload);
      return;
    }
    try {
      const wUrl =
        'https://api.open-meteo.com/v1/forecast?latitude=11.6854&longitude=76.1320&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=Asia%2FKolkata';
      const resp = await fetch(wUrl);
      if (!resp.ok) throw new Error('Weather API failed');
      const data = (await resp.json()) as {
        current?: Record<string, number>;
        daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
      };
      const code = Number(data.current?.weather_code ?? 0);
      const condition =
        code === 0 ? 'Clear sky'
        : code <= 3 ? 'Partly cloudy'
        : code <= 48 ? 'Misty hills'
        : code <= 67 ? 'Light rain'
        : code <= 82 ? 'Showers'
        : 'Thunderstorm';
      const payload = {
        temperatureC: Math.round(Number(data.current?.temperature_2m ?? 24)),
        feelsLikeC: Math.round(Number(data.current?.apparent_temperature ?? 25)),
        humidity: Math.round(Number(data.current?.relative_humidity_2m ?? 72)),
        windKmh: Math.round(Number(data.current?.wind_speed_10m ?? 10)),
        condition,
        weatherCode: code,
        highC: Math.round(Number(data.daily?.temperature_2m_max?.[0] ?? 27)),
        lowC: Math.round(Number(data.daily?.temperature_2m_min?.[0] ?? 18)),
        updatedAt: new Date().toISOString(),
      };
      weatherCache = { expiresAt: Date.now() + 10 * 60 * 1000, payload };
      res.json(payload);
    } catch {
      res.status(503).json({ error: 'Unable to fetch live Wayanad weather right now.' });
    }
  });

  // ---------------------------------------------------------
  // Public Showcase & Universal File Uploads
  // ---------------------------------------------------------
  app.get('/api/media/showcase', (_req: Request, res: Response) => {
    const items = BUNDLED_SHOWCASE_MEDIA.map((m) => {
      const fp = path.resolve(ASSETS_IMAGES_DIR, m.filename);
      const sizeBytes = isSafeResolvedPath(fp, ASSETS_IMAGES_DIR) && fs.existsSync(fp) ? fs.statSync(fp).size : 0;
      return {
        ...m,
        url: `/src/assets/images/${m.filename}`,
        downloadUrl: `/api/media/showcase/${encodeURIComponent(m.id)}/download`,
        sizeBytes,
      };
    });
    res.json({ items });
  });

  app.get('/api/media/showcase/:id/download', (req: Request, res: Response) => {
    const found = BUNDLED_SHOWCASE_MEDIA.find((m) => m.id === req.params.id);
    if (!found) {
      res.status(404).json({ error: 'Showcase media not found.' });
      return;
    }
    const fp = path.resolve(ASSETS_IMAGES_DIR, found.filename);
    if (!isSafeResolvedPath(fp, ASSETS_IMAGES_DIR) || !fs.existsSync(fp)) {
      res.status(404).json({ error: 'Asset file missing.' });
      return;
    }
    res.download(fp, `${sanitizeFileName(found.title)}.jpg`);
  });

  const uploadSchema = z.object({
    originalName: z.string().min(1).max(200),
    mimeType: z.string().min(1).max(120).optional().default('application/octet-stream'),
    base64Data: z.string().min(1),
    isPublic: z.boolean().optional().default(true),
    maxSizeMb: z.number().min(1).max(50).optional().default(25),
    driveContext: z
      .enum([
        'gallery',
        'gallery_group',
        'gallery_individual',
        'group_chat',
        'personal_chat',
        'profile_photo',
        'tour_info',
        'report',
        'document',
        'auto',
      ])
      .optional()
      .default('auto'),
    conversationId: z.string().max(120).optional(),
    groupId: z.string().max(120).optional(),
  });

  app.post('/api/media/upload', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = uploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload payload.' });
      return;
    }
    const cleanName = sanitizeFileName(parsed.data.originalName);
    const ext = getExtension(cleanName);
    if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
      res.status(400).json({ error: `Unsupported file type ".${ext || 'unknown'}".` });
      return;
    }
    const raw = parsed.data.base64Data;
    const commaIdx = raw.indexOf(',');
    const pureB64 = commaIdx !== -1 && raw.startsWith('data:') ? raw.slice(commaIdx + 1) : raw;
    const buffer = Buffer.from(pureB64, 'base64');
    if (buffer.length === 0) {
      res.status(400).json({ error: 'Uploaded file is empty.' });
      return;
    }
    if (buffer.length > parsed.data.maxSizeMb * 1024 * 1024) {
      res.status(413).json({ error: `File exceeds the ${parsed.data.maxSizeMb} MB limit.` });
      return;
    }
    const scan = scanFileBuffer(buffer, cleanName, ext);
    if (!scan.ok) {
      res.status(400).json({ error: scan.reason });
      return;
    }

    // PRIMARY: Save actual binary image/video/voice/document bytes in Turso Cloud DB
    if (isTursoConfigured()) {
      try {
        const { meta, deduplicated } = await saveMediaToTurso({
          buffer,
          originalName: cleanName,
          mimeType: parsed.data.mimeType,
          context: parsed.data.driveContext || 'gallery',
          conversationId: parsed.data.conversationId || '',
          groupId: parsed.data.groupId || '',
          uploaderId: req.user!.uid,
          uploaderName: req.user!.displayName,
          isPublic: parsed.data.isPublic,
        });
        const url = `/api/media/${meta.fileId}`;
        const sbRow = {
          file_id: meta.fileId,
          storage_provider: 'turso',
          url,
          original_name: meta.originalName,
          mime_type: meta.mimeType,
          size_bytes: meta.sizeBytes,
          sha256: meta.sha256,
          context: meta.context,
          conversation_id: meta.conversationId,
          group_id: meta.groupId,
          uploader_id: meta.uploaderId,
          uploader_name: meta.uploaderName,
          is_public: meta.isPublic,
          is_deleted: false,
          created_at: meta.createdAt,
          updated_at: meta.updatedAt,
        };
        // Save metadata in Supabase media_files table (and mirror in app_documents for graceful upgrade)
        supabaseUpsertMediaFile(sbRow).catch(() => {});
        setDocData(`mediaFiles/${meta.fileId}`, {
          fileId: meta.fileId,
          storageProvider: 'turso',
          url,
          originalName: meta.originalName,
          mimeType: meta.mimeType,
          sizeBytes: meta.sizeBytes,
          sha256: meta.sha256,
          context: meta.context,
          conversationId: meta.conversationId,
          groupId: meta.groupId,
          uploaderId: meta.uploaderId,
          uploaderName: meta.uploaderName,
          isPublic: meta.isPublic,
          createdAt: meta.createdAt,
          updatedAt: meta.updatedAt,
        });
        res.status(deduplicated ? 200 : 201).json({
          fileId: meta.fileId,
          url,
          hdUrl: url,
          thumbnailUrl: url,
          originalName: cleanName,
          mimeType: meta.mimeType,
          sizeBytes: meta.sizeBytes,
          isPublic: meta.isPublic,
          storageProvider: 'turso',
          deduplicated,
        });
        return;
      } catch (err) {
        console.error('Turso media upload error:', err instanceof Error ? err.message : String(err));
      }
    }

    // FALLBACK 1: ImageKit CDN (if Turso unavailable and ImageKit is configured)
    if (isImageKitConfigured()) {
      try {
        const ik = await uploadToImageKit({
          buffer,
          fileName: cleanName,
          mimeType: parsed.data.mimeType,
          folder: '/tourmate',
          tags: [parsed.data.isPublic ? 'public' : 'private', req.user!.username],
        });
        const nowIso = new Date().toISOString();
        supabaseUpsertMediaFile({
          file_id: ik.fileId,
          storage_provider: 'imagekit',
          url: ik.url,
          original_name: cleanName,
          mime_type: parsed.data.mimeType,
          size_bytes: ik.size,
          sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
          context: parsed.data.driveContext || 'gallery',
          conversation_id: parsed.data.conversationId || '',
          group_id: parsed.data.groupId || '',
          uploader_id: req.user!.uid,
          uploader_name: req.user!.displayName,
          is_public: parsed.data.isPublic,
          is_deleted: false,
          created_at: nowIso,
          updated_at: nowIso,
        }).catch(() => {});
        res.status(201).json({
          fileId: ik.fileId,
          url: ik.url,
          hdUrl: ik.hdUrl,
          thumbnailUrl: ik.thumbnailUrl,
          originalName: cleanName,
          mimeType: parsed.data.mimeType,
          sizeBytes: ik.size,
          isPublic: parsed.data.isPublic,
          storageProvider: 'imagekit',
          deduplicated: false,
        });
        return;
      } catch (err) {
        console.error('ImageKit upload error:', err);
        res.status(502).json({ error: err instanceof Error ? err.message : 'ImageKit upload failed.' });
        return;
      }
    }

    // FALLBACK 2: Local disk while cloud storage is unavailable
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const index = readUploadIndex();
    const existing = Object.values(index).find((rec) => rec.sha256 === sha256);
    if (existing) {
      const url = `/api/media/${existing.fileId}`;
      res.status(200).json({
        fileId: existing.fileId,
        url,
        hdUrl: url,
        originalName: cleanName,
        mimeType: existing.mimeType,
        sizeBytes: existing.sizeBytes,
        isPublic: existing.isPublic,
        storageProvider: 'local-fallback',
        deduplicated: true,
      });
      return;
    }

    const fileId = crypto.randomBytes(12).toString('hex');
    const storedName = `${fileId}.${ext}`;
    const destPath = path.resolve(UPLOADS_DIR, storedName);
    if (!isSafeResolvedPath(destPath, UPLOADS_DIR)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }
    fs.writeFileSync(destPath, buffer);
    index[fileId] = {
      fileId,
      storedName,
      originalName: cleanName,
      mimeType: parsed.data.mimeType,
      sizeBytes: buffer.length,
      sha256,
      uploaderId: req.user!.uid,
      isPublic: parsed.data.isPublic,
      uploadedAt: new Date().toISOString(),
    };
    writeUploadIndex(index);

    const url = `/api/media/${fileId}`;
    res.status(201).json({
      fileId,
      url,
      hdUrl: url,
      originalName: cleanName,
      mimeType: parsed.data.mimeType,
      sizeBytes: buffer.length,
      isPublic: parsed.data.isPublic,
      storageProvider: 'local-fallback',
      deduplicated: false,
    });
  });

  // ---------------------------------------------------------
  // Super Admin: Supabase + Turso Storage & Backup Management
  // ---------------------------------------------------------
  app.get('/api/admin/storage/overview', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    try {
      const dbStatus = getDatabaseStatus();
      const [sbCore, sbStorage, tursoStats, sbBackupsRes, sbMediaRes] = await Promise.all([
        dbStatus.supabaseConfigured ? supabaseCheckTables() : Promise.resolve(null),
        dbStatus.supabaseConfigured ? supabaseCheckStorageTables() : Promise.resolve({ mediaFilesTable: false, appBackupsTable: false }),
        getTursoMediaStats(),
        dbStatus.supabaseConfigured ? supabaseFetchBackups(25) : Promise.resolve({ ok: false, rows: [] }),
        dbStatus.supabaseConfigured ? supabaseFetchMediaFiles(20) : Promise.resolve({ ok: false, rows: [] }),
      ]);

      const fallbackBackups = runCollectionQuery('appBackups', [], [{ field: 'created_at', dir: 'desc' }], 25).map((r) => ({
        id: r.id,
        backup_type: String(r.data.backup_type || 'manual'),
        created_by: String(r.data.created_by || 'Super Admin'),
        record_count: Number(r.data.record_count || 0),
        media_count: Number(r.data.media_count || 0),
        size_bytes: Number(r.data.size_bytes || 0),
        created_at: String(r.data.created_at || ''),
        source: 'app_documents',
      }));

      const backups = sbBackupsRes.ok
        ? sbBackupsRes.rows.map((b) => ({ ...b, source: 'app_backups' }))
        : fallbackBackups;

      res.json({
        supabase: {
          configured: dbStatus.supabaseConfigured,
          ready: dbStatus.supabaseReady,
          coreCheck: sbCore,
          mediaFilesTable: sbStorage.mediaFilesTable,
          appBackupsTable: sbStorage.appBackupsTable,
          indexedMediaCount: sbMediaRes.ok ? sbMediaRes.rows.length : 0,
        },
        turso: {
          configured: dbStatus.tursoConfigured,
          ready: tursoStats.ready,
          tables: tursoStats.tables,
          fileCount: tursoStats.fileCount,
          totalBytes: tursoStats.totalBytes,
          photoCount: tursoStats.photoCount,
          videoCount: tursoStats.videoCount,
          audioCount: tursoStats.audioCount,
          documentCount: tursoStats.documentCount,
          chatAttachmentCount: tursoStats.chatAttachmentCount,
          recentFiles: tursoStats.recentFiles,
          error: tursoStats.error,
        },
        backups,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load storage overview.' });
    }
  });

  app.post('/api/admin/storage/init-turso', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    try {
      const result = await ensureTursoMediaSchema(true);
      if (!result.ready) {
        res.status(502).json({ ok: false, error: result.error || 'Could not create Turso media tables.' });
        return;
      }
      res.json({ ok: true, tables: result.tables });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Turso init failed.' });
    }
  });

  const BACKUPS_DIR = IS_VERCEL
    ? path.resolve('/tmp', 'tourmate-data', 'backups')
    : path.resolve(WORKSPACE_ROOT, 'data', 'backups');
  try {
    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true, mode: 0o700 });
    }
  } catch {
    // Ignore on read-only serverless runtimes; backups are saved in Supabase app_backups
  }

  async function createSupabaseSnapshotBackup(
    backupType: 'manual' | 'daily' | 'weekly' | 'monthly' | 'pre_restore',
    createdBy: string,
  ) {
    const now = new Date().toISOString();
    const id = `bkp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const snap = exportStoreSnapshot();
    const tursoStats = await getTursoMediaStats();
    const users = Object.values(readCredentials()).map((u) => ({
      uid: u.uid,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      status: u.status,
      createdAt: u.createdAt,
    }));
    const payload = {
      version: 1,
      backupId: id,
      backupType,
      createdBy,
      createdAt: now,
      users,
      collections: snap.collections,
      tursoMediaSummary: {
        fileCount: tursoStats.fileCount,
        totalBytes: tursoStats.totalBytes,
        photoCount: tursoStats.photoCount,
        videoCount: tursoStats.videoCount,
      },
    };
    const rawJson = JSON.stringify(payload);
    const sizeBytes = Buffer.byteLength(rawJson, 'utf8');

    // Save local safety copy (best-effort on serverless)
    try {
      const localFile = path.resolve(BACKUPS_DIR, `${id}.json`);
      if (isSafeResolvedPath(localFile, BACKUPS_DIR)) {
        if (!fs.existsSync(BACKUPS_DIR)) {
          fs.mkdirSync(BACKUPS_DIR, { recursive: true, mode: 0o700 });
        }
        fs.writeFileSync(localFile, rawJson, { encoding: 'utf8', mode: 0o600 });
      }
    } catch {
      // Supabase app_backups holds the durable copy
    }

    // Save in Supabase app_backups table (with app_documents fallback if SQL update hasn't been run yet)
    let savedToTable = false;
    if (isSupabaseConfigured()) {
      const sbRes = await supabaseInsertBackup({
        id,
        backup_type: backupType,
        created_by: createdBy,
        record_count: snap.recordCount,
        media_count: tursoStats.fileCount,
        size_bytes: sizeBytes,
        snapshot_json: payload,
        created_at: now,
      });
      savedToTable = sbRes.ok;
    }
    if (!savedToTable) {
      setDocData(`appBackups/${id}`, {
        id,
        backup_type: backupType,
        created_by: createdBy,
        record_count: snap.recordCount,
        media_count: tursoStats.fileCount,
        size_bytes: sizeBytes,
        created_at: now,
        localFile: `${id}.json`,
      });
    }
    return {
      id,
      backup_type: backupType,
      created_by: createdBy,
      record_count: snap.recordCount,
      media_count: tursoStats.fileCount,
      size_bytes: sizeBytes,
      created_at: now,
      savedToTable,
    };
  }

  app.post('/api/admin/storage/backup', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    const rawType = String((req.body as { type?: unknown })?.type || 'manual');
    const bType =
      rawType === 'daily' || rawType === 'weekly' || rawType === 'monthly' ? rawType : 'manual';
    try {
      const backup = await createSupabaseSnapshotBackup(bType, req.user!.displayName);
      res.status(201).json({ ok: true, backup });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Backup creation failed.' });
    }
  });

  app.post('/api/admin/storage/backups/:backupId/restore', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    const backupId = String(req.params.backupId || '');
    if (!/^[a-zA-Z0-9_\-]{6,64}$/.test(backupId)) {
      res.status(400).json({ error: 'Invalid backup ID.' });
      return;
    }
    try {
      let snapshotPayload: { collections?: Record<string, Record<string, Record<string, unknown>>> } | null = null;
      const fromSb = isSupabaseConfigured() ? await supabaseFetchBackupById(backupId) : null;
      if (fromSb?.snapshot_json && typeof fromSb.snapshot_json === 'object') {
        snapshotPayload = fromSb.snapshot_json as { collections?: Record<string, Record<string, Record<string, unknown>>> };
      } else {
        const localFile = path.resolve(BACKUPS_DIR, `${backupId}.json`);
        if (isSafeResolvedPath(localFile, BACKUPS_DIR) && fs.existsSync(localFile)) {
          snapshotPayload = JSON.parse(fs.readFileSync(localFile, 'utf8'));
        }
      }
      if (!snapshotPayload?.collections) {
        res.status(404).json({ error: 'Backup snapshot not found.' });
        return;
      }
      // Always take a safety backup of current data before restoring
      const safetyBackup = await createSupabaseSnapshotBackup('pre_restore', req.user!.displayName);
      const { restoredCount } = await restoreStoreSnapshot(snapshotPayload.collections);
      broadcastDbChange(['*']);
      res.json({ ok: true, restoredCount, safetyBackupId: safetyBackup.id });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.get('/api/media/:fileId', async (req: Request, res: Response) => {
    const fileId = String(req.params.fileId || '');
    if (!/^[a-f0-9]{16,40}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }

    // 1. Primary: Serve image/video/voice/doc directly from Turso Cloud DB
    if (isTursoConfigured()) {
      try {
        const meta = await getMediaMetaFromTurso(fileId);
        if (meta) {
          const sess = verifySessionHeader(req.headers.authorization);
          if (!meta.isPublic) {
            if (!sess) {
              res.status(403).json({ error: 'This file is private. Sign in to view.' });
              return;
            }
            if (meta.context === 'personal_chat' && meta.conversationId && !sess.isAdmin) {
              const conv = getDocData(`conversations/${meta.conversationId}`);
              const pids = Array.isArray(conv?.participantIds) ? conv!.participantIds : [];
              if (!pids.includes(sess.uid)) {
                res.status(403).json({ error: 'Not authorized to access this private attachment.' });
                return;
              }
            }
          }
          const loaded = await getMediaBufferFromTurso(fileId);
          if (loaded) {
            const total = loaded.buffer.length;
            const range = req.headers.range;
            res.setHeader('Content-Type', loaded.meta.mimeType || 'application/octet-stream');
            res.setHeader('Accept-Ranges', 'bytes');
            res.setHeader('ETag', `"${loaded.meta.sha256 || fileId}"`);
            res.setHeader('Content-Disposition', `inline; filename="${sanitizeFileName(loaded.meta.originalName || fileId)}"`);
            res.setHeader('Cache-Control', loaded.meta.isPublic ? 'public, max-age=86400' : 'private, max-age=600');
            if (range && /^bytes=\d*-\d*$/.test(range)) {
              const [sStr, eStr] = range.replace('bytes=', '').split('-');
              const start = sStr ? parseInt(sStr, 10) : 0;
              const end = eStr ? Math.min(parseInt(eStr, 10), total - 1) : total - 1;
              if (start >= 0 && start <= end && end < total) {
                res.status(206);
                res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
                res.setHeader('Content-Length', String(end - start + 1));
                res.send(loaded.buffer.subarray(start, end + 1));
                return;
              }
            }
            res.setHeader('Content-Length', String(total));
            res.send(loaded.buffer);
            return;
          }
        }
      } catch (err) {
        console.error('Turso media read error:', err instanceof Error ? err.message : String(err));
      }
    }

    // 2. Fallback: Legacy local disk files
    const index = readUploadIndex();
    const rec = index[fileId];
    if (!rec) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    if (!rec.isPublic && !verifySessionHeader(req.headers.authorization)) {
      res.status(403).json({ error: 'This file is private. Sign in to view.' });
      return;
    }
    const fp = path.resolve(UPLOADS_DIR, rec.storedName);
    if (!isSafeResolvedPath(fp, UPLOADS_DIR) || !fs.existsSync(fp)) {
      res.status(404).json({ error: 'Stored file missing.' });
      return;
    }
    res.setHeader('Content-Type', rec.mimeType || 'application/octet-stream');
    res.setHeader('Cache-Control', rec.isPublic ? 'public, max-age=86400' : 'private, max-age=600');
    res.sendFile(fp);
  });

  app.patch('/api/media/:fileId/visibility', requireAuth, async (req: AuthedRequest, res: Response) => {
    const fileId = String(req.params.fileId || '');
    const isPublic = Boolean((req.body as { isPublic?: unknown })?.isPublic);
    if (isTursoConfigured() && /^[a-f0-9]{16,40}$/.test(fileId)) {
      const meta = await getMediaMetaFromTurso(fileId);
      if (meta) {
        if (!req.user!.isAdmin && meta.uploaderId !== req.user!.uid) {
          res.status(403).json({ error: 'Not authorized to change file visibility.' });
          return;
        }
        await updateMediaVisibilityInTurso(fileId, isPublic);
        supabasePatchMediaFile(fileId, { is_public: isPublic, updated_at: new Date().toISOString() }).catch(() => {});
        try {
          updateDocData(`mediaFiles/${fileId}`, { isPublic, updatedAt: new Date().toISOString() });
        } catch {
          // doc mirror optional
        }
        res.json({ ok: true, fileId, isPublic });
        return;
      }
    }
    const index = readUploadIndex();
    const rec = index[fileId];
    if (!rec) {
      res.json({ ok: true, fileId, isPublic });
      return;
    }
    if (!req.user!.isAdmin && rec.uploaderId !== req.user!.uid) {
      res.status(403).json({ error: 'Not authorized to change file visibility.' });
      return;
    }
    rec.isPublic = isPublic;
    writeUploadIndex(index);
    res.json({ ok: true, fileId, isPublic: rec.isPublic });
  });

  app.delete('/api/media/:fileId', requireAuth, async (req: AuthedRequest, res: Response) => {
    const fileId = String(req.params.fileId || '');
    if (isTursoConfigured() && /^[a-f0-9]{16,40}$/.test(fileId)) {
      const meta = await getMediaMetaFromTurso(fileId);
      if (meta) {
        if (!req.user!.isAdmin && meta.uploaderId !== req.user!.uid) {
          res.status(403).json({ error: 'Not authorized to delete this file.' });
          return;
        }
        await deleteMediaFromTurso(fileId);
        supabaseDeleteMediaFile(fileId).catch(() => {});
        deleteDocData(`mediaFiles/${fileId}`);
        res.json({ ok: true, provider: 'turso' });
        return;
      }
    }
    const index = readUploadIndex();
    const rec = index[fileId];
    if (!rec) {
      if (isImageKitConfigured() && fileId && /^[a-zA-Z0-9_\-]+$/.test(fileId)) {
        await deleteFromImageKit(fileId);
        res.json({ ok: true, provider: 'imagekit' });
        return;
      }
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    if (!req.user!.isAdmin && rec.uploaderId !== req.user!.uid) {
      res.status(403).json({ error: 'Not authorized to delete this file.' });
      return;
    }
    const fp = path.resolve(UPLOADS_DIR, rec.storedName);
    if (isSafeResolvedPath(fp, UPLOADS_DIR) && fs.existsSync(fp)) {
      fs.unlinkSync(fp);
    }
    delete index[fileId];
    writeUploadIndex(index);
    res.json({ ok: true });
  });

  app.get('/api/storage/stats', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    const tursoStats = await getTursoMediaStats();
    const index = readUploadIndex();
    const values = Object.values(index);
    const localBytes = values.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
    res.json({
      totalBytes: tursoStats.totalBytes + localBytes,
      fileCount: tursoStats.fileCount + values.length,
      turso: {
        ready: tursoStats.ready,
        fileCount: tursoStats.fileCount,
        totalBytes: tursoStats.totalBytes,
      },
    });
  });

  const zipSchema = z.object({
    zipName: z.string().max(120).optional().default('TourMate_Wayanad_Photos.zip'),
    items: z
      .array(z.object({ name: z.string().max(160), url: z.string().max(1000), fileId: z.string().max(160).optional() }))
      .min(1)
      .max(250),
  });

  app.post('/api/media/zip', async (req: Request, res: Response) => {
    const parsed = zipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select at least 1 accessible file to download as ZIP.' });
      return;
    }
    const user = verifySessionHeader(req.headers.authorization);
    const index = readUploadIndex();
    const zip = new JSZip();
    let addedCount = 0;

    for (const item of parsed.data.items) {
      const safeName = sanitizeFileName(item.name || `photo_${addedCount + 1}.jpg`);
      if (item.url.startsWith('/src/assets/images/')) {
        const fp = path.resolve(ASSETS_IMAGES_DIR, path.basename(item.url));
        if (isSafeResolvedPath(fp, ASSETS_IMAGES_DIR) && fs.existsSync(fp)) {
          zip.file(safeName.includes('.') ? safeName : `${safeName}.jpg`, fs.readFileSync(fp));
          addedCount += 1;
        }
        continue;
      }
      if (item.url.startsWith('https://') && isAllowedImageKitUrl(item.url)) {
        try {
          const ikResp = await fetch(item.url);
          if (ikResp.ok) {
            const arr = Buffer.from(await ikResp.arrayBuffer());
            zip.file(safeName.includes('.') ? safeName : `${safeName}.jpg`, arr);
            addedCount += 1;
          }
        } catch {
          // Skip unreachable ImageKit item
        }
        continue;
      }
      const idMatch = item.fileId || item.url.match(/^\/api\/media\/([a-f0-9]{16,40})/)?.[1];
      if (idMatch) {
        if (isTursoConfigured() && /^[a-f0-9]{16,40}$/.test(idMatch)) {
          try {
            const loaded = await getMediaBufferFromTurso(idMatch);
            if (loaded && (loaded.meta.isPublic || user)) {
              zip.file(safeName.includes('.') ? safeName : loaded.meta.originalName, loaded.buffer);
              addedCount += 1;
              continue;
            }
          } catch {
            // Fall through to local index
          }
        }
        if (index[idMatch]) {
          const rec = index[idMatch];
          if (!rec.isPublic && !user) continue;
          const fp = path.resolve(UPLOADS_DIR, rec.storedName);
          if (isSafeResolvedPath(fp, UPLOADS_DIR) && fs.existsSync(fp)) {
            zip.file(safeName.includes('.') ? safeName : rec.originalName, fs.readFileSync(fp));
            addedCount += 1;
          }
        }
      }
    }

    if (addedCount === 0) {
      res.status(404).json({ error: 'No accessible files available for ZIP export.' });
      return;
    }
    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFileName(parsed.data.zipName)}"`);
    res.send(zipBuffer);
  });

  // ---------------------------------------------------------
  // AI Photo Face Grouping & AI Roadmap Parser (Gemini)
  // ---------------------------------------------------------
  const analyzeSchema = z.object({
    imageUrl: z.string().min(1).max(1000).optional(),
    base64Data: z.string().optional(),
    mimeType: z.string().max(80).optional().default('image/jpeg'),
    consentedMembers: z
      .array(z.object({ name: z.string().max(80), visualHint: z.string().max(300).optional() }))
      .max(40)
      .optional()
      .default([]),
  });

  const cameraTransformSchema = z.object({
    base64Data: z.string().min(50),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional().default('image/jpeg'),
    mode: z.enum(['outfit', 'background', 'style', 'custom']).optional().default('custom'),
    prompt: z.string().min(4).max(500),
  });

  app.post('/api/ai/camera-transform', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!checkRateLimit(`ai-cam:${req.user!.uid}`, 20, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many AI edits in a short time. Please wait a minute and try again.' });
      return;
    }
    const parsed = cameraTransformSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid photo and edit prompt.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'AI Camera key is not configured yet in Settings -> Secrets.' });
      return;
    }
    const raw = parsed.data.base64Data;
    const commaIdx = raw.indexOf(',');
    const pureB64 = commaIdx !== -1 && raw.startsWith('data:') ? raw.slice(commaIdx + 1) : raw;
    if (pureB64.length > 10 * 1024 * 1024) {
      res.status(413).json({ error: 'Image is too large for AI editing (max ~7 MB).' });
      return;
    }

    const guardInstruction =
      parsed.data.mode === 'outfit'
        ? 'Keep every person face, skin tone, hair, expression, and pose exactly unchanged. Only transform their clothing as requested. Output a natural, realistic photograph.'
        : parsed.data.mode === 'background'
          ? 'Keep every person in the foreground completely unchanged (same face, clothes, hair, and pose). Only replace the background with realistic matching lighting and edges.'
          : 'Produce a high-quality, tasteful, natural-looking edited image following the request.';

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.1-flash-lite-image',
        input: [
          {
            type: 'image',
            data: pureB64,
            mime_type: parsed.data.mimeType,
          },
          {
            type: 'text',
            text: `${guardInstruction}\nRequest: ${parsed.data.prompt}`,
          },
        ],
        response_format: {
          type: 'image',
        },
        store: false,
      });

      const edited = interaction.output_image;
      if (!edited?.data) {
        res.status(502).json({ error: 'AI did not return an edited image. Try a different preset or prompt.' });
        return;
      }
      const outMime = edited.mime_type || 'image/png';
      res.json({
        imageDataUrl: `data:${outMime};base64,${edited.data}`,
        mimeType: outMime,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('quota')) {
        res.status(429).json({
          error: 'AI Camera requires a billing-enabled Gemini API key in Settings -> Secrets (quota reached).',
        });
        return;
      }
      if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
        res.status(403).json({
          error: 'Gemini API key rejected. Please check or select a valid paid API key in Settings -> Secrets.',
        });
        return;
      }
      console.error('AI camera transform error:', msg.slice(0, 200));
      res.status(502).json({ error: 'AI Camera transform failed. Please try again.' });
    }
  });

  app.post('/api/ai/analyze-photo', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = analyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid photo analysis request.' });
      return;
    }
    let imgBase64 = '';
    let mimeType = parsed.data.mimeType || 'image/jpeg';
    try {
      if (parsed.data.base64Data) {
        const raw = parsed.data.base64Data;
        const commaIdx = raw.indexOf(',');
        imgBase64 = commaIdx !== -1 && raw.startsWith('data:') ? raw.slice(commaIdx + 1) : raw;
      } else if (parsed.data.imageUrl) {
        const u = parsed.data.imageUrl;
        if (u.startsWith('/src/assets/images/')) {
          const fp = path.resolve(ASSETS_IMAGES_DIR, path.basename(u));
          if (isSafeResolvedPath(fp, ASSETS_IMAGES_DIR) && fs.existsSync(fp)) {
            imgBase64 = fs.readFileSync(fp).toString('base64');
            mimeType = 'image/jpeg';
          }
        } else if (u.startsWith('https://') && isAllowedImageKitUrl(u)) {
          const ikResp = await fetch(u);
          if (ikResp.ok) {
            const buf = Buffer.from(await ikResp.arrayBuffer());
            imgBase64 = buf.toString('base64');
            mimeType = ikResp.headers.get('content-type') || 'image/jpeg';
          }
        } else {
          const idMatch = u.match(/^\/api\/media\/([a-f0-9]{16,40})/)?.[1];
          if (idMatch) {
            if (isTursoConfigured()) {
              const loaded = await getMediaBufferFromTurso(idMatch).catch(() => null);
              if (loaded) {
                imgBase64 = loaded.buffer.toString('base64');
                mimeType = loaded.meta.mimeType || 'image/jpeg';
              }
            }
            if (!imgBase64) {
              const rec = readUploadIndex()[idMatch];
              if (rec) {
                const fp = path.resolve(UPLOADS_DIR, rec.storedName);
                if (isSafeResolvedPath(fp, UPLOADS_DIR) && fs.existsSync(fp)) {
                  imgBase64 = fs.readFileSync(fp).toString('base64');
                  mimeType = rec.mimeType || 'image/jpeg';
                }
              }
            }
          }
        }
      }
      if (!imgBase64) {
        res.status(400).json({ error: 'Could not read image data for AI analysis.' });
        return;
      }
      const roster = parsed.data.consentedMembers
        .map((m) => (m.visualHint ? `- ${m.name}: ${m.visualHint}` : `- ${m.name}`))
        .join('\n');
      const prompt = `Analyze this tour photograph for TourMate.
1. Count clearly visible human faces.
2. Describe each visible person concisely.
3. ONLY match consented member hints below; otherwise add short labels to unknownFaces.
4. Suggest 3-5 lowercase travel tags, a warm caption, and scenic setting.

Consented members:
${roster || 'None enrolled yet.'}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          { type: 'image', mime_type: mimeType, data: imgBase64 },
          { type: 'text', text: prompt },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              faceCount: { type: 'integer' },
              matchedMembers: { type: 'array', items: { type: 'string' } },
              unknownFaces: { type: 'array', items: { type: 'string' } },
              faceDescriptions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { label: { type: 'string' }, description: { type: 'string' } },
                  required: ['label', 'description'],
                },
              },
              tags: { type: 'array', items: { type: 'string' } },
              caption: { type: 'string' },
              setting: { type: 'string' },
            },
            required: ['faceCount', 'matchedMembers', 'unknownFaces', 'tags', 'caption', 'setting'],
          },
        },
      });
      res.json(JSON.parse(interaction.output_text?.trim() || '{}'));
    } catch (err) {
      console.error('AI analyze-photo error:', err);
      res.status(500).json({ error: 'Smart AI photo analysis failed.' });
    }
  });

  const parseRoadmapSchema = z.object({
    base64Data: z.string().optional(),
    mimeType: z.string().max(120).optional(),
    originalName: z.string().max(160).optional(),
    text: z.string().max(20000).optional(),
    defaultLocation: z.string().max(120).optional(),
  });

  app.post('/api/ai/parse-roadmap', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user!.isAdmin) {
      res.status(403).json({ error: 'Only the Super Admin can upload and parse the official roadmap.' });
      return;
    }
    const parsed = parseRoadmapSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid roadmap upload request.' });
      return;
    }
    const { base64Data, mimeType = '', originalName = '', text = '', defaultLocation = 'Wayanad, Kerala, India' } = parsed.data;
    if (!base64Data && !text.trim()) {
      res.status(400).json({ error: 'Upload a roadmap image/PDF/text file or paste your roadmap text.' });
      return;
    }
    try {
      const inputs: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      > = [];
      let extraText = text.trim();
      if (base64Data) {
        const commaIdx = base64Data.indexOf(',');
        const rawB64 = commaIdx !== -1 && base64Data.startsWith('data:') ? base64Data.slice(commaIdx + 1) : base64Data;
        if (Math.floor((rawB64.length * 3) / 4) > 12 * 1024 * 1024) {
          res.status(413).json({ error: 'Roadmap file must be 12 MB or smaller.' });
          return;
        }
        const lowerName = originalName.toLowerCase();
        const lowerMime = mimeType.toLowerCase();
        if (lowerMime.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/.test(lowerName)) {
          inputs.push({ type: 'image', mime_type: lowerMime.startsWith('image/') ? lowerMime : 'image/jpeg', data: rawB64 });
        } else if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
          inputs.push({ type: 'document', mime_type: 'application/pdf', data: rawB64 });
        } else {
          extraText = `${extraText}\n${Buffer.from(rawB64, 'base64').toString('utf8').slice(0, 18000)}`.trim();
        }
      }
      inputs.push({
        type: 'text',
        text: `You are TourMate's trip roadmap parser. Extract tourTitle, location, optional startDate/endDate (YYYY-MM-DD), summary, day-wise itinerary items (day, dateLabel, time, title, location, notes, category: departure|attraction|meal|hotel|rest|return), and physical GPS route stops (name, address, lat, lng decimal coords never 0,0, category: start|attraction|restaurant|hotel|rest|end, distanceLabel, etaLabel, notes). Default region: ${defaultLocation}.\n${extraText ? `\nRoadmap text:\n${extraText}` : ''}`,
      });
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: inputs,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              tourTitle: { type: 'string' },
              location: { type: 'string' },
              startDate: { type: 'string' },
              endDate: { type: 'string' },
              summary: { type: 'string' },
              itinerary: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    day: { type: 'integer' },
                    dateLabel: { type: 'string' },
                    time: { type: 'string' },
                    title: { type: 'string' },
                    location: { type: 'string' },
                    notes: { type: 'string' },
                    category: { type: 'string' },
                  },
                  required: ['day', 'dateLabel', 'time', 'title', 'category'],
                },
              },
              stops: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    address: { type: 'string' },
                    lat: { type: 'number' },
                    lng: { type: 'number' },
                    category: { type: 'string' },
                    distanceLabel: { type: 'string' },
                    etaLabel: { type: 'string' },
                    notes: { type: 'string' },
                  },
                  required: ['name', 'lat', 'lng', 'category'],
                },
              },
            },
            required: ['tourTitle', 'location', 'itinerary', 'stops'],
          },
        },
      });
      const result = JSON.parse(interaction.output_text?.trim() || '{}') as {
        tourTitle?: string;
        location?: string;
        startDate?: string;
        endDate?: string;
        summary?: string;
        itinerary?: Array<Record<string, unknown>>;
        stops?: Array<Record<string, unknown>>;
      };
      const validItin = new Set(['departure', 'attraction', 'meal', 'hotel', 'rest', 'return']);
      const validStop = new Set(['start', 'attraction', 'restaurant', 'hotel', 'rest', 'end']);
      res.json({
        tourTitle: String(result.tourTitle || '').slice(0, 120),
        location: String(result.location || defaultLocation).slice(0, 120),
        startDate: String(result.startDate || '').slice(0, 40),
        endDate: String(result.endDate || '').slice(0, 40),
        summary: String(result.summary || '').slice(0, 400),
        itinerary: (Array.isArray(result.itinerary) ? result.itinerary : []).slice(0, 60).map((it) => ({
          day: Math.max(1, Math.min(30, Number(it.day) || 1)),
          dateLabel: String(it.dateLabel || `Day ${Number(it.day) || 1}`).slice(0, 40),
          time: String(it.time || '09:00 AM').slice(0, 30),
          title: String(it.title || 'Stop').slice(0, 120),
          location: String(it.location || '').slice(0, 160),
          notes: String(it.notes || '').slice(0, 600),
          category: validItin.has(String(it.category || '').toLowerCase()) ? String(it.category).toLowerCase() : 'attraction',
        })),
        stops: (Array.isArray(result.stops) ? result.stops : [])
          .slice(0, 30)
          .map((s, idx, arr) => ({
            name: String(s.name || `Stop ${idx + 1}`).slice(0, 120),
            address: String(s.address || '').slice(0, 240),
            lat: Number.isFinite(Number(s.lat)) ? Number(s.lat) : 11.5854,
            lng: Number.isFinite(Number(s.lng)) ? Number(s.lng) : 76.092,
            category: validStop.has(String(s.category || '').toLowerCase())
              ? String(s.category).toLowerCase()
              : idx === 0 ? 'start' : idx === arr.length - 1 ? 'end' : 'attraction',
            distanceLabel: String(s.distanceLabel || '').slice(0, 40),
            etaLabel: String(s.etaLabel || '').slice(0, 40),
            notes: String(s.notes || '').slice(0, 500),
          }))
          .filter((s) => !(s.lat === 0 && s.lng === 0)),
      });
    } catch (err) {
      console.error('AI parse-roadmap error:', err);
      res.status(500).json({ error: 'Could not read that roadmap. Try a clearer image, PDF, or text.' });
    }
  });

  // WebSocket handling (authenticated via server session Bearer token)
  if (wss) {
    wss.on('connection', (ws) => {
      const authTimeout = setTimeout(() => {
        if (!socketMeta.get(ws)?.verified) ws.close(4001, 'Auth required');
      }, 10000);

      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(String(data)) as Record<string, unknown>;
          if (msg.type === 'auth') {
            const token = typeof msg.token === 'string' ? msg.token : '';
            const user = verifySessionHeader(token ? `Bearer ${token}` : undefined);
            if (!user) {
              ws.send(JSON.stringify({ type: 'auth_error', message: 'Invalid session' }));
              ws.close(4003, 'Invalid token');
              return;
            }
            clearTimeout(authTimeout);
            const meta: WsClientMeta = {
              ws,
              uid: user.uid,
              name: user.displayName,
              photoURL: typeof msg.photoURL === 'string' ? msg.photoURL : '',
              verified: true,
            };
            socketMeta.set(ws, meta);
            if (!clients.has(user.uid)) clients.set(user.uid, new Set());
            clients.get(user.uid)!.add(meta);
            ws.send(JSON.stringify({ type: 'auth_ok', uid: user.uid, onlineUids: Array.from(clients.keys()) }));
            broadcastPresence();
            return;
          }
          const meta = socketMeta.get(ws);
          if (!meta?.verified) return;
          if (msg.type === 'typing') {
            broadcastAll({ type: 'typing', roomType: msg.roomType, roomId: msg.roomId, uid: meta.uid, name: meta.name, isTyping: Boolean(msg.isTyping) }, ws);
          } else if (msg.type === 'location_ping' && typeof msg.lat === 'number' && typeof msg.lng === 'number') {
            broadcastAll({ type: 'location_ping', uid: meta.uid, name: meta.name, lat: msg.lat, lng: msg.lng, sharingEnabled: Boolean(msg.sharingEnabled) }, ws);
          }
        } catch {
          // Ignore malformed payloads
        }
      });

      ws.on('close', () => {
        clearTimeout(authTimeout);
        const meta = socketMeta.get(ws);
        if (meta) {
          const set = clients.get(meta.uid);
          if (set) {
            set.delete(meta);
            if (set.size === 0) clients.delete(meta.uid);
          }
          broadcastPresence();
        }
      });
    });
  }

  // Explicit JSON 404 handler for unknown /api/* routes (never fall through to HTML)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.path}` });
  });

  return { app, server, wss };
}

let vercelAppPromise: Promise<express.Express> | null = null;
export async function createVercelApp(): Promise<express.Express> {
  if (!vercelAppPromise) {
    vercelAppPromise = buildExpressApp(false)
      .then(({ app }) => app)
      .catch((err) => {
        vercelAppPromise = null;
        throw err;
      });
  }
  return vercelAppPromise;
}

async function startServer() {
  const { app, server } = await buildExpressApp(true);

  if (process.env.NODE_ENV !== 'production' && !IS_VERCEL) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed) {
          next();
          return;
        }
        const code = transformed.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in TourMate preview */',
          )
          .replace(
            'throw new SendBeforeConnectError("send was called before connect");',
            'return; /* HMR disabled in TourMate preview */',
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(code);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server!.listen(PORT, '0.0.0.0', () => {
    console.log(`TourMate server running on http://localhost:${PORT} (Admin: ${ADMIN_USERNAME}, env password: ${isEnvAdminPasswordSet() ? 'set' : 'first-run setup'})`);
  });
}

const isMainExecution =
  !IS_VERCEL &&
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isMainExecution) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
