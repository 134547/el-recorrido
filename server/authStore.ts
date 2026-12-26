import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { InValue } from '@libsql/client';
import { getDb, isTursoConfigured, getTursoConfigStatus } from './tursoDb.ts';
import {
  isSupabaseConfigured,
  getSupabaseConfigStatus,
  supabaseCheckTables,
  supabaseFetchUsers,
  supabaseFetchUserByUsername,
  supabaseEnsureUserRow,
  supabaseUpsertUsersBatch,
  supabaseDeleteUser,
  supabaseFetchAllDocuments,
  supabaseUpsertDocument,
  supabaseUpsertDocumentsBatch,
  supabaseDeleteDocument,
  supabaseFetchActiveSessions,
  supabaseFetchSessionByHash,
  supabaseUpsertSession,
  supabaseDeleteSession,
  supabaseDeleteSessionsForUser,
  supabaseDeleteExpiredSessions,
  type SupabaseDocumentRow,
  type SupabaseUserRow,
} from './supabaseDb.ts';

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL
  ? path.resolve('/tmp', 'tourmate-data')
  : path.resolve(process.cwd(), 'data');
const CREDENTIALS_FILE = path.resolve(DATA_DIR, 'credentials.json');
const STORE_FILE = path.resolve(DATA_DIR, 'tourmate-store.json');

export const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'dilshad1345').trim().toLowerCase();
export const ADMIN_UID = 'super-admin-dilshad';

try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
} catch {
  // Ignore on read-only serverless filesystems; Supabase/Turso hold authoritative state
}

