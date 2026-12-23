import crypto from 'crypto';
import { createClient, type Client, type InValue } from '@libsql/client';

let cachedClient: Client | null = null;
let cachedUrl = '';
let schemaInitialized = false;

export function isTursoConfigured(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL?.trim() && process.env.TURSO_AUTH_TOKEN?.trim());
}

export function getTursoConfigStatus() {
  const url = process.env.TURSO_DATABASE_URL?.trim() || '';
  const token = process.env.TURSO_AUTH_TOKEN?.trim() || '';
  return {
    configured: Boolean(url && token),
    hasUrl: Boolean(url),
    hasToken: Boolean(token),
  };
}

export function getDb(): Client {
  const url = process.env.TURSO_DATABASE_URL?.trim() || '';
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || '';
  if (!url || !authToken) {
    throw new Error('Turso database is not configured yet. Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Secrets.');
  }
  if (!cachedClient || cachedUrl !== url) {
    cachedClient = createClient({ url, authToken });
    cachedUrl = url;
    schemaInitialized = false;
  }
  return cachedClient;
}

export async function ensureSchema(): Promise<void> {
  if (!isTursoConfigured()) return;
  if (schemaInitialized) return;

  const db = getDb();
  const statements: string[] = [
    `CREATE TABLE IF NOT EXISTS users (
      uid TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'active',
      bio TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      birthday TEXT DEFAULT '',
      emergency_contact TEXT DEFAULT '',
      location_sharing_enabled INTEGER NOT NULL DEFAULT 0,
      face_consent INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid)`,
    `CREATE TABLE IF NOT EXISTS settings (
      id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS tours (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      location TEXT NOT NULL,
      cover_image TEXT DEFAULT '',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      description TEXT DEFAULT '',
      hotel_info TEXT DEFAULT '',
      meeting_point TEXT DEFAULT '',
      travel_details TEXT DEFAULT '',
      emergency_info TEXT DEFAULT '',
      tour_rules TEXT DEFAULT '',
      total_budget REAL DEFAULT 84000,
      status TEXT NOT NULL DEFAULT 'upcoming',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS itinerary (
      id TEXT PRIMARY KEY,
      tour_id TEXT NOT NULL,
      day INTEGER NOT NULL,
      date_label TEXT NOT NULL,
      time TEXT NOT NULL,
      title TEXT NOT NULL,
      location TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      category TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_itinerary_tour ON itinerary(tour_id)`,
    `CREATE TABLE IF NOT EXISTS routes (
      id TEXT PRIMARY KEY,
      tour_id TEXT NOT NULL,
      name TEXT NOT NULL,
      address TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      category TEXT NOT NULL,
      distance_label TEXT DEFAULT '',
      eta_label TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_routes_tour ON routes(tour_id)`,
    `CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      tour_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      paid_by TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_expenses_tour ON expenses(tour_id)`,
    `CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      tour_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_announcements_tour ON announcements(tour_id)`,
    `CREATE TABLE IF NOT EXISTS checklist (
      id TEXT PRIMARY KEY,
      tour_id TEXT NOT NULL,
      label TEXT NOT NULL,
      category TEXT DEFAULT 'Essentials',
      packed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_checklist_tour ON checklist(tour_id)`,
    `CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      tour_id TEXT NOT NULL,
      title TEXT DEFAULT '',
      url TEXT NOT NULL,
      hd_url TEXT DEFAULT '',
      file_id TEXT DEFAULT '',
      media_type TEXT NOT NULL DEFAULT 'photo',
      mime_type TEXT DEFAULT 'image/jpeg',
      original_name TEXT DEFAULT '',
      album_id TEXT DEFAULT '',
      uploader_id TEXT NOT NULL,
      uploader_name TEXT NOT NULL,
      uploader_photo TEXT DEFAULT '',
      size_bytes INTEGER DEFAULT 0,
      caption TEXT DEFAULT '',
      location_name TEXT DEFAULT '',
      tags_json TEXT DEFAULT '[]',
      face_labels_json TEXT DEFAULT '[]',
      detected_faces_count INTEGER DEFAULT 0,
      favorite_by_json TEXT DEFAULT '[]',
      likes_count INTEGER NOT NULL DEFAULT 0,
      comments_count INTEGER NOT NULL DEFAULT 0,
      is_contest_entry INTEGER NOT NULL DEFAULT 0,
      contest_votes INTEGER NOT NULL DEFAULT 0,
      is_public INTEGER NOT NULL DEFAULT 1,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      uploaded_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_media_uploaded_at ON media(uploaded_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_media_public ON media(is_public, is_deleted)`,
    `CREATE TABLE IF NOT EXISTS media_comments (
      id TEXT PRIMARY KEY,
      media_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_media_comments_media ON media_comments(media_id)`,
    `CREATE TABLE IF NOT EXISTS albums (
      id TEXT PRIMARY KEY,
      tour_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      album_type TEXT NOT NULL DEFAULT 'common',
      is_public INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS face_profiles (
      id TEXT PRIMARY KEY,
      member_id TEXT DEFAULT '',
      display_name TEXT NOT NULL,
      photo_url TEXT DEFAULT '',
      visual_descriptor TEXT DEFAULT '',
      consented INTEGER NOT NULL DEFAULT 0,
      approved_by_admin INTEGER NOT NULL DEFAULT 0,
      media_count INTEGER DEFAULT 0,
      is_unknown INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      participant_ids_json TEXT NOT NULL,
      last_message_text TEXT DEFAULT '',
      last_message_at TEXT DEFAULT '',
      last_sender_id TEXT DEFAULT '',
      archived_by_json TEXT DEFAULT '[]',
      muted_by_json TEXT DEFAULT '[]',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS groups_tbl (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      is_main_group INTEGER NOT NULL DEFAULT 0,
      pinned_message TEXT DEFAULT '',
      created_by TEXT NOT NULL,
      last_message_text TEXT DEFAULT '',
      last_message_at TEXT DEFAULT '',
      member_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT 'member',
      muted INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (group_id, uid)
    )`,
    `CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      room_type TEXT NOT NULL,
      room_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_photo TEXT DEFAULT '',
      text TEXT DEFAULT '',
      media_url TEXT DEFAULT '',
      media_type TEXT NOT NULL DEFAULT 'none',
      media_name TEXT DEFAULT '',
      media_size INTEGER DEFAULT 0,
      attachments_json TEXT DEFAULT '[]',
      gallery_media_id TEXT DEFAULT '',
      reply_to_id TEXT DEFAULT '',
      reply_to_text TEXT DEFAULT '',
      forwarded INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      edited INTEGER NOT NULL DEFAULT 0,
      deleted INTEGER NOT NULL DEFAULT 0,
      reactions_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT DEFAULT ''
    )`,
    `CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_type, room_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS polls (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL,
      question TEXT NOT NULL,
      options_json TEXT NOT NULL,
      votes_json TEXT NOT NULL DEFAULT '{}',
      created_by TEXT NOT NULL,
      creator_name TEXT DEFAULT '',
      closed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_polls_group ON polls(group_id)`,
    `CREATE TABLE IF NOT EXISTS locations (
      uid TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      photo_url TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      heading REAL DEFAULT 0,
      speed_kmh REAL DEFAULT 0,
      status_note TEXT DEFAULT '',
      sharing_enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      recipient_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      link_tab TEXT DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_photo TEXT DEFAULT '',
      action TEXT NOT NULL,
      category TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at DESC)`,
  ];

  await db.batch(
    statements.map((sql) => ({ sql, args: [] as InValue[] })),
    'write',
  );
  schemaInitialized = true;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hex] = parts;
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(uid: string): Promise<{ token: string; expiresAt: string }> {
  await ensureSchema();
  const db = getDb();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30).toISOString();
  await db.execute({
    sql: `INSERT INTO sessions (token_hash, uid, expires_at, created_at) VALUES (?, ?, ?, ?)`,
    args: [tokenHash, uid, expiresAt, now.toISOString()],
  });
  return { token, expiresAt };
}

