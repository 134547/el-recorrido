import type { Express, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  getDb,
  ensureSchema,
  isTursoConfigured,
  getTursoConfigStatus,
  hashPassword,
  verifyPassword,
  hashToken,
  createSession,
  deleteSession,
  safeJsonParse,
  newId,
} from './tursoDb.ts';
import { getImageKitConfigStatus, deleteFromImageKit } from './imagekit.ts';

export const INITIAL_ADMIN_EMAIL = 'arzaildc@gmail.com';
export const DEFAULT_TOUR_ID = 'wayanad-2025';

export interface AuthedUser {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  role: 'super_admin' | 'member' | 'guest';
  status: 'active' | 'inactive';
  photoURL: string;
  isAdmin: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthedUser;
  sessionToken?: string;
}

type Row = Record<string, unknown>;

export function mapUserPublic(r: Row) {
  return {
    uid: String(r.uid || ''),
    displayName: String(r.display_name || ''),
    username: String(r.username || ''),
    role: (r.role === 'super_admin' || r.role === 'guest' ? r.role : 'member') as 'super_admin' | 'member' | 'guest',
    status: (r.status === 'inactive' ? 'inactive' : 'active') as 'active' | 'inactive',
    bio: String(r.bio || ''),
    photoURL: String(r.photo_url || ''),
    locationSharingEnabled: Boolean(r.location_sharing_enabled),
    faceConsent: Boolean(r.face_consent),
    joinedAt: String(r.joined_at || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

export function mapUserPrivate(r: Row) {
  return {
    uid: String(r.uid || ''),
    email: String(r.email || ''),
    phone: String(r.phone || ''),
    birthday: String(r.birthday || ''),
    emergencyContact: String(r.emergency_contact || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

function mapTour(r: Row) {
  return {
    id: String(r.id),
    title: String(r.title),
    location: String(r.location),
    coverImage: String(r.cover_image || ''),
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    progress: Number(r.progress) || 0,
    description: String(r.description || ''),
    hotelInfo: String(r.hotel_info || ''),
    meetingPoint: String(r.meeting_point || ''),
    travelDetails: String(r.travel_details || ''),
    emergencyInfo: String(r.emergency_info || ''),
    tourRules: String(r.tour_rules || ''),
    totalBudget: Number(r.total_budget) || 84000,
    status: String(r.status || 'upcoming'),
    createdBy: String(r.created_by || ''),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

function mapItinerary(r: Row) {
  return {
    id: String(r.id),
    tourId: String(r.tour_id),
    day: Number(r.day) || 1,
    dateLabel: String(r.date_label || ''),
    time: String(r.time || ''),
    title: String(r.title || ''),
    location: String(r.location || ''),
    notes: String(r.notes || ''),
    category: String(r.category || 'attraction'),
    completed: Boolean(r.completed),
    order: Number(r.sort_order) || 0,
    updatedAt: String(r.updated_at || ''),
  };
}

function mapRoute(r: Row) {
  return {
    id: String(r.id),
    tourId: String(r.tour_id),
    name: String(r.name || ''),
    address: String(r.address || ''),
    lat: Number(r.lat) || 0,
    lng: Number(r.lng) || 0,
    category: String(r.category || 'attraction'),
    distanceLabel: String(r.distance_label || ''),
    etaLabel: String(r.eta_label || ''),
    notes: String(r.notes || ''),
    order: Number(r.sort_order) || 0,
    updatedAt: String(r.updated_at || ''),
  };
}

function mapExpense(r: Row) {
  return {
    id: String(r.id),
    tourId: String(r.tour_id),
    title: String(r.title || ''),
    category: String(r.category || 'misc'),
    amount: Number(r.amount) || 0,
    paidBy: String(r.paid_by || ''),
    createdBy: String(r.created_by || ''),
    createdAt: String(r.created_at || ''),
  };
}

function mapAnnouncement(r: Row) {
  return {
    id: String(r.id),
    tourId: String(r.tour_id),
    title: String(r.title || ''),
    body: String(r.body || ''),
    priority: String(r.priority || 'normal'),
    authorId: String(r.author_id || ''),
    authorName: String(r.author_name || ''),
    createdAt: String(r.created_at || ''),
  };
}

function mapChecklist(r: Row) {
  return {
    id: String(r.id),
    tourId: String(r.tour_id),
    label: String(r.label || ''),
    category: String(r.category || 'Essentials'),
    packed: Boolean(r.packed),
    updatedAt: String(r.updated_at || ''),
  };
}

function mapMedia(r: Row) {
  return {
    id: String(r.id),
    tourId: String(r.tour_id),
    title: String(r.title || ''),
    url: String(r.url || ''),
    hdUrl: String(r.hd_url || r.url || ''),
    fileId: String(r.file_id || ''),
    mediaType: (r.media_type === 'video' ? 'video' : 'photo') as 'photo' | 'video',
    mimeType: String(r.mime_type || 'image/jpeg'),
    originalName: String(r.original_name || ''),
    albumId: String(r.album_id || ''),
    uploaderId: String(r.uploader_id || ''),
    uploaderName: String(r.uploader_name || ''),
    uploaderPhoto: String(r.uploader_photo || ''),
    sizeBytes: Number(r.size_bytes) || 0,
    caption: String(r.caption || ''),
    locationName: String(r.location_name || ''),
    tags: safeJsonParse<string[]>(r.tags_json, []),
    faceLabels: safeJsonParse<string[]>(r.face_labels_json, []),
    detectedFacesCount: Number(r.detected_faces_count) || 0,
    favoriteBy: safeJsonParse<string[]>(r.favorite_by_json, []),
    likesCount: Number(r.likes_count) || 0,
    commentsCount: Number(r.comments_count) || 0,
    isContestEntry: Boolean(r.is_contest_entry),
    contestVotes: Number(r.contest_votes) || 0,
    isPublic: Boolean(r.is_public),
    isDeleted: Boolean(r.is_deleted),
    uploadedAt: String(r.uploaded_at || ''),
  };
}

function mapAlbum(r: Row) {
  return {
    id: String(r.id),
    tourId: String(r.tour_id),
    name: String(r.name || ''),
    description: String(r.description || ''),
    coverUrl: String(r.cover_url || ''),
    albumType: String(r.album_type || 'common'),
    isPublic: Boolean(r.is_public),
    createdBy: String(r.created_by || ''),
    createdAt: String(r.created_at || ''),
  };
}

function mapFaceProfile(r: Row) {
  return {
    id: String(r.id),
    memberId: String(r.member_id || ''),
    displayName: String(r.display_name || ''),
    photoURL: String(r.photo_url || ''),
    visualDescriptor: String(r.visual_descriptor || ''),
    consented: Boolean(r.consented),
    approvedByAdmin: Boolean(r.approved_by_admin),
    mediaCount: Number(r.media_count) || 0,
    isUnknown: Boolean(r.is_unknown),
    createdAt: String(r.created_at || ''),
  };
}

function mapConversation(r: Row) {
  return {
    id: String(r.id),
    participantIds: safeJsonParse<string[]>(r.participant_ids_json, []),
    lastMessageText: String(r.last_message_text || ''),
    lastMessageAt: String(r.last_message_at || ''),
    lastSenderId: String(r.last_sender_id || ''),
    archivedBy: safeJsonParse<string[]>(r.archived_by_json, []),
    mutedBy: safeJsonParse<string[]>(r.muted_by_json, []),
    createdAt: String(r.created_at || ''),
  };
}

function mapGroup(r: Row) {
  return {
    id: String(r.id),
    name: String(r.name || ''),
    description: String(r.description || ''),
    photoURL: String(r.photo_url || ''),
    isMainGroup: Boolean(r.is_main_group),
    pinnedMessage: String(r.pinned_message || ''),
    createdBy: String(r.created_by || ''),
    lastMessageText: String(r.last_message_text || ''),
    lastMessageAt: String(r.last_message_at || ''),
    memberCount: Number(r.member_count) || 0,
    createdAt: String(r.created_at || ''),
  };
}

function mapMessage(r: Row) {
  return {
    id: String(r.id),
    senderId: String(r.sender_id || ''),
    senderName: String(r.sender_name || ''),
    senderPhoto: String(r.sender_photo || ''),
    text: String(r.text || ''),
    mediaUrl: String(r.media_url || ''),
    mediaType: String(r.media_type || 'none'),
    mediaName: String(r.media_name || ''),
    mediaSize: Number(r.media_size) || 0,
    attachments: safeJsonParse(r.attachments_json, []),
    galleryMediaId: String(r.gallery_media_id || ''),
    replyToId: String(r.reply_to_id || ''),
    replyToText: String(r.reply_to_text || ''),
    forwarded: Boolean(r.forwarded),
    pinned: Boolean(r.pinned),
    edited: Boolean(r.edited),
    deleted: Boolean(r.deleted),
    reactions: safeJsonParse(r.reactions_json, {}),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

function mapPoll(r: Row) {
  return {
    id: String(r.id),
    question: String(r.question || ''),
    options: safeJsonParse(r.options_json, []),
    votes: safeJsonParse(r.votes_json, {}),
    createdBy: String(r.created_by || ''),
    creatorName: String(r.creator_name || ''),
    closed: Boolean(r.closed),
    createdAt: String(r.created_at || ''),
  };
}

function mapLocation(r: Row) {
  return {
    uid: String(r.uid),
    displayName: String(r.display_name || ''),
    photoURL: String(r.photo_url || ''),
    lat: Number(r.lat) || 0,
    lng: Number(r.lng) || 0,
    heading: Number(r.heading) || 0,
    speedKmh: Number(r.speed_kmh) || 0,
    statusNote: String(r.status_note || ''),
    sharingEnabled: Boolean(r.sharing_enabled),
    updatedAt: String(r.updated_at || ''),
  };
}

function mapNotification(r: Row) {
  return {
    id: String(r.id),
    recipientId: String(r.recipient_id || ''),
    title: String(r.title || ''),
    body: String(r.body || ''),
    category: String(r.category || 'announcement'),
    read: Boolean(r.read),
    linkTab: String(r.link_tab || ''),
    createdAt: String(r.created_at || ''),
  };
}

function mapActivity(r: Row) {
  return {
    id: String(r.id),
    actorId: String(r.actor_id || ''),
    actorName: String(r.actor_name || ''),
    actorPhoto: String(r.actor_photo || ''),
    action: String(r.action || ''),
    category: String(r.category || 'tour'),
    createdAt: String(r.created_at || ''),
  };
}

const DEFAULT_SETTINGS = {
  appName: 'TourMate',
  guestGalleryEnabled: true,
  publicDownloadEnabled: true,
  originalDownloadEnabled: true,
  aiFaceRecognitionEnabled: true,
  maxUploadSizeMb: 25,
  storageQuotaMb: 2000,
  activeTourId: DEFAULT_TOUR_ID,
  updatedAt: new Date().toISOString(),
};

export async function verifySessionBearer(authHeader?: string): Promise<AuthedUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  if (!isTursoConfigured()) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    await ensureSchema();
    const db = getDb();
    const res = await db.execute({
      sql: `SELECT u.*, s.expires_at FROM sessions s
            JOIN users u ON u.uid = s.uid
            WHERE s.token_hash = ? LIMIT 1`,
      args: [hashToken(token)],
    });
    const row = res.rows[0] as unknown as Row | undefined;
    if (!row) return null;
    if (new Date(String(row.expires_at)).getTime() < Date.now()) return null;
    if (String(row.status) === 'inactive' && String(row.role) !== 'super_admin') return null;
    const role = (row.role === 'super_admin' || row.role === 'guest' ? row.role : 'member') as 'super_admin' | 'member' | 'guest';
    return {
      uid: String(row.uid),
      email: String(row.email),
      username: String(row.username),
      displayName: String(row.display_name),
      role,
      status: (row.status === 'inactive' ? 'inactive' : 'active') as 'active' | 'inactive',
      photoURL: String(row.photo_url || ''),
      isAdmin: role === 'super_admin',
    };
  } catch {
    return null;
  }
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  if (!isTursoConfigured()) {
    res.status(503).json({
      error: 'Turso database is not configured yet. Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Secrets.',
    });
    return;
  }
  const user = await verifySessionBearer(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  req.user = user;
  req.sessionToken = req.headers.authorization?.slice(7).trim();
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user?.isAdmin) {
    res.status(403).json({ error: 'Super Admin access required.' });
    return;
  }
  next();
}

async function addActivityLog(actorId: string, actorName: string, action: string, category: string, actorPhoto = '') {
  try {
    const db = getDb();
    await db.execute({
      sql: `INSERT INTO activity_logs (id, actor_id, actor_name, actor_photo, action, category, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [newId('act'), actorId, actorName.slice(0, 80), actorPhoto.slice(0, 1000), action.slice(0, 200), category, new Date().toISOString()],
    });
  } catch {
    // Non-fatal
  }
}

function handleRouteError(res: Response, err: unknown, fallback = 'Database request failed.') {
  console.error(fallback, err);
  const msg = err instanceof Error ? err.message : fallback;
  res.status(500).json({ error: msg });
}

export function registerApiRoutes(
  app: Express,
  broadcastEvent: (payload: Record<string, unknown>) => void,
) {
  // Public config status (NEVER exposes any secret value)
  app.get('/api/config/status', async (_req: Request, res: Response) => {
    const turso = getTursoConfigStatus();
    const imagekit = getImageKitConfigStatus();
    let needsAdminSetup = false;
    const hasEnvAdminPass = Boolean(process.env.ADMIN_SETUP_PASSWORD?.trim());

    if (turso.configured) {
      try {
        await ensureSchema();
        const db = getDb();
        const r = await db.execute({
          sql: `SELECT uid FROM users WHERE role = 'super_admin' OR lower(email) = ? LIMIT 1`,
          args: [INITIAL_ADMIN_EMAIL.toLowerCase()],
        });
        needsAdminSetup = r.rows.length === 0 && !hasEnvAdminPass;
      } catch (err) {
        res.json({
          turso,
          imagekit,
          tursoError: err instanceof Error ? err.message : 'Unable to connect to Turso.',
          needsAdminSetup: false,
          adminEmail: INITIAL_ADMIN_EMAIL,
        });
        return;
      }
    }

    res.json({
      turso,
      imagekit,
      needsAdminSetup,
      adminEmail: INITIAL_ADMIN_EMAIL,
    });
  });

  // -------------------------------------------------------
  // AUTH: First-Run Admin Setup, Register, Login, Logout, Me
  // -------------------------------------------------------
  app.post('/api/auth/setup-admin', async (req: Request, res: Response) => {
    if (!isTursoConfigured()) {
      res.status(503).json({ error: 'Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Secrets first.' });
      return;
    }
    if (process.env.ADMIN_SETUP_PASSWORD?.trim()) {
      res.status(409).json({ error: 'Super Admin password is already set via environment secret. Please login.' });
      return;
    }
    const schema = z.object({
      displayName: z.string().min(2).max(80).optional(),
      password: z.string().min(6).max(120),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    try {
      await ensureSchema();
      const db = getDb();
      const existing = await db.execute({
        sql: `SELECT uid FROM users WHERE role = 'super_admin' OR lower(email) = ? LIMIT 1`,
        args: [INITIAL_ADMIN_EMAIL.toLowerCase()],
      });
      if (existing.rows.length > 0) {
        res.status(409).json({ error: 'Super Admin account already exists. Please login instead.' });
        return;
      }
      const uid = newId('usr');
      const now = new Date().toISOString();
      const displayName = (parsed.data.displayName || 'Super Admin').trim();
      const hash = hashPassword(parsed.data.password);
      await db.execute({
        sql: `INSERT INTO users (uid, email, username, display_name, password_hash, role, status, joined_at, updated_at)
              VALUES (?, ?, ?, ?, ?, 'super_admin', 'active', ?, ?)`,
        args: [uid, INITIAL_ADMIN_EMAIL.toLowerCase(), 'admin', displayName, hash, now, now],
      });
      const sess = await createSession(uid);
      const uRes = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [uid] });
      const row = uRes.rows[0] as unknown as Row;
      res.status(201).json({
        token: sess.token,
        expiresAt: sess.expiresAt,
        profile: mapUserPublic(row),
        privateInfo: mapUserPrivate(row),
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to set up Super Admin.');
    }
  });

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    if (!isTursoConfigured()) {
      res.status(503).json({ error: 'Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Secrets first.' });
      return;
    }
    const schema = z.object({
      displayName: z.string().min(2).max(80),
      email: z.string().email().max(200),
      username: z.string().min(2).max(40).regex(/^[a-zA-Z0-9._\-]+$/),
      password: z.string().min(6).max(120),
      phone: z.string().max(32).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid name, email, username (letters/numbers), and password (6+ chars).' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const username = parsed.data.username.trim().toLowerCase();
    if (email === INITIAL_ADMIN_EMAIL.toLowerCase()) {
      res.status(409).json({ error: 'This email is reserved for the Super Admin. Use Admin Setup or Login.' });
      return;
    }
    try {
      await ensureSchema();
      const db = getDb();
      const dup = await db.execute({
        sql: `SELECT uid FROM users WHERE lower(email) = ? OR lower(username) = ? LIMIT 1`,
        args: [email, username],
      });
      if (dup.rows.length > 0) {
        res.status(409).json({ error: 'Email or username is already registered.' });
        return;
      }
      const uid = newId('usr');
      const now = new Date().toISOString();
      await db.execute({
        sql: `INSERT INTO users (uid, email, username, display_name, password_hash, role, status, phone, joined_at, updated_at)
              VALUES (?, ?, ?, ?, ?, 'member', 'active', ?, ?, ?)`,
        args: [uid, email, username, parsed.data.displayName.trim(), hashPassword(parsed.data.password), parsed.data.phone || '', now, now],
      });
      const sess = await createSession(uid);
      const uRes = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [uid] });
      const row = uRes.rows[0] as unknown as Row;
      res.status(201).json({
        token: sess.token,
        expiresAt: sess.expiresAt,
        profile: mapUserPublic(row),
        privateInfo: mapUserPrivate(row),
      });
    } catch (err) {
      handleRouteError(res, err, 'Registration failed.');
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    if (!isTursoConfigured()) {
      res.status(503).json({ error: 'Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Secrets first.' });
      return;
    }
    const schema = z.object({
      identifier: z.string().min(2).max(200),
      password: z.string().min(1).max(120),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter your email/username and password.' });
      return;
    }
    const ident = parsed.data.identifier.trim().toLowerCase();
    const envAdminPass = process.env.ADMIN_SETUP_PASSWORD?.trim();
    try {
      await ensureSchema();
      const db = getDb();

      // Check optional ADMIN_SETUP_PASSWORD override for Super Admin
      if (ident === INITIAL_ADMIN_EMAIL.toLowerCase() && envAdminPass && parsed.data.password === envAdminPass) {
        let uRes = await db.execute({
          sql: `SELECT * FROM users WHERE lower(email) = ? LIMIT 1`,
          args: [ident],
        });
        if (uRes.rows.length === 0) {
          const uid = newId('usr');
          const now = new Date().toISOString();
          await db.execute({
            sql: `INSERT INTO users (uid, email, username, display_name, password_hash, role, status, joined_at, updated_at)
                  VALUES (?, ?, 'admin', 'Super Admin', ?, 'super_admin', 'active', ?, ?)`,
            args: [uid, ident, hashPassword(envAdminPass), now, now],
          });
          uRes = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [uid] });
        }
        const row = uRes.rows[0] as unknown as Row;
        const sess = await createSession(String(row.uid));
        res.json({
          token: sess.token,
          expiresAt: sess.expiresAt,
          profile: mapUserPublic(row),
          privateInfo: mapUserPrivate(row),
        });
        return;
      }

      const uRes = await db.execute({
        sql: `SELECT * FROM users WHERE lower(email) = ? OR lower(username) = ? LIMIT 1`,
        args: [ident, ident],
      });
      const row = uRes.rows[0] as unknown as Row | undefined;
      if (!row || !verifyPassword(parsed.data.password, String(row.password_hash || ''))) {
        res.status(401).json({ error: 'Invalid email/username or password.' });
        return;
      }
      if (String(row.status) === 'inactive' && String(row.role) !== 'super_admin') {
        res.status(403).json({ error: 'Your account is deactivated. Contact the Super Admin.' });
        return;
      }
      const sess = await createSession(String(row.uid));
      res.json({
        token: sess.token,
        expiresAt: sess.expiresAt,
        profile: mapUserPublic(row),
        privateInfo: mapUserPrivate(row),
      });
    } catch (err) {
      handleRouteError(res, err, 'Login failed.');
    }
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) {
      await deleteSession(auth.slice(7).trim()).catch(() => {});
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [req.user!.uid] });
      const row = r.rows[0] as unknown as Row | undefined;
      if (!row) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ profile: mapUserPublic(row), privateInfo: mapUserPrivate(row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // -------------------------------------------------------
  // SETTINGS
  // -------------------------------------------------------
  app.get('/api/settings', async (_req: Request, res: Response) => {
    if (!isTursoConfigured()) {
      res.json(DEFAULT_SETTINGS);
      return;
    }
    try {
      await ensureSchema();
      const db = getDb();
      const r = await db.execute({ sql: `SELECT data_json FROM settings WHERE id = 'global' LIMIT 1`, args: [] });
      if (r.rows.length === 0) {
        res.json(DEFAULT_SETTINGS);
        return;
      }
      res.json({ ...DEFAULT_SETTINGS, ...safeJsonParse(r.rows[0].data_json, {}) });
    } catch {
      res.json(DEFAULT_SETTINGS);
    }
  });

  app.put('/api/settings', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const cur = await db.execute({ sql: `SELECT data_json FROM settings WHERE id = 'global' LIMIT 1`, args: [] });
      const existing = cur.rows.length ? safeJsonParse<Record<string, unknown>>(cur.rows[0].data_json, {}) : DEFAULT_SETTINGS;
      const now = new Date().toISOString();
      const next = { ...DEFAULT_SETTINGS, ...existing, ...(req.body || {}), updatedAt: now };
      await db.execute({
        sql: `INSERT INTO settings (id, data_json, updated_at) VALUES ('global', ?, ?)
              ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
        args: [JSON.stringify(next), now],
      });
      broadcastEvent({ type: 'data_changed', resource: 'settings' });
      res.json(next);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // -------------------------------------------------------
  // USERS & PROFILES
  // -------------------------------------------------------
  app.get('/api/users', requireAuth, async (_req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM users ORDER BY joined_at ASC LIMIT 200`, args: [] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapUserPublic) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/users/me', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const now = new Date().toISOString();
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [req.user!.uid] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Profile not found.' });
        return;
      }
      await db.execute({
        sql: `UPDATE users SET display_name = ?, username = ?, bio = ?, photo_url = ?, location_sharing_enabled = ?, face_consent = ?, updated_at = ? WHERE uid = ?`,
        args: [
          typeof b.displayName === 'string' && b.displayName.trim() ? b.displayName.trim().slice(0, 80) : String(cur.display_name),
          typeof b.username === 'string' && b.username.trim() ? b.username.trim().toLowerCase().slice(0, 40) : String(cur.username),
          typeof b.bio === 'string' ? b.bio.slice(0, 240) : String(cur.bio || ''),
          typeof b.photoURL === 'string' ? b.photoURL.slice(0, 1000) : String(cur.photo_url || ''),
          typeof b.locationSharingEnabled === 'boolean' ? (b.locationSharingEnabled ? 1 : 0) : Number(cur.location_sharing_enabled),
          typeof b.faceConsent === 'boolean' ? (b.faceConsent ? 1 : 0) : Number(cur.face_consent),
          now,
          req.user!.uid,
        ],
      });
      const updated = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [req.user!.uid] });
      res.json({ profile: mapUserPublic(updated.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/users/me/private', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `UPDATE users SET phone = ?, birthday = ?, emergency_contact = ?, updated_at = ? WHERE uid = ?`,
        args: [
          String(b.phone || '').slice(0, 32),
          String(b.birthday || '').slice(0, 32),
          String(b.emergencyContact || '').slice(0, 160),
          now,
          req.user!.uid,
        ],
      });
      const updated = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [req.user!.uid] });
      res.json({ privateInfo: mapUserPrivate(updated.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/admin/users', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const schema = z.object({
      displayName: z.string().min(2).max(80),
      email: z.string().email().max(200),
      username: z.string().min(2).max(40),
      password: z.string().min(6).max(120),
      phone: z.string().max(32).optional(),
      role: z.enum(['super_admin', 'member', 'guest']).optional().default('member'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid member details.' });
      return;
    }
    try {
      const db = getDb();
      const uid = newId('usr');
      const now = new Date().toISOString();
      await db.execute({
        sql: `INSERT INTO users (uid, email, username, display_name, password_hash, role, status, phone, joined_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        args: [
          uid,
          parsed.data.email.trim().toLowerCase(),
          parsed.data.username.trim().toLowerCase(),
          parsed.data.displayName.trim(),
          hashPassword(parsed.data.password),
          parsed.data.role,
          parsed.data.phone || '',
          now,
          now,
        ],
      });
      const r = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [uid] });
      res.status(201).json({ profile: mapUserPublic(r.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err, 'Could not add member (email or username may already exist).');
    }
  });

  app.patch('/api/admin/users/:uid', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const uid = req.params.uid;
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [uid] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      await db.execute({
        sql: `UPDATE users SET display_name = ?, role = ?, status = ?, updated_at = ? WHERE uid = ?`,
        args: [
          typeof b.displayName === 'string' && b.displayName.trim() ? b.displayName.trim().slice(0, 80) : String(cur.display_name),
          b.role === 'super_admin' || b.role === 'member' || b.role === 'guest' ? b.role : String(cur.role),
          b.status === 'active' || b.status === 'inactive' ? b.status : String(cur.status),
          new Date().toISOString(),
          uid,
        ],
      });
      const updated = await db.execute({ sql: `SELECT * FROM users WHERE uid = ? LIMIT 1`, args: [uid] });
      res.json({ profile: mapUserPublic(updated.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/admin/users/:uid', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    if (req.params.uid === req.user!.uid) {
      res.status(400).json({ error: 'You cannot delete your own Super Admin account.' });
      return;
    }
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM sessions WHERE uid = ?`, args: [req.params.uid] });
      await db.execute({ sql: `DELETE FROM users WHERE uid = ?`, args: [req.params.uid] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // -------------------------------------------------------
  // DASHBOARD AGGREGATE (Single Fast Query)
  // -------------------------------------------------------
  app.get('/api/dashboard/:tourId', requireAuth, async (req: AuthedRequest, res: Response) => {
    const tourId = req.params.tourId || DEFAULT_TOUR_ID;
    try {
      const db = getDb();
      const [tRes, iRes, aRes, mRes, actRes, eRes, uRes, gRes] = await Promise.all([
        db.execute({ sql: `SELECT * FROM tours WHERE id = ? LIMIT 1`, args: [tourId] }),
        db.execute({ sql: `SELECT * FROM itinerary WHERE tour_id = ? ORDER BY sort_order ASC LIMIT 20`, args: [tourId] }),
        db.execute({ sql: `SELECT * FROM announcements WHERE tour_id = ? ORDER BY created_at DESC LIMIT 6`, args: [tourId] }),
        db.execute({ sql: `SELECT * FROM media WHERE is_deleted = 0 ORDER BY uploaded_at DESC LIMIT 40`, args: [] }),
        db.execute({ sql: `SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 8`, args: [] }),
        db.execute({ sql: `SELECT * FROM expenses WHERE tour_id = ? ORDER BY created_at DESC LIMIT 30`, args: [tourId] }),
        db.execute({ sql: `SELECT COUNT(*) as cnt FROM users`, args: [] }),
        db.execute({ sql: `SELECT * FROM groups_tbl ORDER BY last_message_at DESC LIMIT 20`, args: [] }),
      ]);
      res.json({
        tour: tRes.rows[0] ? mapTour(tRes.rows[0] as unknown as Row) : null,
        itinerary: (iRes.rows as unknown as Row[]).map(mapItinerary),
        announcements: (aRes.rows as unknown as Row[]).map(mapAnnouncement),
        media: (mRes.rows as unknown as Row[]).map(mapMedia),
        activities: (actRes.rows as unknown as Row[]).map(mapActivity),
        expenses: (eRes.rows as unknown as Row[]).map(mapExpense),
        memberCount: Number((uRes.rows[0] as unknown as Row)?.cnt || 0),
        groups: (gRes.rows as unknown as Row[]).map(mapGroup),
      });
    } catch (err) {
      handleRouteError(res, err, 'Failed to load dashboard.');
    }
  });

  // -------------------------------------------------------
  // TOURS & SUBCOLLECTIONS
  // -------------------------------------------------------
  app.get('/api/tours', requireAuth, async (_req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM tours ORDER BY created_at DESC LIMIT 30`, args: [] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapTour) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/tours/:tourId', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM tours WHERE id = ? LIMIT 1`, args: [req.params.tourId] });
      res.json({ item: r.rows[0] ? mapTour(r.rows[0] as unknown as Row) : null });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/tours/:tourId', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const tourId = req.params.tourId;
    const b = req.body || {};
    const now = new Date().toISOString();
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM tours WHERE id = ? LIMIT 1`, args: [tourId] });
      const cur = (curRes.rows[0] as unknown as Row | undefined) || {};
      await db.execute({
        sql: `INSERT INTO tours (id, title, location, cover_image, start_date, end_date, progress, description, hotel_info, meeting_point, travel_details, emergency_info, tour_rules, total_budget, status, created_by, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                location = excluded.location,
                cover_image = excluded.cover_image,
                start_date = excluded.start_date,
                end_date = excluded.end_date,
                progress = excluded.progress,
                description = excluded.description,
                hotel_info = excluded.hotel_info,
                meeting_point = excluded.meeting_point,
                travel_details = excluded.travel_details,
                emergency_info = excluded.emergency_info,
                tour_rules = excluded.tour_rules,
                total_budget = excluded.total_budget,
                status = excluded.status,
                updated_at = excluded.updated_at`,
        args: [
          tourId,
          String(b.title ?? cur.title ?? 'Wayanad Friends Trip').slice(0, 120),
          String(b.location ?? cur.location ?? 'Wayanad, Kerala, India').slice(0, 120),
          String(b.coverImage ?? cur.cover_image ?? '').slice(0, 1000),
          String(b.startDate ?? cur.start_date ?? '2026-12-22').slice(0, 40),
          String(b.endDate ?? cur.end_date ?? '2026-12-23').slice(0, 40),
          Math.max(0, Math.min(100, Number(b.progress ?? cur.progress ?? 0))),
          String(b.description ?? cur.description ?? '').slice(0, 2000),
          String(b.hotelInfo ?? cur.hotel_info ?? '').slice(0, 1000),
          String(b.meetingPoint ?? cur.meeting_point ?? '').slice(0, 500),
          String(b.travelDetails ?? cur.travel_details ?? '').slice(0, 1000),
          String(b.emergencyInfo ?? cur.emergency_info ?? '').slice(0, 1000),
          String(b.tourRules ?? cur.tour_rules ?? '').slice(0, 2000),
          Number(b.totalBudget ?? cur.total_budget ?? 84000) || 84000,
          String(b.status ?? cur.status ?? 'upcoming'),
          String(cur.created_by ?? req.user!.uid),
          String(cur.created_at ?? now),
          now,
        ],
      });
      const r = await db.execute({ sql: `SELECT * FROM tours WHERE id = ? LIMIT 1`, args: [tourId] });
      broadcastEvent({ type: 'data_changed', resource: 'tours' });
      res.json({ item: mapTour(r.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/tours/:tourId/bootstrap', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const tourId = req.params.tourId || DEFAULT_TOUR_ID;
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT OR IGNORE INTO tours (id, title, location, cover_image, start_date, end_date, progress, description, hotel_info, meeting_point, travel_details, emergency_info, tour_rules, total_budget, status, created_by, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          tourId,
          'Wayanad Friends Trip',
          'Wayanad, Kerala, India',
          '/src/assets/images/wayanad_hero_splash_1797785514129.jpg',
          '2026-12-22',
          '2026-12-23',
          35,
          'Two unforgettable days through misty tea gardens, waterfalls, caves, and mountain dams in Wayanad.',
          'Vythiri Mist Resort, Kalpetta — Check-in 1:30 PM',
          'Kozhikode Railway Station Gate 1 (6:30 AM sharp)',
          'AC Tempo Traveller (28-seater)',
          'Coordinator: +91 98765 00000 · Kerala Police: 112 · Ambulance: 108',
          'Stay with the group on treks, keep locations clean, and carry ID proof.',
          84000,
          'upcoming',
          req.user!.uid,
          now,
          now,
        ],
      });
      await db.execute({
        sql: `INSERT OR IGNORE INTO groups_tbl (id, name, description, is_main_group, pinned_message, created_by, last_message_text, last_message_at, member_count, created_at)
              VALUES (?, ?, ?, 1, ?, ?, ?, ?, 1, ?)`,
        args: [
          'wayanad-main-group',
          'Afnan Friends',
          'Official Afnan Friends group — updates, polls, and shared moments.',
          'Welcome to Afnan Friends! Check Itinerary & Live Map before departure.',
          req.user!.uid,
          'Welcome aboard! Upload your roadmap or photos anytime.',
          now,
          now,
        ],
      });
      await addActivityLog(req.user!.uid, req.user!.displayName, 'Initialized the Wayanad Friends Trip starter plan.', 'tour', req.user!.photoURL);
      broadcastEvent({ type: 'data_changed', resource: 'tours' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Routes CRUD
  app.get('/api/tours/:tourId/routes', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM routes WHERE tour_id = ? ORDER BY sort_order ASC`, args: [req.params.tourId] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapRoute) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/tours/:tourId/routes', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('rt');
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO routes (id, tour_id, name, address, lat, lng, category, distance_label, eta_label, notes, sort_order, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          req.params.tourId,
          String(b.name || '').slice(0, 120),
          String(b.address || '').slice(0, 240),
          Number(b.lat) || 0,
          Number(b.lng) || 0,
          String(b.category || 'attraction'),
          String(b.distanceLabel || '').slice(0, 40),
          String(b.etaLabel || '').slice(0, 40),
          String(b.notes || '').slice(0, 500),
          Number(b.order) || 1,
          now,
        ],
      });
      const r = await db.execute({ sql: `SELECT * FROM routes WHERE id = ?`, args: [id] });
      broadcastEvent({ type: 'data_changed', resource: 'routes' });
      res.status(201).json({ item: mapRoute(r.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/tours/:tourId/routes/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM routes WHERE id = ? AND tour_id = ? LIMIT 1`, args: [req.params.id, req.params.tourId] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Stop not found.' });
        return;
      }
      await db.execute({
        sql: `UPDATE routes SET name = ?, address = ?, lat = ?, lng = ?, category = ?, distance_label = ?, eta_label = ?, notes = ?, sort_order = ?, updated_at = ? WHERE id = ?`,
        args: [
          String(b.name ?? cur.name).slice(0, 120),
          String(b.address ?? cur.address ?? '').slice(0, 240),
          Number(b.lat ?? cur.lat),
          Number(b.lng ?? cur.lng),
          String(b.category ?? cur.category),
          String(b.distanceLabel ?? cur.distance_label ?? '').slice(0, 40),
          String(b.etaLabel ?? cur.eta_label ?? '').slice(0, 40),
          String(b.notes ?? cur.notes ?? '').slice(0, 500),
          Number(b.order ?? cur.sort_order),
          new Date().toISOString(),
          req.params.id,
        ],
      });
      broadcastEvent({ type: 'data_changed', resource: 'routes' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/tours/:tourId/routes/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM routes WHERE id = ? AND tour_id = ?`, args: [req.params.id, req.params.tourId] });
      broadcastEvent({ type: 'data_changed', resource: 'routes' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Itinerary CRUD
  app.get('/api/tours/:tourId/itinerary', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM itinerary WHERE tour_id = ? ORDER BY sort_order ASC`, args: [req.params.tourId] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapItinerary) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/tours/:tourId/itinerary', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('itin');
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO itinerary (id, tour_id, day, date_label, time, title, location, notes, category, completed, sort_order, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          id,
          req.params.tourId,
          Math.max(1, Number(b.day) || 1),
          String(b.dateLabel || `Day ${Number(b.day) || 1}`).slice(0, 40),
          String(b.time || '09:00 AM').slice(0, 30),
          String(b.title || '').slice(0, 120),
          String(b.location || '').slice(0, 160),
          String(b.notes || '').slice(0, 600),
          String(b.category || 'attraction'),
          b.completed ? 1 : 0,
          Number(b.order) || 1,
          now,
        ],
      });
      const r = await db.execute({ sql: `SELECT * FROM itinerary WHERE id = ?`, args: [id] });
      broadcastEvent({ type: 'data_changed', resource: 'itinerary' });
      res.status(201).json({ item: mapItinerary(r.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/tours/:tourId/itinerary/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM itinerary WHERE id = ? AND tour_id = ? LIMIT 1`, args: [req.params.id, req.params.tourId] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Itinerary item not found.' });
        return;
      }
      await db.execute({
        sql: `UPDATE itinerary SET completed = ?, title = ?, time = ?, location = ?, notes = ?, updated_at = ? WHERE id = ?`,
        args: [
          typeof b.completed === 'boolean' ? (b.completed ? 1 : 0) : Number(cur.completed),
          String(b.title ?? cur.title).slice(0, 120),
          String(b.time ?? cur.time).slice(0, 30),
          String(b.location ?? cur.location ?? '').slice(0, 160),
          String(b.notes ?? cur.notes ?? '').slice(0, 600),
          new Date().toISOString(),
          req.params.id,
        ],
      });
      broadcastEvent({ type: 'data_changed', resource: 'itinerary' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/tours/:tourId/itinerary/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM itinerary WHERE id = ? AND tour_id = ?`, args: [req.params.id, req.params.tourId] });
      broadcastEvent({ type: 'data_changed', resource: 'itinerary' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Apply AI-parsed roadmap atomically to Turso (routes + itinerary + tour metadata)
  app.post('/api/tours/:tourId/roadmap/apply', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const tourId = req.params.tourId || DEFAULT_TOUR_ID;
    const b = req.body || {};
    const replaceExisting = Boolean(b.replaceExisting);
    const stops = Array.isArray(b.stops) ? b.stops : [];
    const itinerary = Array.isArray(b.itinerary) ? b.itinerary : [];
    const now = new Date().toISOString();
    try {
      const db = getDb();
      const stmts = [];
      let routeOffset = 0;
      let itinOffset = 0;

      if (replaceExisting) {
        stmts.push({ sql: `DELETE FROM routes WHERE tour_id = ?`, args: [tourId] });
        stmts.push({ sql: `DELETE FROM itinerary WHERE tour_id = ?`, args: [tourId] });
      } else {
        const rc = await db.execute({ sql: `SELECT COUNT(*) as cnt FROM routes WHERE tour_id = ?`, args: [tourId] });
        const ic = await db.execute({ sql: `SELECT COUNT(*) as cnt FROM itinerary WHERE tour_id = ?`, args: [tourId] });
        routeOffset = Number((rc.rows[0] as unknown as Row)?.cnt || 0);
        itinOffset = Number((ic.rows[0] as unknown as Row)?.cnt || 0);
      }

      stops.forEach((s: Record<string, unknown>, idx: number) => {
        stmts.push({
          sql: `INSERT INTO routes (id, tour_id, name, address, lat, lng, category, distance_label, eta_label, notes, sort_order, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            newId('rt'),
            tourId,
            String(s.name || `Stop ${idx + 1}`).slice(0, 120),
            String(s.address || '').slice(0, 240),
            Number(s.lat) || 11.5854,
            Number(s.lng) || 76.092,
            String(s.category || 'attraction'),
            String(s.distanceLabel || '').slice(0, 40),
            String(s.etaLabel || '').slice(0, 40),
            String(s.notes || '').slice(0, 500),
            routeOffset + idx + 1,
            now,
          ],
        });
      });

      itinerary.forEach((it: Record<string, unknown>, idx: number) => {
        stmts.push({
          sql: `INSERT INTO itinerary (id, tour_id, day, date_label, time, title, location, notes, category, completed, sort_order, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          args: [
            newId('itin'),
            tourId,
            Math.max(1, Number(it.day) || 1),
            String(it.dateLabel || `Day ${Number(it.day) || 1}`).slice(0, 40),
            String(it.time || '09:00 AM').slice(0, 30),
            String(it.title || 'Trip Stop').slice(0, 120),
            String(it.location || '').slice(0, 160),
            String(it.notes || '').slice(0, 600),
            String(it.category || 'attraction'),
            itinOffset + idx + 1,
            now,
          ],
        });
      });

      if (b.tourTitle || b.location || b.startDate || b.endDate || b.summary) {
        stmts.push({
          sql: `INSERT INTO tours (id, title, location, cover_image, start_date, end_date, progress, description, status, created_by, created_at, updated_at)
                VALUES (?, ?, ?, '/src/assets/images/wayanad_hero_splash_1797785514129.jpg', ?, ?, 35, ?, 'upcoming', ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  title = COALESCE(NULLIF(excluded.title, ''), tours.title),
                  location = COALESCE(NULLIF(excluded.location, ''), tours.location),
                  start_date = COALESCE(NULLIF(excluded.start_date, ''), tours.start_date),
                  end_date = COALESCE(NULLIF(excluded.end_date, ''), tours.end_date),
                  description = COALESCE(NULLIF(excluded.description, ''), tours.description),
                  updated_at = excluded.updated_at`,
          args: [
            tourId,
            String(b.tourTitle || '').slice(0, 120),
            String(b.location || '').slice(0, 120),
            String(b.startDate || '').slice(0, 40),
            String(b.endDate || '').slice(0, 40),
            String(b.summary || '').slice(0, 2000),
            req.user!.uid,
            now,
            now,
          ],
        });
      }

      if (stmts.length > 0) await db.batch(stmts, 'write');
      await addActivityLog(req.user!.uid, req.user!.displayName, `Uploaded roadmap (${stops.length} stops, ${itinerary.length} plans).`, 'route', req.user!.photoURL);
      broadcastEvent({ type: 'data_changed', resource: 'routes' });
      res.json({ ok: true, appliedStops: stops.length, appliedItinerary: itinerary.length });
    } catch (err) {
      handleRouteError(res, err, 'Failed to apply roadmap.');
    }
  });

  // Expenses, Announcements, Checklist
  app.get('/api/tours/:tourId/expenses', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM expenses WHERE tour_id = ? ORDER BY created_at DESC`, args: [req.params.tourId] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapExpense) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/tours/:tourId/expenses', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('exp');
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO expenses (id, tour_id, title, category, amount, paid_by, created_by, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, req.params.tourId, String(b.title || '').slice(0, 120), String(b.category || 'misc'), Number(b.amount) || 0, req.user!.displayName, req.user!.uid, now],
      });
      await addActivityLog(req.user!.uid, req.user!.displayName, `Logged expense "${String(b.title || '').slice(0, 60)}" (₹${Number(b.amount) || 0})`, 'tour', req.user!.photoURL);
      res.status(201).json({ id });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/tours/:tourId/expenses/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      if (req.user!.isAdmin) {
        await db.execute({ sql: `DELETE FROM expenses WHERE id = ?`, args: [req.params.id] });
      } else {
        await db.execute({ sql: `DELETE FROM expenses WHERE id = ? AND created_by = ?`, args: [req.params.id, req.user!.uid] });
      }
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/tours/:tourId/announcements', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM announcements WHERE tour_id = ? ORDER BY created_at DESC`, args: [req.params.tourId] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapAnnouncement) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/tours/:tourId/announcements', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('ann');
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO announcements (id, tour_id, title, body, priority, author_id, author_name, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, req.params.tourId, String(b.title || '').slice(0, 140), String(b.body || '').slice(0, 2000), String(b.priority || 'normal'), req.user!.uid, req.user!.displayName, now],
      });
      res.status(201).json({ id });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/tours/:tourId/announcements/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM announcements WHERE id = ?`, args: [req.params.id] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/tours/:tourId/checklist', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM checklist WHERE tour_id = ?`, args: [req.params.tourId] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapChecklist) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/tours/:tourId/checklist', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('chk');
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO checklist (id, tour_id, label, category, packed, updated_at) VALUES (?, ?, ?, ?, 0, ?)`,
        args: [id, req.params.tourId, String(b.label || '').slice(0, 120), String(b.category || 'Essentials').slice(0, 60), new Date().toISOString()],
      });
      res.status(201).json({ id });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/tours/:tourId/checklist/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({
        sql: `UPDATE checklist SET packed = ?, updated_at = ? WHERE id = ?`,
        args: [req.body?.packed ? 1 : 0, new Date().toISOString(), req.params.id],
      });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/tours/:tourId/checklist/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM checklist WHERE id = ?`, args: [req.params.id] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // -------------------------------------------------------
  // MEDIA, COMMENTS, ALBUMS, FACE PROFILES (Turso + ImageKit)
  // -------------------------------------------------------
  app.get('/api/media', async (req: Request, res: Response) => {
    if (!isTursoConfigured()) {
      res.json({ items: [] });
      return;
    }
    const user = await verifySessionBearer(req.headers.authorization);
    const lim = Math.min(2000, Math.max(1, Number(req.query.limit) || 250));
    try {
      await ensureSchema();
      const db = getDb();
      const r = user
        ? await db.execute({ sql: `SELECT * FROM media ORDER BY uploaded_at DESC LIMIT ?`, args: [lim] })
        : await db.execute({ sql: `SELECT * FROM media WHERE is_public = 1 AND is_deleted = 0 ORDER BY uploaded_at DESC LIMIT ?`, args: [lim] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapMedia) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/media', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('med');
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO media (id, tour_id, title, url, hd_url, file_id, media_type, mime_type, original_name, album_id, uploader_id, uploader_name, uploader_photo, size_bytes, caption, location_name, tags_json, face_labels_json, detected_faces_count, favorite_by_json, likes_count, comments_count, is_contest_entry, contest_votes, is_public, is_deleted, uploaded_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, ?, 0, ?)`,
        args: [
          id,
          String(b.tourId || DEFAULT_TOUR_ID),
          String(b.title || '').slice(0, 160),
          String(b.url || '').slice(0, 1000),
          String(b.hdUrl || b.url || '').slice(0, 1000),
          String(b.fileId || '').slice(0, 128),
          b.mediaType === 'video' ? 'video' : 'photo',
          String(b.mimeType || 'image/jpeg').slice(0, 120),
          String(b.originalName || '').slice(0, 160),
          String(b.albumId || '').slice(0, 128),
          req.user!.uid,
          req.user!.displayName,
          req.user!.photoURL,
          Number(b.sizeBytes) || 0,
          String(b.caption || '').slice(0, 600),
          String(b.locationName || 'Wayanad, Kerala').slice(0, 120),
          JSON.stringify(Array.isArray(b.tags) ? b.tags.slice(0, 20) : []),
          JSON.stringify(Array.isArray(b.faceLabels) ? b.faceLabels.slice(0, 30) : []),
          Number(b.detectedFacesCount) || 0,
          '[]',
          b.isContestEntry ? 1 : 0,
          b.isPublic === false ? 0 : 1,
          now,
        ],
      });
      await addActivityLog(req.user!.uid, req.user!.displayName, `Uploaded ${String(b.originalName || 'a photo').slice(0, 80)} to gallery`, 'photo', req.user!.photoURL);
      const r = await db.execute({ sql: `SELECT * FROM media WHERE id = ?`, args: [id] });
      broadcastEvent({ type: 'data_changed', resource: 'media' });
      res.status(201).json({ item: mapMedia(r.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/media/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM media WHERE id = ? LIMIT 1`, args: [req.params.id] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }
      await db.execute({
        sql: `UPDATE media SET
                title = ?, caption = ?, location_name = ?, album_id = ?,
                tags_json = ?, face_labels_json = ?, detected_faces_count = ?,
                favorite_by_json = ?, likes_count = ?, contest_votes = ?,
                is_contest_entry = ?, is_public = ?, is_deleted = ?
              WHERE id = ?`,
        args: [
          String(b.title ?? cur.title ?? '').slice(0, 160),
          String(b.caption ?? cur.caption ?? '').slice(0, 600),
          String(b.locationName ?? cur.location_name ?? '').slice(0, 120),
          String(b.albumId ?? cur.album_id ?? '').slice(0, 128),
          JSON.stringify(Array.isArray(b.tags) ? b.tags : safeJsonParse(cur.tags_json, [])),
          JSON.stringify(Array.isArray(b.faceLabels) ? b.faceLabels : safeJsonParse(cur.face_labels_json, [])),
          Number(b.detectedFacesCount ?? cur.detected_faces_count ?? 0),
          JSON.stringify(Array.isArray(b.favoriteBy) ? b.favoriteBy : safeJsonParse(cur.favorite_by_json, [])),
          Number(b.likesCount ?? cur.likes_count ?? 0),
          Number(b.contestVotes ?? cur.contest_votes ?? 0),
          typeof b.isContestEntry === 'boolean' ? (b.isContestEntry ? 1 : 0) : Number(cur.is_contest_entry),
          typeof b.isPublic === 'boolean' ? (b.isPublic ? 1 : 0) : Number(cur.is_public),
          typeof b.isDeleted === 'boolean' ? (b.isDeleted ? 1 : 0) : Number(cur.is_deleted),
          req.params.id,
        ],
      });
      broadcastEvent({ type: 'data_changed', resource: 'media' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/media/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM media WHERE id = ? LIMIT 1`, args: [req.params.id] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Media item not found.' });
        return;
      }
      if (!req.user!.isAdmin && String(cur.uploader_id) !== req.user!.uid) {
        res.status(403).json({ error: 'You can only delete your own uploads.' });
        return;
      }
      if (cur.file_id) {
        await deleteFromImageKit(String(cur.file_id));
      }
      await db.execute({ sql: `DELETE FROM media_comments WHERE media_id = ?`, args: [req.params.id] });
      await db.execute({ sql: `DELETE FROM media WHERE id = ?`, args: [req.params.id] });
      broadcastEvent({ type: 'data_changed', resource: 'media' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/media/:id/comments', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM media_comments WHERE media_id = ? ORDER BY created_at ASC LIMIT 100`, args: [req.params.id] });
      res.json({
        items: (r.rows as unknown as Row[]).map((c) => ({
          id: String(c.id),
          authorId: String(c.author_id),
          authorName: String(c.author_name),
          text: String(c.text),
          createdAt: String(c.created_at),
        })),
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/media/:id/comments', requireAuth, async (req: AuthedRequest, res: Response) => {
    const text = String(req.body?.text || '').trim().slice(0, 600);
    if (!text) {
      res.status(400).json({ error: 'Comment cannot be empty.' });
      return;
    }
    try {
      const db = getDb();
      const id = newId('cmt');
      const now = new Date().toISOString();
      await db.execute({
        sql: `INSERT INTO media_comments (id, media_id, author_id, author_name, text, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [id, req.params.id, req.user!.uid, req.user!.displayName, text, now],
      });
      await db.execute({ sql: `UPDATE media SET comments_count = comments_count + 1 WHERE id = ?`, args: [req.params.id] });
      res.status(201).json({ id, authorId: req.user!.uid, authorName: req.user!.displayName, text, createdAt: now });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/albums', async (req: Request, res: Response) => {
    if (!isTursoConfigured()) {
      res.json({ items: [] });
      return;
    }
    const user = await verifySessionBearer(req.headers.authorization);
    try {
      await ensureSchema();
      const db = getDb();
      const r = user
        ? await db.execute({ sql: `SELECT * FROM albums ORDER BY created_at DESC LIMIT 80`, args: [] })
        : await db.execute({ sql: `SELECT * FROM albums WHERE is_public = 1 ORDER BY created_at DESC LIMIT 50`, args: [] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapAlbum) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/albums', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('alb');
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO albums (id, tour_id, name, description, cover_url, album_type, is_public, created_by, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, String(b.tourId || DEFAULT_TOUR_ID), String(b.name || 'Album').slice(0, 80), String(b.description || '').slice(0, 300), String(b.coverUrl || '').slice(0, 1000), String(b.albumType || 'common'), b.isPublic === false ? 0 : 1, req.user!.uid, now],
      });
      res.status(201).json({ id });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/face-profiles', requireAuth, async (_req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM face_profiles ORDER BY created_at DESC LIMIT 100`, args: [] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapFaceProfile) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/face-profiles', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('fp');
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO face_profiles (id, member_id, display_name, photo_url, visual_descriptor, consented, approved_by_admin, media_count, is_unknown, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        args: [id, String(b.memberId || ''), String(b.displayName || 'Person').slice(0, 80), String(b.photoURL || '').slice(0, 1000), String(b.visualDescriptor || '').slice(0, 600), b.consented ? 1 : 0, b.approvedByAdmin ? 1 : 0, b.isUnknown ? 1 : 0, new Date().toISOString()],
      });
      res.status(201).json({ id });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/face-profiles/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    try {
      const db = getDb();
      await db.execute({
        sql: `UPDATE face_profiles SET consented = ?, approved_by_admin = ?, is_unknown = ? WHERE id = ?`,
        args: [b.consented ? 1 : 0, b.approvedByAdmin ? 1 : 0, b.isUnknown ? 1 : 0, req.params.id],
      });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/face-profiles/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM face_profiles WHERE id = ?`, args: [req.params.id] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // -------------------------------------------------------
  // CONVERSATIONS, GROUPS, MESSAGES & POLLS
  // -------------------------------------------------------
  app.get('/api/conversations', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM conversations ORDER BY last_message_at DESC LIMIT 80`, args: [] });
      const items = (r.rows as unknown as Row[])
        .map(mapConversation)
        .filter((c) => c.participantIds.includes(req.user!.uid) || req.user!.isAdmin);
      res.json({ items });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/conversations', requireAuth, async (req: AuthedRequest, res: Response) => {
    const otherUid = String(req.body?.otherUid || '');
    if (!otherUid) {
      res.status(400).json({ error: 'Target member required.' });
      return;
    }
    const pair = [req.user!.uid, otherUid].sort();
    const id = `${pair[0]}_${pair[1]}`;
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT OR IGNORE INTO conversations (id, participant_ids_json, created_at) VALUES (?, ?, ?)`,
        args: [id, JSON.stringify(pair), now],
      });
      const r = await db.execute({ sql: `SELECT * FROM conversations WHERE id = ?`, args: [id] });
      res.status(201).json({ item: mapConversation(r.rows[0] as unknown as Row) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/conversations/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM conversations WHERE id = ? LIMIT 1`, args: [req.params.id] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      await db.execute({
        sql: `UPDATE conversations SET archived_by_json = ?, muted_by_json = ? WHERE id = ?`,
        args: [
          JSON.stringify(Array.isArray(b.archivedBy) ? b.archivedBy : safeJsonParse(cur.archived_by_json, [])),
          JSON.stringify(Array.isArray(b.mutedBy) ? b.mutedBy : safeJsonParse(cur.muted_by_json, [])),
          req.params.id,
        ],
      });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/groups', requireAuth, async (_req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM groups_tbl ORDER BY last_message_at DESC LIMIT 50`, args: [] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapGroup) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/groups', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('grp');
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO groups_tbl (id, name, description, is_main_group, created_by, member_count, created_at)
              VALUES (?, ?, ?, 0, ?, 1, ?)`,
        args: [id, String(b.name || 'New Group').slice(0, 100), String(b.description || '').slice(0, 400), req.user!.uid, now],
      });
      await db.execute({
        sql: `INSERT INTO group_members (group_id, uid, display_name, role, muted, joined_at) VALUES (?, ?, ?, 'admin', 0, ?)`,
        args: [id, req.user!.uid, req.user!.displayName, now],
      });
      broadcastEvent({ type: 'data_changed', resource: 'groups' });
      res.status(201).json({ id });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/groups/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM messages WHERE room_type = 'group' AND room_id = ?`, args: [req.params.id] });
      await db.execute({ sql: `DELETE FROM polls WHERE group_id = ?`, args: [req.params.id] });
      await db.execute({ sql: `DELETE FROM group_members WHERE group_id = ?`, args: [req.params.id] });
      await db.execute({ sql: `DELETE FROM groups_tbl WHERE id = ?`, args: [req.params.id] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/rooms/:roomType/:roomId/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
    const roomType = req.params.roomType === 'dm' ? 'dm' : 'group';
    const roomId = req.params.roomId;
    try {
      const db = getDb();
      const r = await db.execute({
        sql: `SELECT * FROM messages WHERE room_type = ? AND room_id = ? ORDER BY created_at ASC LIMIT 200`,
        args: [roomType, roomId],
      });
      res.json({ items: (r.rows as unknown as Row[]).map(mapMessage) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/rooms/:roomType/:roomId/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
    const roomType = req.params.roomType === 'dm' ? 'dm' : 'group';
    const roomId = req.params.roomId;
    const b = req.body || {};
    const id = newId('msg');
    const now = new Date().toISOString();
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO messages (id, room_type, room_id, sender_id, sender_name, sender_photo, text, media_url, media_type, media_name, media_size, attachments_json, gallery_media_id, reply_to_id, reply_to_text, forwarded, pinned, edited, deleted, reactions_json, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, '{}', ?)`,
        args: [
          id,
          roomType,
          roomId,
          req.user!.uid,
          req.user!.displayName,
          req.user!.photoURL,
          String(b.text || '').slice(0, 4000),
          String(b.mediaUrl || '').slice(0, 1000),
          String(b.mediaType || 'none'),
          String(b.mediaName || '').slice(0, 160),
          Number(b.mediaSize) || 0,
          JSON.stringify(Array.isArray(b.attachments) ? b.attachments.slice(0, 10) : []),
          String(b.galleryMediaId || '').slice(0, 128),
          String(b.replyToId || '').slice(0, 128),
          String(b.replyToText || '').slice(0, 200),
          b.forwarded ? 1 : 0,
          now,
        ],
      });
      const preview = String(b.text || (b.mediaName ? `Attachment: ${b.mediaName}` : 'New message')).slice(0, 280);
      if (roomType === 'dm') {
        await db.execute({
          sql: `UPDATE conversations SET last_message_text = ?, last_message_at = ?, last_sender_id = ? WHERE id = ?`,
          args: [preview, now, req.user!.uid, roomId],
        });
      } else {
        await db.execute({
          sql: `UPDATE groups_tbl SET last_message_text = ?, last_message_at = ? WHERE id = ?`,
          args: [preview, now, roomId],
        });
      }
      broadcastEvent({ type: 'message_ping', roomType, roomId, senderId: req.user!.uid, senderName: req.user!.displayName, preview });
      res.status(201).json({ id, createdAt: now });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/rooms/:roomType/:roomId/messages/:msgId', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM messages WHERE id = ? LIMIT 1`, args: [req.params.msgId] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Message not found.' });
        return;
      }
      await db.execute({
        sql: `UPDATE messages SET text = ?, edited = ?, deleted = ?, pinned = ?, reactions_json = ?, updated_at = ? WHERE id = ?`,
        args: [
          typeof b.text === 'string' ? b.text.slice(0, 4000) : String(cur.text || ''),
          b.edited ? 1 : Number(cur.edited),
          b.deleted ? 1 : Number(cur.deleted),
          typeof b.pinned === 'boolean' ? (b.pinned ? 1 : 0) : Number(cur.pinned),
          JSON.stringify(b.reactions && typeof b.reactions === 'object' ? b.reactions : safeJsonParse(cur.reactions_json, {})),
          new Date().toISOString(),
          req.params.msgId,
        ],
      });
      broadcastEvent({ type: 'data_changed', resource: 'messages', roomId: req.params.roomId });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/groups/:groupId/polls', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM polls WHERE group_id = ? ORDER BY created_at DESC LIMIT 30`, args: [req.params.groupId] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapPoll) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/groups/:groupId/polls', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    const id = newId('poll');
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO polls (id, group_id, question, options_json, votes_json, created_by, creator_name, closed, created_at)
              VALUES (?, ?, ?, ?, '{}', ?, ?, 0, ?)`,
        args: [id, req.params.groupId, String(b.question || '').slice(0, 240), JSON.stringify(Array.isArray(b.options) ? b.options.slice(0, 10) : []), req.user!.uid, req.user!.displayName, new Date().toISOString()],
      });
      broadcastEvent({ type: 'data_changed', resource: 'polls', roomId: req.params.groupId });
      res.status(201).json({ id });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/groups/:groupId/polls/:pollId', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    try {
      const db = getDb();
      const curRes = await db.execute({ sql: `SELECT * FROM polls WHERE id = ? LIMIT 1`, args: [req.params.pollId] });
      const cur = curRes.rows[0] as unknown as Row | undefined;
      if (!cur) {
        res.status(404).json({ error: 'Poll not found.' });
        return;
      }
      const votes = safeJsonParse<Record<string, string>>(cur.votes_json, {});
      if (typeof b.optionId === 'string') votes[req.user!.uid] = b.optionId;
      await db.execute({
        sql: `UPDATE polls SET votes_json = ?, closed = ? WHERE id = ?`,
        args: [JSON.stringify(votes), typeof b.closed === 'boolean' ? (b.closed ? 1 : 0) : Number(cur.closed), req.params.pollId],
      });
      broadcastEvent({ type: 'data_changed', resource: 'polls', roomId: req.params.groupId });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // -------------------------------------------------------
  // LOCATIONS, NOTIFICATIONS, ACTIVITY LOGS
  // -------------------------------------------------------
  app.get('/api/locations', requireAuth, async (_req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM locations WHERE sharing_enabled = 1 LIMIT 60`, args: [] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapLocation) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.put('/api/locations/me', requireAuth, async (req: AuthedRequest, res: Response) => {
    const b = req.body || {};
    try {
      const db = getDb();
      await db.execute({
        sql: `INSERT INTO locations (uid, display_name, photo_url, lat, lng, heading, speed_kmh, status_note, sharing_enabled, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(uid) DO UPDATE SET
                display_name = excluded.display_name, photo_url = excluded.photo_url,
                lat = excluded.lat, lng = excluded.lng, heading = excluded.heading,
                speed_kmh = excluded.speed_kmh, status_note = excluded.status_note,
                sharing_enabled = excluded.sharing_enabled, updated_at = excluded.updated_at`,
        args: [
          req.user!.uid,
          req.user!.displayName,
          req.user!.photoURL,
          Number(b.lat) || 0,
          Number(b.lng) || 0,
          Number(b.heading) || 0,
          Number(b.speedKmh) || 0,
          String(b.statusNote || 'On the way...').slice(0, 120),
          b.sharingEnabled === false ? 0 : 1,
          new Date().toISOString(),
        ],
      });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/locations/me', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM locations WHERE uid = ?`, args: [req.user!.uid] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/notifications', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      const r = await db.execute({
        sql: `SELECT * FROM notifications WHERE recipient_id = ? ORDER BY created_at DESC LIMIT 80`,
        args: [req.user!.uid],
      });
      res.json({ items: (r.rows as unknown as Row[]).map(mapNotification) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `UPDATE notifications SET read = 1 WHERE recipient_id = ?`, args: [req.user!.uid] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.patch('/api/notifications/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({
        sql: `UPDATE notifications SET read = ? WHERE id = ? AND recipient_id = ?`,
        args: [req.body?.read ? 1 : 0, req.params.id, req.user!.uid],
      });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/notifications/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM notifications WHERE id = ? AND recipient_id = ?`, args: [req.params.id, req.user!.uid] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/notifications', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const db = getDb();
      await db.execute({ sql: `DELETE FROM notifications WHERE recipient_id = ?`, args: [req.user!.uid] });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.get('/api/activity-logs', requireAuth, async (req: AuthedRequest, res: Response) => {
    const lim = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    try {
      const db = getDb();
      const r = await db.execute({ sql: `SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT ?`, args: [lim] });
      res.json({ items: (r.rows as unknown as Row[]).map(mapActivity) });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.post('/api/activity-logs', requireAuth, async (req: AuthedRequest, res: Response) => {
    await addActivityLog(req.user!.uid, req.user!.displayName, String(req.body?.action || ''), String(req.body?.category || 'tour'), req.user!.photoURL);
    res.json({ ok: true });
  });
}