export interface CredentialRecord {
  uid: string;
  username: string;
  displayName: string;
  role: 'super_admin' | 'member' | 'guest';
  status: 'active' | 'inactive';
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRecord {
  tokenHash: string;
  uid: string;
  username: string;
  displayName: string;
  role: 'super_admin' | 'member' | 'guest';
  isAdmin: boolean;
  createdAt: number;
  expiresAt: number;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const sessions = new Map<string, SessionRecord>();

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

let tursoReady = false;
let supabaseReady = false;
let supabaseMissingTables: string[] = [];
let supabaseLastError = '';

export function getDatabaseStatus() {
  const turso = getTursoConfigStatus();
  const sb = getSupabaseConfigStatus();
  const provider = supabaseReady ? 'supabase' : tursoReady ? 'turso' : 'local-fallback';
  return {
    provider,
    supabaseConfigured: sb.configured,
    supabaseReady,
    hasSupabaseUrl: sb.hasUrl,
    hasSupabaseServiceKey: sb.hasServiceKey,
    supabaseMissingTables,
    supabaseError: supabaseLastError || undefined,
    tursoConfigured: turso.configured,
    tursoReady,
    hasTursoUrl: turso.hasUrl,
    hasTursoToken: turso.hasToken,
  };
}

function runBgSupabase(task: () => Promise<unknown>): void {
  if (!isSupabaseConfigured() || !supabaseReady) return;
  task().catch((err) => {
    console.error('Supabase sync error:', err instanceof Error ? err.message : String(err));
  });
}

function runBgTurso(task: () => Promise<unknown>): void {
  if (!isTursoConfigured() || !tursoReady) return;
  task().catch((err) => {
    console.error('Turso sync error:', err instanceof Error ? err.message : String(err));
  });
}

export function isValidSegment(seg: string): boolean {
  return seg.length >= 1 && seg.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(seg) && !UNSAFE_KEYS.has(seg);
}

export function normalizeUsername(u: string): string {
  return u.trim().toLowerCase().replace(/[^a-z0-9_.\-]/g, '').slice(0, 40);
}

export function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPasswordHash(password: string, salt: string, expectedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyPlainSecretTimingSafe(input: string, envSecret: string): boolean {
  const a = crypto.scryptSync(input, 'tourmate-env-admin-salt-v1', 32);
  const b = crypto.scryptSync(envSecret, 'tourmate-env-admin-salt-v1', 32);
  return crypto.timingSafeEqual(a, b);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function atomicWriteJson(filePath: string, data: unknown): void {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } catch {
    // Skip disk cache errors in serverless/read-only runtimes
  }
}

// ---------------------------------------------------------
// Credentials Storage (Turso-backed with local fallback)
// ---------------------------------------------------------
let credentialsCache: Record<string, CredentialRecord> | null = null;

export function readCredentials(): Record<string, CredentialRecord> {
  if (credentialsCache) return { ...credentialsCache };
  try {
    if (!fs.existsSync(CREDENTIALS_FILE)) {
      credentialsCache = {};
      return {};
    }
    credentialsCache = JSON.parse(fs.readFileSync(CREDENTIALS_FILE, 'utf8')) as Record<string, CredentialRecord>;
    return { ...credentialsCache };
  } catch {
    credentialsCache = {};
    return {};
  }
}

export function writeCredentials(creds: Record<string, CredentialRecord>): void {
  const prev = credentialsCache || {};
  credentialsCache = { ...creds };
  atomicWriteJson(CREDENTIALS_FILE, credentialsCache);

  const removedUids = Object.keys(prev).filter((uid) => !(uid in creds));
  const changedRecs = Object.values(creds).filter((rec) => {
    const old = prev[rec.uid];
    if (!old) return true;
    return (
      old.username !== rec.username ||
      old.displayName !== rec.displayName ||
      old.role !== rec.role ||
      old.status !== rec.status ||
      old.passwordSalt !== rec.passwordSalt ||
      old.passwordHash !== rec.passwordHash ||
      old.updatedAt !== rec.updatedAt
    );
  });

  runBgSupabase(async () => {
    if (changedRecs.length > 0) {
      const store = storeCache || {};
      const rows: SupabaseUserRow[] = changedRecs.map((rec) => {
        const prof = store['users']?.[rec.uid] || {};
        const priv = store[`users/${rec.uid}/private`]?.['info'] || {};
        return {
          uid: rec.uid,
          username: rec.username,
          display_name: rec.displayName,
          role: rec.role,
          status: rec.status,
          password_salt: rec.passwordSalt,
          password_hash: rec.passwordHash,
          phone: String(priv.phone || ''),
          bio: String(prof.bio || ''),
          photo_url: String(prof.photoURL || ''),
          created_at: rec.createdAt,
          updated_at: rec.updatedAt,
        };
      });
      await supabaseUpsertUsersBatch(rows);
    }
    for (const uid of removedUids) {
      await supabaseDeleteUser(uid);
    }
  });

  runBgTurso(async () => {
    const db = getDb();
    const ops: Array<{ sql: string; args: InValue[] }> = [];
    for (const rec of Object.values(creds)) {
      ops.push({
        sql: `INSERT INTO tm_credentials (uid, username, display_name, role, status, password_salt, password_hash, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(uid) DO UPDATE SET
                username = excluded.username,
                display_name = excluded.display_name,
                role = excluded.role,
                status = excluded.status,
                password_salt = excluded.password_salt,
                password_hash = excluded.password_hash,
                updated_at = excluded.updated_at`,
        args: [
          rec.uid,
          rec.username,
          rec.displayName,
          rec.role,
          rec.status,
          rec.passwordSalt,
          rec.passwordHash,
          rec.createdAt,
          rec.updatedAt,
        ],
      });
    }
    for (const uid of removedUids) {
      ops.push({ sql: `DELETE FROM tm_credentials WHERE uid = ?`, args: [uid] });
    }
    if (ops.length > 0) await db.batch(ops, 'write');
  });
}

export function findCredentialByUsername(username: string): CredentialRecord | null {
  const norm = normalizeUsername(username);
  if (!norm) return null;
  const creds = readCredentials();
  for (const rec of Object.values(creds)) {
    if (rec.username.toLowerCase() === norm) return rec;
  }
  return null;
}

export async function findCredentialLive(username: string): Promise<{
  cred: CredentialRecord | null;
  source: 'supabase' | 'cache';
}> {
  const norm = normalizeUsername(username);
  if (!norm) return { cred: null, source: 'cache' };
  if (isSupabaseConfigured() && supabaseReady) {
    try {
      const row = await supabaseFetchUserByUsername(norm);
      if (row) {
        const rec: CredentialRecord = {
          uid: row.uid,
          username: row.username.toLowerCase(),
          displayName: row.display_name,
          role: row.role || 'member',
          status: row.status || 'active',
          passwordSalt: row.password_salt,
          passwordHash: row.password_hash,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
        if (!credentialsCache) readCredentials();
        if (credentialsCache) {
          credentialsCache[rec.uid] = rec;
        }
        // Ensure a matching user profile exists in memory/store so login payload is never null
        if (!getDocData(`users/${rec.uid}`)) {
          setDocData(`users/${rec.uid}`, {
            uid: rec.uid,
            username: rec.username,
            displayName: rec.displayName,
            role: rec.role,
            status: rec.status,
            bio: row.bio || (rec.role === 'super_admin' ? 'TourMate Admin' : 'TourMate Crew Member'),
            photoURL: row.photo_url || '',
            locationSharingEnabled: false,
            faceConsent: false,
            joinedAt: rec.createdAt,
            updatedAt: rec.updatedAt,
          });
        }
        return { cred: rec, source: 'supabase' };
      }
      return { cred: findCredentialByUsername(norm), source: 'supabase' };
    } catch (err) {
      console.error('Supabase live login lookup error:', err instanceof Error ? err.message : String(err));
    }
  }
  return { cred: findCredentialByUsername(norm), source: 'cache' };
}

export function isEnvAdminPasswordSet(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 6);
}

export function isAdminClaimed(): boolean {
  if (isEnvAdminPasswordSet()) return true;
  const creds = readCredentials();
  return Object.values(creds).some(
    (c) => c.role === 'super_admin' && Boolean(c.passwordHash) && c.passwordHash !== 'env-managed',
  );
}

let ensureAdminPromise: Promise<void> | null = null;
export async function ensureAdminUserInSupabase(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  if (ensureAdminPromise) return ensureAdminPromise;
  const run = async () => {
    const profile = getDocData(`users/${ADMIN_UID}`);
    const existingCred = readCredentials()[ADMIN_UID];
    const now = new Date().toISOString();
    await supabaseEnsureUserRow({
      uid: ADMIN_UID,
      username: existingCred?.username || ADMIN_USERNAME,
      display_name: existingCred?.displayName || String(profile?.displayName || 'Dilshad (Super Admin)'),
      role: 'super_admin',
      status: 'active',
      password_salt: existingCred?.passwordSalt || 'env-managed',
      password_hash: existingCred?.passwordHash || 'env-managed',
      phone: '',
      bio: String(profile?.bio || 'TourMate Super Admin · Wayanad Organizer'),
      photo_url: String(profile?.photoURL || ''),
      created_at: existingCred?.createdAt || String(profile?.joinedAt || now),
      updated_at: now,
    });
  };
  ensureAdminPromise = run().finally(() => {
    ensureAdminPromise = null;
  });
  return ensureAdminPromise;
}

export function createSession(rec: {
  uid: string;
  username: string;
  displayName: string;
  role: 'super_admin' | 'member' | 'guest';
}): string {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const th = hashToken(rawToken);
  const now = Date.now();
  const sess: SessionRecord = {
    tokenHash: th,
    uid: rec.uid,
    username: rec.username,
    displayName: rec.displayName,
    role: rec.role,
    isAdmin: rec.role === 'super_admin',
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  sessions.set(th, sess);

  runBgSupabase(async () => {
    if (sess.uid === ADMIN_UID) {
      await ensureAdminUserInSupabase();
    }
    await supabaseUpsertSession({
      token_hash: sess.tokenHash,
      uid: sess.uid,
      username: sess.username,
      display_name: sess.displayName,
      role: sess.role,
      is_admin: sess.isAdmin,
      created_at: new Date(sess.createdAt).toISOString(),
      expires_at: new Date(sess.expiresAt).toISOString(),
    });
  });

  runBgTurso(async () => {
    const db = getDb();
    await db.execute({
      sql: `INSERT OR REPLACE INTO tm_sessions (token_hash, uid, username, display_name, role, is_admin, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [sess.tokenHash, sess.uid, sess.username, sess.displayName, sess.role, sess.isAdmin ? 1 : 0, sess.createdAt, sess.expiresAt],
    });
  });

  return rawToken;
}

export async function createSessionAsync(rec: {
  uid: string;
  username: string;
  displayName: string;
  role: 'super_admin' | 'member' | 'guest';
}): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const th = hashToken(rawToken);
  const now = Date.now();
  const sess: SessionRecord = {
    tokenHash: th,
    uid: rec.uid,
    username: rec.username,
    displayName: rec.displayName,
    role: rec.role,
    isAdmin: rec.role === 'super_admin',
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  sessions.set(th, sess);

  if (isSupabaseConfigured() && supabaseReady) {
    try {
      if (sess.uid === ADMIN_UID) {
        await ensureAdminUserInSupabase();
      }
      await supabaseUpsertSession({
        token_hash: sess.tokenHash,
        uid: sess.uid,
        username: sess.username,
        display_name: sess.displayName,
        role: sess.role,
        is_admin: sess.isAdmin,
        created_at: new Date(sess.createdAt).toISOString(),
        expires_at: new Date(sess.expiresAt).toISOString(),
      });
    } catch (err) {
      console.error('Supabase session persist error:', err instanceof Error ? err.message : String(err));
    }
  }

  runBgTurso(async () => {
    const db = getDb();
    await db.execute({
      sql: `INSERT OR REPLACE INTO tm_sessions (token_hash, uid, username, display_name, role, is_admin, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [sess.tokenHash, sess.uid, sess.username, sess.displayName, sess.role, sess.isAdmin ? 1 : 0, sess.createdAt, sess.expiresAt],
    });
  });

  return rawToken;
}

export function verifySessionHeader(authHeader?: string): SessionRecord | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken) return null;
  const th = hashToken(rawToken);
  const sess = sessions.get(th);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    sessions.delete(th);
    runBgSupabase(() => supabaseDeleteSession(th));
    runBgTurso(async () => {
      await getDb().execute({ sql: `DELETE FROM tm_sessions WHERE token_hash = ?`, args: [th] });
    });
    return null;
  }
  return sess;
}

export async function verifySessionHeaderLive(authHeader?: string): Promise<SessionRecord | null> {
  const local = verifySessionHeader(authHeader);
  if (local) return local;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken || !isSupabaseConfigured() || !supabaseReady) return null;
  const th = hashToken(rawToken);
  try {
    const row = await supabaseFetchSessionByHash(th, new Date().toISOString());
    if (!row) return null;
    const expMs = new Date(row.expires_at).getTime();
    const crMs = new Date(row.created_at).getTime();
    if (!Number.isFinite(expMs) || expMs <= Date.now()) return null;
    const sess: SessionRecord = {
      tokenHash: row.token_hash,
      uid: row.uid,
      username: row.username,
      displayName: row.display_name,
      role: row.role || 'member',
      isAdmin: Boolean(row.is_admin),
      createdAt: Number.isFinite(crMs) ? crMs : Date.now(),
      expiresAt: expMs,
    };
    sessions.set(th, sess);
    return sess;
  } catch {
    return null;
  }
}

export function revokeSessionHeader(authHeader?: string): void {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken) return;
  const th = hashToken(rawToken);
  sessions.delete(th);
  runBgSupabase(() => supabaseDeleteSession(th));
  runBgTurso(async () => {
    await getDb().execute({ sql: `DELETE FROM tm_sessions WHERE token_hash = ?`, args: [th] });
  });
}