export async function deleteSession(token: string): Promise<void> {
  if (!isTursoConfigured() || !token) return;
  await ensureSchema();
  const db = getDb();
  await db.execute({
    sql: `DELETE FROM sessions WHERE token_hash = ?`,
    args: [hashToken(token)],
  });
}

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function newId(prefix = ''): string {
  const id = crypto.randomBytes(10).toString('hex');
  return prefix ? `${prefix}-${id}` : id;
}

// ---------------------------------------------------------
// Turso Binary Media Storage (images, videos, voice, docs)
// Chunked into 512 KB BLOB rows so large files never hit limits
// ---------------------------------------------------------
const MEDIA_CHUNK_SIZE = 512 * 1024;
let mediaSchemaInitialized = false;

export interface TursoMediaMeta {
  fileId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  chunkCount: number;
  context: string;
  conversationId: string;
  groupId: string;
  uploaderId: string;
  uploaderName: string;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function ensureTursoMediaSchema(force = false): Promise<{ ready: boolean; tables: string[]; error?: string }> {
  if (!isTursoConfigured()) {
    return { ready: false, tables: [], error: 'Turso is not configured (missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN).' };
  }
  if (mediaSchemaInitialized && !force) {
    return { ready: true, tables: ['media_blobs', 'media_chunks'] };
  }
  try {
    const db = getDb();
    await db.batch(
      [
        {
          sql: `CREATE TABLE IF NOT EXISTS media_blobs (
            file_id TEXT PRIMARY KEY,
            original_name TEXT NOT NULL,
            mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
            size_bytes INTEGER NOT NULL DEFAULT 0,
            sha256 TEXT NOT NULL DEFAULT '',
            chunk_count INTEGER NOT NULL DEFAULT 0,
            context TEXT NOT NULL DEFAULT 'gallery',
            conversation_id TEXT NOT NULL DEFAULT '',
            group_id TEXT NOT NULL DEFAULT '',
            uploader_id TEXT NOT NULL DEFAULT '',
            uploader_name TEXT NOT NULL DEFAULT '',
            is_public INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )`,
          args: [],
        },
        {
          sql: `CREATE TABLE IF NOT EXISTS media_chunks (
            file_id TEXT NOT NULL,
            chunk_index INTEGER NOT NULL,
            data BLOB NOT NULL,
            PRIMARY KEY (file_id, chunk_index)
          )`,
          args: [],
        },
        { sql: `CREATE INDEX IF NOT EXISTS idx_media_blobs_sha256 ON media_blobs(sha256)`, args: [] },
        { sql: `CREATE INDEX IF NOT EXISTS idx_media_blobs_context ON media_blobs(context)`, args: [] },
        { sql: `CREATE INDEX IF NOT EXISTS idx_media_blobs_created ON media_blobs(created_at DESC)`, args: [] },
      ],
      'write',
    );
    mediaSchemaInitialized = true;
    return { ready: true, tables: ['media_blobs', 'media_chunks'] };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ready: false, tables: [], error: msg };
  }
}