export function revokeSessionsForUser(uid: string): void {
  for (const [k, s] of sessions.entries()) {
    if (s.uid === uid) sessions.delete(k);
  }
  runBgSupabase(() => supabaseDeleteSessionsForUser(uid));
  runBgTurso(async () => {
    await getDb().execute({ sql: `DELETE FROM tm_sessions WHERE uid = ?`, args: [uid] });
  });
}

// ---------------------------------------------------------
// Persisted Document Store (Turso libSQL + in-memory cache)
// ---------------------------------------------------------
type DocData = Record<string, unknown>;
type StoreCollections = Record<string, Record<string, DocData>>;

let storeCache: StoreCollections | null = null;

function readStore(): StoreCollections {
  if (storeCache) return storeCache;
  try {
    if (fs.existsSync(STORE_FILE)) {
      storeCache = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as StoreCollections;
      return storeCache;
    }
  } catch {
    // Re-initialize empty store if unreadable
  }
  storeCache = {};
  return storeCache;
}

function saveStore(): void {
  if (!storeCache) return;
  atomicWriteJson(STORE_FILE, storeCache);
}

function upsertDocTurso(docPath: string, collectionPath: string, docId: string, data: DocData): void {
  const ts = new Date().toISOString();
  runBgSupabase(() =>
    supabaseUpsertDocument({
      path: docPath,
      collection_path: collectionPath,
      doc_id: docId,
      data_json: data,
      updated_at: ts,
    }),
  );
  runBgTurso(async () => {
    await getDb().execute({
      sql: `INSERT INTO tm_documents (path, collection_path, doc_id, data_json, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(path) DO UPDATE SET
              data_json = excluded.data_json,
              updated_at = excluded.updated_at`,
      args: [docPath, collectionPath, docId, JSON.stringify(data), ts],
    });
  });
}

function deleteDocTurso(docPath: string): void {
  runBgSupabase(() => supabaseDeleteDocument(docPath));
  runBgTurso(async () => {
    await getDb().execute({ sql: `DELETE FROM tm_documents WHERE path = ?`, args: [docPath] });
  });
}

export async function initStoreBackend(): Promise<void> {
  // Always seed in-memory caches from local/Turso first so automatic migration to Supabase has full existing data
  if (isTursoConfigured()) {
    try {
      const db = getDb();
      await db.batch(
        [
          {
            sql: `CREATE TABLE IF NOT EXISTS tm_credentials (
              uid TEXT PRIMARY KEY,
              username TEXT UNIQUE NOT NULL,
              display_name TEXT NOT NULL,
              role TEXT NOT NULL,
              status TEXT NOT NULL,
              password_salt TEXT NOT NULL,
              password_hash TEXT NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            )`,
            args: [],
          },
          {
            sql: `CREATE TABLE IF NOT EXISTS tm_sessions (
              token_hash TEXT PRIMARY KEY,
              uid TEXT NOT NULL,
              username TEXT NOT NULL,
              display_name TEXT NOT NULL,
              role TEXT NOT NULL,
              is_admin INTEGER NOT NULL,
              created_at INTEGER NOT NULL,
              expires_at INTEGER NOT NULL
            )`,
            args: [],
          },
          {
            sql: `CREATE TABLE IF NOT EXISTS tm_documents (
              path TEXT PRIMARY KEY,
              collection_path TEXT NOT NULL,
              doc_id TEXT NOT NULL,
              data_json TEXT NOT NULL,
              updated_at TEXT NOT NULL
            )`,
            args: [],
          },
          {
            sql: `CREATE INDEX IF NOT EXISTS idx_tm_documents_col ON tm_documents(collection_path)`,
            args: [],
          },
        ],
        'write',
      );
      const credRes = await db.execute({ sql: `SELECT * FROM tm_credentials`, args: [] });
      if (credRes.rows.length > 0) {
        const nextCreds: Record<string, CredentialRecord> = {};
        for (const r of credRes.rows) {
          const uid = String(r.uid);
          nextCreds[uid] = {
            uid,
            username: String(r.username),
            displayName: String(r.display_name),
            role: (String(r.role) as CredentialRecord['role']) || 'member',
            status: (String(r.status) as CredentialRecord['status']) || 'active',
            passwordSalt: String(r.password_salt),
            passwordHash: String(r.password_hash),
            createdAt: String(r.created_at),
            updatedAt: String(r.updated_at),
          };
        }
        credentialsCache = nextCreds;
      } else {
        readCredentials();
      }
      const now = Date.now();
      await db.execute({ sql: `DELETE FROM tm_sessions WHERE expires_at <= ?`, args: [now] });
      const sessRes = await db.execute({ sql: `SELECT * FROM tm_sessions WHERE expires_at > ?`, args: [now] });
      sessions.clear();
      for (const r of sessRes.rows) {
        const th = String(r.token_hash);
        sessions.set(th, {
          tokenHash: th,
          uid: String(r.uid),
          username: String(r.username),
          displayName: String(r.display_name),
          role: (String(r.role) as SessionRecord['role']) || 'member',
          isAdmin: Number(r.is_admin) === 1,
          createdAt: Number(r.created_at),
          expiresAt: Number(r.expires_at),
        });
      }
      const docRes = await db.execute({ sql: `SELECT path, collection_path, doc_id, data_json FROM tm_documents`, args: [] });
      if (docRes.rows.length > 0) {
        const nextStore: StoreCollections = {};
        for (const r of docRes.rows) {
          const col = String(r.collection_path);
          const id = String(r.doc_id);
          if (!nextStore[col]) nextStore[col] = {};
          try {
            nextStore[col][id] = JSON.parse(String(r.data_json)) as DocData;
          } catch {
            // skip corrupt row
          }
        }
        storeCache = nextStore;
      } else {
        readStore();
      }
      tursoReady = true;
      console.log(`Database fallback ready: Turso Cloud (${credRes.rows.length} users, ${docRes.rows.length} docs).`);
      if (docRes.rows.length === 0) {
        const localDocs = readStore();
        const batchOps: Array<{ sql: string; args: InValue[] }> = [];
        const ts = new Date().toISOString();
        for (const [col, docs] of Object.entries(localDocs)) {
          for (const [id, data] of Object.entries(docs)) {
            batchOps.push({
              sql: `INSERT OR REPLACE INTO tm_documents (path, collection_path, doc_id, data_json, updated_at) VALUES (?, ?, ?, ?, ?)`,
              args: [`${col}/${id}`, col, id, JSON.stringify(data), ts],
            });
          }
        }
        if (batchOps.length > 0) await db.batch(batchOps, 'write');
      }
    } catch (err) {
      tursoReady = false;
      console.error('Turso connection failed, using local fallback:', err instanceof Error ? err.message : String(err));
      readCredentials();
      readStore();
    }
  } else {
    readCredentials();
    readStore();
  }

  // Primary Cloud Backend: Supabase PostgreSQL (when SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY are set)
  if (!isSupabaseConfigured()) {
    supabaseReady = false;
    supabaseMissingTables = [];
    supabaseLastError = '';
    console.log('Supabase mode: pending Secrets (add SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY to connect all data to Supabase).');
    return;
  }

  try {
    const check = await supabaseCheckTables();
    supabaseMissingTables = check.missingTables;
    if (!check.ready) {
      supabaseReady = false;
      supabaseLastError = check.error || (check.missingTables.length > 0 ? `Missing tables: ${check.missingTables.join(', ')}` : 'Supabase not ready');
      console.warn(`Supabase detected but not ready (${supabaseLastError}). Run supabase/schema.sql in Supabase SQL Editor.`);
      return;
    }

    supabaseLastError = '';
    const pendingFlagPath = path.resolve(DATA_DIR, '.pending-supabase-sync.json');
    if (fs.existsSync(pendingFlagPath)) {
      try {
        const pendingUids = JSON.parse(fs.readFileSync(pendingFlagPath, 'utf8')) as string[];
        if (Array.isArray(pendingUids) && pendingUids.length > 0) {
          const localCreds = fs.existsSync(CREDENTIALS_FILE)
            ? (JSON.parse(fs.readFileSync(CREDENTIALS_FILE, 'utf8')) as Record<string, CredentialRecord>)
            : {};
          const localStore = fs.existsSync(STORE_FILE)
            ? (JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as StoreCollections)
            : {};
          const nowSync = new Date().toISOString();
          const pendingUsers: SupabaseUserRow[] = [];
          const pendingDocs: SupabaseDocumentRow[] = [];
          for (const uid of pendingUids) {
            const rec = localCreds[uid];
            if (!rec) continue;
            const prof = localStore['users']?.[uid];
            const priv = localStore[`users/${uid}/private`]?.['info'];
            const grpMem = localStore['groups/wayanad-main-group/members']?.[uid];
            pendingUsers.push({
              uid: rec.uid,
              username: rec.username,
              display_name: rec.displayName,
              role: rec.role,
              status: rec.status,
              password_salt: rec.passwordSalt,
              password_hash: rec.passwordHash,
              phone: String(priv?.phone || ''),
              bio: String(prof?.bio || ''),
              photo_url: String(prof?.photoURL || ''),
              created_at: rec.createdAt,
              updated_at: rec.updatedAt,
            });
            if (prof) {
              pendingDocs.push({
                path: `users/${uid}`,
                collection_path: 'users',
                doc_id: uid,
                data_json: prof,
                updated_at: nowSync,
              });
            }
            if (priv) {
              pendingDocs.push({
                path: `users/${uid}/private/info`,
                collection_path: `users/${uid}/private`,
                doc_id: 'info',
                data_json: priv,
                updated_at: nowSync,
              });
            }
            if (grpMem) {
              pendingDocs.push({
                path: `groups/wayanad-main-group/members/${uid}`,
                collection_path: 'groups/wayanad-main-group/members',
                doc_id: uid,
                data_json: grpMem,
                updated_at: nowSync,
              });
            }
          }
          if (pendingUsers.length > 0) {
            await supabaseUpsertUsersBatch(pendingUsers);
          }
          if (pendingDocs.length > 0) {
            await supabaseUpsertDocumentsBatch(pendingDocs);
          }
          console.log(`Supabase pending sync complete: ${pendingUsers.length} users, ${pendingDocs.length} docs uploaded.`);
        }
        fs.unlinkSync(pendingFlagPath);
      } catch (err) {
        console.error('Supabase pending sync failed:', err instanceof Error ? err.message : String(err));
      }
    }

    const sbUsers = await supabaseFetchUsers();
    const sbDocs = await supabaseFetchAllDocuments();
    const nowIso = new Date().toISOString();
    await supabaseDeleteExpiredSessions(nowIso);
    const sbSessions = await supabaseFetchActiveSessions(nowIso);

    // If Supabase has existing users, load them as authoritative source
    if (sbUsers.length > 0) {
      const nextCreds: Record<string, CredentialRecord> = {};
      for (const r of sbUsers) {
        nextCreds[r.uid] = {
          uid: r.uid,
          username: r.username,
          displayName: r.display_name,
          role: r.role || 'member',
          status: r.status || 'active',
          passwordSalt: r.password_salt,
          passwordHash: r.password_hash,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      }
      credentialsCache = nextCreds;
      atomicWriteJson(CREDENTIALS_FILE, credentialsCache);
    } else {
      // One-time migration: push existing users up to Supabase
      const existingCreds = Object.values(readCredentials());
      if (existingCreds.length > 0) {
        const store = readStore();
        await supabaseUpsertUsersBatch(
          existingCreds.map((rec) => ({
            uid: rec.uid,
            username: rec.username,
            display_name: rec.displayName,
            role: rec.role,
            status: rec.status,
            password_salt: rec.passwordSalt,
            password_hash: rec.passwordHash,
            phone: String(store[`users/${rec.uid}/private`]?.['info']?.phone || ''),
            bio: String(store['users']?.[rec.uid]?.bio || ''),
            photo_url: String(store['users']?.[rec.uid]?.photoURL || ''),
            created_at: rec.createdAt,
            updated_at: rec.updatedAt,
          })),
        );
      }
    }

    // Load active sessions from Supabase (merging with any valid local sessions if Supabase was empty)
    if (sbSessions.length > 0) {
      sessions.clear();
      for (const r of sbSessions) {
        const expMs = new Date(r.expires_at).getTime();
        const crMs = new Date(r.created_at).getTime();
        if (expMs > Date.now()) {
          sessions.set(r.token_hash, {
            tokenHash: r.token_hash,
            uid: r.uid,
            username: r.username,
            displayName: r.display_name,
            role: r.role || 'member',
            isAdmin: Boolean(r.is_admin),
            createdAt: Number.isFinite(crMs) ? crMs : Date.now(),
            expiresAt: expMs,
          });
        }
      }
    }

    // Load all app documents from Supabase (or migrate existing docs up if empty)
    if (sbDocs.length > 0) {
      const nextStore: StoreCollections = {};
      for (const r of sbDocs) {
        if (!nextStore[r.collection_path]) nextStore[r.collection_path] = {};
        nextStore[r.collection_path][r.doc_id] = (r.data_json && typeof r.data_json === 'object' ? r.data_json : {}) as DocData;
      }
      storeCache = nextStore;
      saveStore();
    } else {
      const existingDocs = readStore();
      const rows: SupabaseDocumentRow[] = [];
      for (const [col, docs] of Object.entries(existingDocs)) {
        for (const [id, data] of Object.entries(docs)) {
          rows.push({
            path: `${col}/${id}`,
            collection_path: col,
            doc_id: id,
            data_json: data,
            updated_at: nowIso,
          });
        }
      }
      if (rows.length > 0) {
        await supabaseUpsertDocumentsBatch(rows);
      }
    }

    supabaseReady = true;
    await ensureAdminUserInSupabase().catch((err) => {
      console.warn('Could not ensure admin row in Supabase:', err instanceof Error ? err.message : String(err));
    });
    console.log(`Database mode: Supabase PRIMARY connected (${sbUsers.length} users, ${sbDocs.length} docs, ${sbSessions.length} sessions).`);
  } catch (err) {
    supabaseReady = false;
    supabaseLastError = err instanceof Error ? err.message : String(err);
    console.error('Supabase init failed, falling back:', supabaseLastError);
  }
}



export function splitDocPath(docPath: string): { collectionPath: string; docId: string } | null {
  const parts = docPath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (parts.length < 2 || parts.length % 2 !== 0) return null;
  if (!parts.every(isValidSegment)) return null;
  return {
    collectionPath: parts.slice(0, -1).join('/'),
    docId: parts[parts.length - 1],
  };
}

export function isValidCollectionPath(colPath: string): boolean {
  const parts = colPath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (parts.length < 1 || parts.length % 2 !== 1) return false;
  return parts.every(isValidSegment);
}

export function getDocData(docPath: string): DocData | null {
  const parsed = splitDocPath(docPath);
  if (!parsed) return null;
  const col = readStore()[parsed.collectionPath];
  if (!col || !Object.prototype.hasOwnProperty.call(col, parsed.docId)) return null;
  return col[parsed.docId];
}

export function listCollectionDocs(colPath: string): Array<{ id: string; data: DocData }> {
  const norm = colPath.replace(/^\/+|\/+$/g, '');
  const col = readStore()[norm];
  if (!col) return [];
  return Object.entries(col).map(([id, data]) => ({ id, data }));
}

function sanitizeDocValue(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null || typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) return val.map(sanitizeDocValue).filter((v) => v !== undefined);
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (UNSAFE_KEYS.has(k)) continue;
      if (v && typeof v === 'object' && '__op' in (v as Record<string, unknown>)) {
        out[k] = v;
      } else {
        const cleaned = sanitizeDocValue(v);
        if (cleaned !== undefined) out[k] = cleaned;
      }
    }
    return out;
  }
  return undefined;
}