function rowToMediaMeta(r: Record<string, unknown>): TursoMediaMeta {
  return {
    fileId: String(r.file_id || ''),
    originalName: String(r.original_name || 'file'),
    mimeType: String(r.mime_type || 'application/octet-stream'),
    sizeBytes: Number(r.size_bytes || 0),
    sha256: String(r.sha256 || ''),
    chunkCount: Number(r.chunk_count || 0),
    context: String(r.context || 'gallery'),
    conversationId: String(r.conversation_id || ''),
    groupId: String(r.group_id || ''),
    uploaderId: String(r.uploader_id || ''),
    uploaderName: String(r.uploader_name || ''),
    isPublic: Number(r.is_public ?? 1) === 1,
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

export async function saveMediaToTurso(opts: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  context?: string;
  conversationId?: string;
  groupId?: string;
  uploaderId: string;
  uploaderName: string;
  isPublic: boolean;
}): Promise<{ meta: TursoMediaMeta; deduplicated: boolean }> {
  const schema = await ensureTursoMediaSchema();
  if (!schema.ready) {
    throw new Error(schema.error || 'Turso media storage is not ready.');
  }
  const db = getDb();
  const sha256 = crypto.createHash('sha256').update(opts.buffer).digest('hex');

  // Deduplicate identical uploads to save Turso storage space
  const existing = await db.execute({
    sql: `SELECT * FROM media_blobs WHERE sha256 = ? AND is_public = ? LIMIT 1`,
    args: [sha256, opts.isPublic ? 1 : 0],
  });
  if (existing.rows.length > 0) {
    return {
      meta: rowToMediaMeta(existing.rows[0] as unknown as Record<string, unknown>),
      deduplicated: true,
    };
  }

  const fileId = crypto.randomBytes(12).toString('hex');
  const now = new Date().toISOString();
  const chunkCount = Math.max(1, Math.ceil(opts.buffer.length / MEDIA_CHUNK_SIZE));
  const meta: TursoMediaMeta = {
    fileId,
    originalName: opts.originalName,
    mimeType: opts.mimeType || 'application/octet-stream',
    sizeBytes: opts.buffer.length,
    sha256,
    chunkCount,
    context: opts.context || 'gallery',
    conversationId: opts.conversationId || '',
    groupId: opts.groupId || '',
    uploaderId: opts.uploaderId,
    uploaderName: opts.uploaderName,
    isPublic: opts.isPublic,
    createdAt: now,
    updatedAt: now,
  };

  // Write chunks first in small batches so a failed chunk never leaves an orphaned valid meta row
  for (let i = 0; i < chunkCount; i++) {
    const start = i * MEDIA_CHUNK_SIZE;
    const end = Math.min(opts.buffer.length, start + MEDIA_CHUNK_SIZE);
    const slice = opts.buffer.subarray(start, end);
    const blobBytes = new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength);
    await db.execute({
      sql: `INSERT OR REPLACE INTO media_chunks (file_id, chunk_index, data) VALUES (?, ?, ?)`,
      args: [fileId, i, blobBytes],
    });
  }

  await db.execute({
    sql: `INSERT INTO media_blobs (
      file_id, original_name, mime_type, size_bytes, sha256, chunk_count,
      context, conversation_id, group_id, uploader_id, uploader_name, is_public,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      meta.fileId,
      meta.originalName,
      meta.mimeType,
      meta.sizeBytes,
      meta.sha256,
      meta.chunkCount,
      meta.context,
      meta.conversationId,
      meta.groupId,
      meta.uploaderId,
      meta.uploaderName,
      meta.isPublic ? 1 : 0,
      meta.createdAt,
      meta.updatedAt,
    ],
  });

  return { meta, deduplicated: false };
}

export async function getMediaMetaFromTurso(fileId: string): Promise<TursoMediaMeta | null> {
  if (!isTursoConfigured()) return null;
  const schema = await ensureTursoMediaSchema();
  if (!schema.ready) return null;
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT * FROM media_blobs WHERE file_id = ? LIMIT 1`,
    args: [fileId],
  });
  if (res.rows.length === 0) return null;
  return rowToMediaMeta(res.rows[0] as unknown as Record<string, unknown>);
}