function applyFieldOps(base: DocData, patch: DocData): DocData {
  const next: DocData = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (UNSAFE_KEYS.has(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && (v as { __op?: string }).__op === 'increment') {
      const opObj = v as { delta?: unknown; by?: unknown };
      const delta = Number(opObj.delta ?? opObj.by) || 0;
      const cur = typeof next[k] === 'number' ? (next[k] as number) : 0;
      next[k] = cur + delta;
    } else if (v !== undefined) {
      next[k] = sanitizeDocValue(v);
    }
  }
  return next;
}

export function setDocData(docPath: string, data: DocData, merge = false): void {
  const parsed = splitDocPath(docPath);
  if (!parsed) throw new Error('Invalid document path.');
  const store = readStore();
  if (!store[parsed.collectionPath]) store[parsed.collectionPath] = {};
  const existing = merge ? store[parsed.collectionPath][parsed.docId] || {} : {};
  const merged = applyFieldOps(existing, data);
  store[parsed.collectionPath][parsed.docId] = merged;
  saveStore();
  upsertDocTurso(`${parsed.collectionPath}/${parsed.docId}`, parsed.collectionPath, parsed.docId, merged);
}

export function updateDocData(docPath: string, patch: DocData): void {
  const parsed = splitDocPath(docPath);
  if (!parsed) throw new Error('Invalid document path.');
  const store = readStore();
  const col = store[parsed.collectionPath];
  if (!col || !col[parsed.docId]) {
    throw new Error('Document does not exist.');
  }
  const merged = applyFieldOps(col[parsed.docId], patch);
  col[parsed.docId] = merged;
  saveStore();
  upsertDocTurso(`${parsed.collectionPath}/${parsed.docId}`, parsed.collectionPath, parsed.docId, merged);
}

export function deleteDocData(docPath: string): void {
  const parsed = splitDocPath(docPath);
  if (!parsed) throw new Error('Invalid document path.');
  const store = readStore();
  const col = store[parsed.collectionPath];
  if (col && Object.prototype.hasOwnProperty.call(col, parsed.docId)) {
    delete col[parsed.docId];
    saveStore();
    deleteDocTurso(`${parsed.collectionPath}/${parsed.docId}`);
  }
}

const EXCLUDED_BACKUP_COLLECTIONS = new Set(['driveConfig', 'driveQueue', 'driveLogs', 'driveBackups', 'driveFiles', 'appBackups']);

export function exportStoreSnapshot(): { collections: Record<string, Record<string, DocData>>; recordCount: number } {
  const store = readStore();
  const collections: Record<string, Record<string, DocData>> = {};
  let recordCount = 0;
  for (const [col, docs] of Object.entries(store)) {
    if (EXCLUDED_BACKUP_COLLECTIONS.has(col)) continue;
    collections[col] = {};
    for (const [id, data] of Object.entries(docs)) {
      collections[col][id] = JSON.parse(JSON.stringify(data)) as DocData;
      recordCount += 1;
    }
  }
  return { collections, recordCount };
}

export async function restoreStoreSnapshot(
  collections: Record<string, Record<string, DocData>>,
): Promise<{ restoredCount: number }> {
  const store = readStore();
  const batchDocs: SupabaseDocumentRow[] = [];
  const now = new Date().toISOString();
  let restoredCount = 0;
  for (const [col, docs] of Object.entries(collections)) {
    if (EXCLUDED_BACKUP_COLLECTIONS.has(col) || !isValidCollectionPath(col) || !docs || typeof docs !== 'object') {
      continue;
    }
    if (!store[col]) store[col] = {};
    for (const [id, data] of Object.entries(docs)) {
      if (!isValidSegment(id) || !data || typeof data !== 'object') continue;
      store[col][id] = data;
      const docPath = `${col}/${id}`;
      batchDocs.push({
        path: docPath,
        collection_path: col,
        doc_id: id,
        data_json: data,
        updated_at: now,
      });
      restoredCount += 1;
    }
  }
  saveStore();
  if (isSupabaseConfigured() && supabaseReady && batchDocs.length > 0) {
    await supabaseUpsertDocumentsBatch(batchDocs);
  }
  if (isTursoConfigured() && tursoReady && batchDocs.length > 0) {
    try {
      const db = getDb();
      const chunkSize = 50;
      for (let i = 0; i < batchDocs.length; i += chunkSize) {
        const chunk = batchDocs.slice(i, i + chunkSize);
        await db.batch(
          chunk.map((d) => ({
            sql: `INSERT OR REPLACE INTO tm_documents (path, collection_path, doc_id, data_json, updated_at) VALUES (?, ?, ?, ?, ?)`,
            args: [d.path, d.collection_path, d.doc_id, JSON.stringify(d.data_json), d.updated_at] as InValue[],
          })),
          'write',
        );
      }
    } catch (err) {
      console.error('Turso restore sync error:', err instanceof Error ? err.message : String(err));
    }
  }
  return { restoredCount };
}

export function newDocId(): string {
  return crypto.randomBytes(10).toString('hex');
}

export interface QueryFilter {
  field: string;
  op: '==' | '!=' | '<' | '<=' | '>' | '>=' | 'array-contains' | 'in';
  value: unknown;
}

export interface QueryOrder {
  field: string;
  dir: 'asc' | 'desc';
}

export function matchesFilters(data: DocData, filters: QueryFilter[]): boolean {
  for (const f of filters) {
    if (UNSAFE_KEYS.has(f.field)) return false;
    const v = data[f.field];
    switch (f.op) {
      case '==':
        if (v !== f.value) return false;
        break;
      case '!=':
        if (v === f.value) return false;
        break;
      case '>':
        if (!(typeof v === 'number' && typeof f.value === 'number' ? v > f.value : String(v ?? '') > String(f.value ?? ''))) return false;
        break;
      case '>=':
        if (!(typeof v === 'number' && typeof f.value === 'number' ? v >= f.value : String(v ?? '') >= String(f.value ?? ''))) return false;
        break;
      case '<':
        if (!(typeof v === 'number' && typeof f.value === 'number' ? v < f.value : String(v ?? '') < String(f.value ?? ''))) return false;
        break;
      case '<=':
        if (!(typeof v === 'number' && typeof f.value === 'number' ? v <= f.value : String(v ?? '') <= String(f.value ?? ''))) return false;
        break;
      case 'array-contains':
        if (!Array.isArray(v) || !v.includes(f.value)) return false;
        break;
      case 'in':
        if (!Array.isArray(f.value) || !f.value.includes(v)) return false;
        break;
      default:
        return false;
    }
  }
  return true;
}