export async function getMediaBufferFromTurso(fileId: string): Promise<{ meta: TursoMediaMeta; buffer: Buffer } | null> {
  const meta = await getMediaMetaFromTurso(fileId);
  if (!meta) return null;
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT chunk_index, data FROM media_chunks WHERE file_id = ? ORDER BY chunk_index ASC`,
    args: [fileId],
  });
  if (res.rows.length === 0) return null;
  const parts: Buffer[] = [];
  for (const row of res.rows) {
    const raw = row.data;
    if (raw instanceof ArrayBuffer) {
      parts.push(Buffer.from(raw));
    } else if (ArrayBuffer.isView(raw)) {
      parts.push(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength));
    } else if (typeof raw === 'string') {
      parts.push(Buffer.from(raw, 'base64'));
    }
  }
  const buffer = Buffer.concat(parts);
  return { meta, buffer };
}

export async function updateMediaVisibilityInTurso(fileId: string, isPublic: boolean): Promise<boolean> {
  if (!isTursoConfigured()) return false;
  const schema = await ensureTursoMediaSchema();
  if (!schema.ready) return false;
  const db = getDb();
  const res = await db.execute({
    sql: `UPDATE media_blobs SET is_public = ?, updated_at = ? WHERE file_id = ?`,
    args: [isPublic ? 1 : 0, new Date().toISOString(), fileId],
  });
  return Number(res.rowsAffected || 0) > 0;
}

export async function deleteMediaFromTurso(fileId: string): Promise<boolean> {
  if (!isTursoConfigured()) return false;
  const schema = await ensureTursoMediaSchema();
  if (!schema.ready) return false;
  const db = getDb();
  await db.batch(
    [
      { sql: `DELETE FROM media_chunks WHERE file_id = ?`, args: [fileId] },
      { sql: `DELETE FROM media_blobs WHERE file_id = ?`, args: [fileId] },
    ],
    'write',
  );
  return true;
}

export async function getTursoMediaStats(): Promise<{
  ready: boolean;
  fileCount: number;
  totalBytes: number;
  photoCount: number;
  videoCount: number;
  documentCount: number;
  audioCount: number;
  chatAttachmentCount: number;
  recentFiles: TursoMediaMeta[];
  tables: string[];
  error?: string;
}> {
  if (!isTursoConfigured()) {
    return {
      ready: false,
      fileCount: 0,
      totalBytes: 0,
      photoCount: 0,
      videoCount: 0,
      documentCount: 0,
      audioCount: 0,
      chatAttachmentCount: 0,
      recentFiles: [],
      tables: [],
      error: 'Turso is not configured.',
    };
  }
  const schema = await ensureTursoMediaSchema();
  if (!schema.ready) {
    return {
      ready: false,
      fileCount: 0,
      totalBytes: 0,
      photoCount: 0,
      videoCount: 0,
      documentCount: 0,
      audioCount: 0,
      chatAttachmentCount: 0,
      recentFiles: [],
      tables: [],
      error: schema.error,
    };
  }
  const db = getDb();
  const [sumRes, listRes, tblRes] = await Promise.all([
    db.execute({
      sql: `SELECT
        COUNT(*) AS total_count,
        COALESCE(SUM(size_bytes), 0) AS total_bytes,
        SUM(CASE WHEN mime_type LIKE 'image/%' THEN 1 ELSE 0 END) AS photo_count,
        SUM(CASE WHEN mime_type LIKE 'video/%' THEN 1 ELSE 0 END) AS video_count,
        SUM(CASE WHEN mime_type LIKE 'audio/%' THEN 1 ELSE 0 END) AS audio_count,
        SUM(CASE WHEN mime_type NOT LIKE 'image/%' AND mime_type NOT LIKE 'video/%' AND mime_type NOT LIKE 'audio/%' THEN 1 ELSE 0 END) AS doc_count,
        SUM(CASE WHEN context IN ('group_chat', 'personal_chat') THEN 1 ELSE 0 END) AS chat_count
      FROM media_blobs`,
      args: [],
    }),
    db.execute({
      sql: `SELECT * FROM media_blobs ORDER BY created_at DESC LIMIT 20`,
      args: [],
    }),
    db.execute({
      sql: `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('media_blobs', 'media_chunks', 'tm_credentials', 'tm_documents', 'tm_sessions') ORDER BY name`,
      args: [],
    }),
  ]);
  const s = (sumRes.rows[0] || {}) as Record<string, unknown>;
  return {
    ready: true,
    fileCount: Number(s.total_count || 0),
    totalBytes: Number(s.total_bytes || 0),
    photoCount: Number(s.photo_count || 0),
    videoCount: Number(s.video_count || 0),
    audioCount: Number(s.audio_count || 0),
    documentCount: Number(s.doc_count || 0),
    chatAttachmentCount: Number(s.chat_count || 0),
    recentFiles: listRes.rows.map((r) => rowToMediaMeta(r as unknown as Record<string, unknown>)),
    tables: tblRes.rows.map((r) => String(r.name)),
  };
}