export function runCollectionQuery(
  colPath: string,
  filters: QueryFilter[] = [],
  orders: QueryOrder[] = [],
  maxCount?: number,
): Array<{ id: string; data: DocData }> {
  let rows = listCollectionDocs(colPath).filter((row) => matchesFilters(row.data, filters));
  if (orders.length > 0) {
    rows = rows.sort((a, b) => {
      for (const o of orders) {
        const av = a.data[o.field];
        const bv = b.data[o.field];
        if (av === bv) continue;
        const cmp =
          typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av ?? '').localeCompare(String(bv ?? ''));
        return o.dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }
  if (typeof maxCount === 'number' && maxCount > 0) {
    rows = rows.slice(0, maxCount);
  }
  return rows;
}

// ---------------------------------------------------------
// Authorization Rules (mirrors firestore.rules strictly)
// ---------------------------------------------------------
export function canReadDoc(docPath: string, user: SessionRecord | null, data: DocData | null): boolean {
  const norm = docPath.replace(/^\/+|\/+$/g, '');
  const parts = norm.split('/');
  if (norm === 'settings/global') return true;
  if (parts[0] === 'media' && parts.length === 2) {
    if (data && data.isPublic === true && data.isDeleted === false) return true;
    return Boolean(user);
  }
  if (parts[0] === 'albums' && parts.length === 2) {
    if (data && data.isPublic === true) return true;
    return Boolean(user);
  }
  // Safe public read-only tour preview (no personal accounts, chats, expenses, checklists, or live GPS)
  if (parts[0] === 'tours' && parts.length === 2) {
    return true;
  }
  if (
    parts[0] === 'tours' &&
    parts.length === 4 &&
    (parts[2] === 'routes' || parts[2] === 'itinerary' || parts[2] === 'announcements')
  ) {
    return true;
  }
  if (!user) return false;
  if (parts[0] === 'admins') return user.isAdmin || parts[1] === user.uid;
  if (parts[0] === 'users' && parts[2] === 'private') return user.isAdmin || parts[1] === user.uid;
  if (parts[0] === 'notifications' && parts.length === 2) {
    return user.isAdmin || !data || data.recipientId === user.uid;
  }
  if (parts[0] === 'conversations' && parts.length >= 2) {
    if (user.isAdmin) return true;
    const conv = parts.length === 2 ? data : getDocData(`conversations/${parts[1]}`);
    const pids = Array.isArray(conv?.participantIds) ? conv!.participantIds : [];
    return pids.includes(user.uid);
  }
  return true;
}

export function canListCollection(colPath: string, user: SessionRecord | null): boolean {
  const norm = colPath.replace(/^\/+|\/+$/g, '');
  const parts = norm.split('/');
  if (norm === 'media' || norm === 'albums') return true; // filtered per-doc above
  if (
    parts[0] === 'tours' &&
    parts.length === 3 &&
    (parts[2] === 'routes' || parts[2] === 'itinerary' || parts[2] === 'announcements')
  ) {
    return true;
  }
  if (!user) return false;
  if (norm === 'admins') return user.isAdmin;
  if (parts[0] === 'users' && parts[2] === 'private') return false;
  return true;
}

export function canWriteDoc(
  docPath: string,
  op: 'create' | 'set' | 'update' | 'delete',
  user: SessionRecord | null,
  incoming?: DocData,
): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;

  const norm = docPath.replace(/^\/+|\/+$/g, '');
  const parts = norm.split('/');
  const existing = getDocData(norm);

  if (norm === 'settings/global' || parts[0] === 'admins') return false;

  if (parts[0] === 'users' && parts.length === 2) {
    if (parts[1] !== user.uid) return false;
    if (op === 'delete') return false;
    if (incoming && ('role' in incoming || 'status' in incoming) && existing) {
      if (incoming.role !== undefined && incoming.role !== existing.role) return false;
      if (incoming.status !== undefined && incoming.status !== existing.status) return false;
    }
    return true;
  }
  if (parts[0] === 'users' && parts[2] === 'private') {
    return parts[1] === user.uid && op !== 'delete';
  }
  if (parts[0] === 'tours' && parts.length === 2) return false;
  if (parts[0] === 'tours' && parts.length === 4) {
    const sub = parts[2];
    if (sub === 'itinerary' || sub === 'routes' || sub === 'announcements') return false;
    if (sub === 'expenses') {
      if (op === 'create' || op === 'set') return !incoming || incoming.createdBy === user.uid;
      return existing?.createdBy === user.uid;
    }
    if (sub === 'checklist') {
      return op !== 'delete';
    }
  }
  if (parts[0] === 'media' && parts.length === 2) {
    if (op === 'create' || op === 'set') return !incoming || incoming.uploaderId === user.uid;
    if (op === 'delete') return existing?.uploaderId === user.uid;
    if (existing?.uploaderId === user.uid) return true;
    const keys = Object.keys(incoming || {});
    return keys.every((k) => ['likesCount', 'commentsCount', 'favoriteBy', 'contestVotes', 'faceLabels'].includes(k));
  }
  if (parts[0] === 'media' && parts[2] === 'comments') {
    if (op === 'create' || op === 'set') return !incoming || incoming.authorId === user.uid;
    return existing?.authorId === user.uid;
  }
  if (parts[0] === 'albums') {
    if (op === 'delete') return false;
    return !existing || existing.createdBy === user.uid;
  }
  if (parts[0] === 'faceProfiles') return op !== 'delete';
  if (parts[0] === 'conversations' && parts.length === 2) {
    const pids = Array.isArray(existing?.participantIds)
      ? existing!.participantIds
      : Array.isArray(incoming?.participantIds)
        ? incoming!.participantIds
        : [];
    return op !== 'delete' && pids.includes(user.uid);
  }
  if (parts[0] === 'conversations' && parts[2] === 'messages') {
    const conv = getDocData(`conversations/${parts[1]}`);
    const pids = Array.isArray(conv?.participantIds) ? conv!.participantIds : [];
    if (!pids.includes(user.uid)) return false;
    if (op === 'create' || op === 'set') return !incoming || incoming.senderId === user.uid;
    return existing?.senderId === user.uid || op === 'update';
  }
  if (parts[0] === 'groups') {
    if (parts.length === 2) return op !== 'delete';
    if (parts[2] === 'members') return parts[3] === user.uid;
    if (parts[2] === 'messages') {
      if (op === 'create' || op === 'set') return !incoming || incoming.senderId === user.uid;
      return existing?.senderId === user.uid || op === 'update';
    }
    if (parts[2] === 'polls') {
      if (op === 'create' || op === 'set') return !incoming || incoming.createdBy === user.uid;
      return op === 'update';
    }
  }
  if (parts[0] === 'locations' && parts.length === 2) return parts[1] === user.uid;
  if (parts[0] === 'notifications' && parts.length === 2) {
    if (op === 'create' || op === 'set') return true;
    return existing?.recipientId === user.uid;
  }
  if (parts[0] === 'activityLogs') {
    return (op === 'create' || op === 'set') && (!incoming || incoming.actorId === user.uid);
  }
  return false;
}

export function ensureSeededDefaults(): void {
  const settings = getDocData('settings/global');
  if (!settings) {
    const now = new Date().toISOString();
    setDocData('settings/global', {
      appName: 'TourMate',
      guestGalleryEnabled: true,
      publicDownloadEnabled: true,
      originalDownloadEnabled: true,
      aiFaceRecognitionEnabled: true,
      maxUploadSizeMb: 25,
      storageQuotaMb: 2000,
      activeTourId: 'wayanad-2025',
      updatedAt: now,
    });
  }
  const existingAdmin = getDocData(`users/${ADMIN_UID}`);
  if (!existingAdmin) {
    const now = new Date().toISOString();
    setDocData(`users/${ADMIN_UID}`, {
      uid: ADMIN_UID,
      displayName: 'Dilshad (Super Admin)',
      username: ADMIN_USERNAME,
      role: 'super_admin',
      status: 'active',
      bio: 'TourMate Super Admin · Wayanad Organizer',
      photoURL: '',
      locationSharingEnabled: false,
      faceConsent: false,
      joinedAt: now,
      updatedAt: now,
    });
    setDocData(`users/${ADMIN_UID}/private/info`, {
      uid: ADMIN_UID,
      email: '',
      phone: '',
      birthday: '',
      emergencyContact: '',
      updatedAt: now,
    });
    setDocData(`admins/${ADMIN_UID}`, {
      uid: ADMIN_UID,
      username: ADMIN_USERNAME,
      grantedAt: now,
    });
  }
  // Seed starter Wayanad tour once if missing
  if (!getDocData('tours/wayanad-2025')) {
    const now = new Date().toISOString();
    setDocData('tours/wayanad-2025', {
      title: 'Wayanad Friends Trip',
      location: 'Wayanad, Kerala, India',
      coverImage: '/src/assets/images/wayanad_hero_splash_1797785514129.jpg',
      startDate: '2026-12-22',
      endDate: '2026-12-23',
      progress: 35,
      description: 'A 2-day private friends tour through the misty tea estates, waterfalls, and mountain peaks of Wayanad.',
      hotelInfo: 'Green Mist Resort, Kalpetta — Check-in 01:00 PM',
      meetingPoint: 'Kozhikode Railway Station (Main Gate) at 06:30 AM',
      travelDetails: 'Private Tempo Traveller (AC, 26-seater)',
      emergencyInfo: 'Kerala Police: 112 · Ambulance: 108',
      tourRules: 'Keep time at stops, stay together on trails, no littering, keep live GPS opt-in.',
      totalBudget: 84000,
      status: 'upcoming',
      createdBy: ADMIN_UID,
      createdAt: now,
      updatedAt: now,
    });
    const stops = [
      { name: 'Lakkidi Viewpoint (Start)', lat: 11.5125, lng: 76.0209, category: 'start', distanceLabel: '0 km', etaLabel: 'Start' },
      { name: 'Chembra Peak Base', lat: 11.5162, lng: 76.0897, category: 'attraction', distanceLabel: '14 km', etaLabel: '28 min' },
      { name: 'Banasura Sagar Dam', lat: 11.6701, lng: 75.9577, category: 'attraction', distanceLabel: '44 km', etaLabel: '1h 10m' },
      { name: 'Soochipara Waterfalls', lat: 11.5117, lng: 76.1636, category: 'attraction', distanceLabel: '62 km', etaLabel: '1h 35m' },
      { name: 'Edakkal Caves', lat: 11.6267, lng: 76.2345, category: 'end', distanceLabel: '78 km', etaLabel: '2h 05m' },
    ];
    stops.forEach((s, i) => {
      setDocData(`tours/wayanad-2025/routes/stop_${i + 1}`, {
        tourId: 'wayanad-2025',
        ...s,
        order: i + 1,
        updatedAt: now,
      });
    });
    const itin = [
      { day: 1, dateLabel: 'Day 1', time: '06:30 AM', title: 'Departure from Kozhikode', location: 'Kozhikode Station', category: 'departure' },
      { day: 1, dateLabel: 'Day 1', time: '09:00 AM', title: 'Lakkidi Viewpoint', location: 'Thamarassery Churam', category: 'attraction' },
      { day: 1, dateLabel: 'Day 1', time: '11:30 AM', title: 'Chembra Peak Base', location: 'Meppadi', category: 'attraction' },
      { day: 1, dateLabel: 'Day 1', time: '04:00 PM', title: 'Banasura Sagar Dam', location: 'Padinjarathara', category: 'attraction' },
      { day: 2, dateLabel: 'Day 2', time: '08:30 AM', title: 'Edakkal Caves', location: 'Ambukuthi Hills', category: 'attraction' },
      { day: 2, dateLabel: 'Day 2', time: '12:00 PM', title: 'Soochipara Waterfalls', location: 'Vellarimala', category: 'attraction' },
      { day: 2, dateLabel: 'Day 2', time: '04:30 PM', title: 'Return Journey', location: 'Wayanad → Kozhikode', category: 'return' },
    ];
    itin.forEach((item, i) => {
      setDocData(`tours/wayanad-2025/itinerary/itin_${i + 1}`, {
        tourId: 'wayanad-2025',
        ...item,
        notes: '',
        completed: false,
        order: i + 1,
        updatedAt: now,
      });
    });
    setDocData('tours/wayanad-2025/announcements/welcome', {
      tourId: 'wayanad-2025',
      title: 'Welcome to TourMate!',
      body: 'Upload unlimited photos in the 5-column Gallery, share files in Group Chat, and follow our live roadmap on Map.',
      priority: 'important',
      authorId: ADMIN_UID,
      authorName: 'Dilshad (Super Admin)',
      createdAt: now,
    });
    setDocData('groups/wayanad-main-group', {
      name: 'Afnan Friends',
      description: 'Official Afnan Friends group chat for updates, polls & photos.',
      photoURL: '/afnan-logo.png',
      isMainGroup: true,
      createdBy: ADMIN_UID,
      memberCount: 1,
      pinnedMessage: 'Welcome to Afnan Friends!',
      lastMessageText: 'Afnan Friends group ready — say hi!',
      lastMessageAt: now,
      createdAt: now,
    });
    setDocData(`groups/wayanad-main-group/members/${ADMIN_UID}`, {
      uid: ADMIN_UID,
      displayName: 'Dilshad (Super Admin)',
      role: 'admin',
      muted: false,
      joinedAt: now,
    });
  } else {
    // Auto-migrate existing main group name, icon & accurate memberCount to Afnan Friends
    const existingGroup = getDocData('groups/wayanad-main-group');
    const actualCount = listCollectionDocs('groups/wayanad-main-group/members').length;
    if (
      existingGroup &&
      (!existingGroup.name ||
        existingGroup.name === 'Wayanad Trip Group' ||
        !existingGroup.photoURL ||
        Number(existingGroup.memberCount) !== actualCount)
    ) {
      setDocData('groups/wayanad-main-group', {
        ...existingGroup,
        name: existingGroup.name === 'Wayanad Trip Group' || !existingGroup.name ? 'Afnan Friends' : existingGroup.name,
        photoURL: existingGroup.photoURL || '/afnan-logo.png',
        description: existingGroup.description || 'Official Afnan Friends group chat for updates, polls & photos.',
        memberCount: actualCount,
      });
    }
  }
}
