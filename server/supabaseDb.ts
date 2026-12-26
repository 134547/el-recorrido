export interface SupabaseUserRow {
  uid: string;
  username: string;
  display_name: string;
  role: 'super_admin' | 'member' | 'guest';
  status: 'active' | 'inactive';
  password_salt: string;
  password_hash: string;
  phone?: string;
  bio?: string;
  photo_url?: string;
  last_login_at?: string | null;
  login_count?: number;
  created_at: string;
  updated_at: string;
}

export interface SupabaseDocumentRow {
  path: string;
  collection_path: string;
  doc_id: string;
  data_json: Record<string, unknown>;
  updated_at: string;
}

export interface SupabaseSessionRow {
  token_hash: string;
  uid: string;
  username: string;
  display_name: string;
  role: 'super_admin' | 'member' | 'guest';
  is_admin: boolean;
  created_at: string;
  expires_at: string;
}

export interface SupabaseLoginLogRow {
  id?: string;
  uid?: string | null;
  username: string;
  display_name: string;
  role: string;
  status: 'success' | 'failed' | 'blocked';
  reason?: string;
  ip_address?: string;
  user_agent?: string;
  logged_in_at: string;
}

const REQUIRED_TABLES = ['app_users', 'app_documents', 'login_logs', 'user_sessions'] as const;

function getRawUrl(): string {
  return (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

function getBaseUrl(): string {
  const raw = getRawUrl();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return '';
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

function getServiceKey(): string {
  return (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
}

export function isSupabaseConfigured(): boolean {
  const url = getBaseUrl();
  const key = getServiceKey();
  return Boolean(url && key && key.length >= 20);
}

export function getSupabaseConfigStatus() {
  const hasRawUrl = Boolean(getRawUrl());
  const validUrl = Boolean(getBaseUrl());
  const hasServiceKey = Boolean(getServiceKey());
  return {
    configured: isSupabaseConfigured(),
    hasUrl: hasRawUrl,
    validUrl,
    hasServiceKey,
  };
}

function redactSecret(msg: string): string {
  const key = getServiceKey();
  if (!key) return msg;
  return msg.split(key).join('[REDACTED]');
}

function isLegacyJwtKey(key: string): boolean {
  return key.startsWith('eyJ') && key.split('.').length === 3;
}

function getHeaders(extra?: Record<string, string>): Record<string, string> {
  const key = getServiceKey();
  const base: Record<string, string> = {
    apikey: key,
    'Content-Type': 'application/json',
    ...extra,
  };
  // Legacy Supabase JWT service_role keys require Authorization: Bearer <jwt>.
  // New sb_secret_* keys must only be sent in apikey header (sending Bearer causes PostgREST JWT errors).
  if (isLegacyJwtKey(key)) {
    base.Authorization = `Bearer ${key}`;
  }
  return base;
}

async function sbFetch(pathAndQuery: string, init: RequestInit = {}): Promise<Response> {
  const base = getBaseUrl();
  if (!base || !isSupabaseConfigured()) {
    throw new Error('Supabase is not configured.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch(`${base}${pathAndQuery}`, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------
// Health / Schema Check
// ---------------------------------------------------------
export async function supabaseCheckTables(): Promise<{
  reachable: boolean;
  ready: boolean;
  missingTables: string[];
  error?: string;
}> {
  if (!isSupabaseConfigured()) {
    return { reachable: false, ready: false, missingTables: [...REQUIRED_TABLES], error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.' };
  }
  const key = getServiceKey();
  if (key.startsWith('sb_publishable_')) {
    return {
      reachable: true,
      ready: false,
      missingTables: [],
      error: 'Publishable key detected. Please use the Secret key (sb_secret_...) or legacy service_role key in SUPABASE_SERVICE_ROLE_KEY.',
    };
  }
  const missing: string[] = [];
  let lastErr = '';
  let reachable = false;
  for (const tbl of REQUIRED_TABLES) {
    try {
      const res = await sbFetch(`/rest/v1/${tbl}?select=*&limit=0`, {
        method: 'GET',
        headers: getHeaders(),
      });
      if (res.ok) {
        reachable = true;
      } else if (res.status === 404 || res.status === 400) {
        const body = redactSecret(await res.text().catch(() => ''));
        if (body.includes('PGRST205') || body.includes('Could not find the table') || body.includes('does not exist') || res.status === 404) {
          reachable = true;
          missing.push(tbl);
        } else {
          lastErr = `Table ${tbl} returned ${res.status}`;
        }
      } else {
        const body = redactSecret(await res.text().catch(() => ''));
        lastErr = `Supabase returned ${res.status}: ${body.slice(0, 140)}`;
        if (res.status === 401 || res.status === 403) {
          const hint = body.includes('permission denied')
            ? 'Run supabase/schema.sql to grant service_role access.'
            : isLegacyJwtKey(key)
              ? 'Invalid or anon JWT key — paste the service_role (or sb_secret_) key.'
              : 'Key rejected by Supabase — copy the full Secret key (sb_secret_...) or legacy service_role JWT key.';
          return { reachable: true, ready: false, missingTables: [], error: `Supabase ${res.status}: ${hint}` };
        }
      }
    } catch (err) {
      lastErr = redactSecret(err instanceof Error ? err.message : String(err));
      return { reachable: false, ready: false, missingTables: [...REQUIRED_TABLES], error: lastErr };
    }
  }
  return {
    reachable,
    ready: reachable && missing.length === 0 && !lastErr,
    missingTables: missing,
    ...(lastErr ? { error: lastErr } : {}),
  };
}

// ---------------------------------------------------------
// Users (app_users)
// ---------------------------------------------------------
export async function supabaseFetchUsers(): Promise<SupabaseUserRow[]> {
  if (!isSupabaseConfigured()) return [];
  const res = await sbFetch('/rest/v1/app_users?select=*&order=created_at.asc', {
    method: 'GET',
    headers: getHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Supabase fetch users failed (${res.status}): ${redactSecret(await res.text())}`);
  }
  return (await res.json()) as SupabaseUserRow[];
}

export async function supabaseFetchUserByUsername(username: string): Promise<SupabaseUserRow | null> {
  if (!isSupabaseConfigured()) return null;
  const norm = username.trim().toLowerCase();
  if (!norm) return null;
  const res = await sbFetch(
    `/rest/v1/app_users?username=eq.${encodeURIComponent(norm)}&select=*&limit=1`,
    {
      method: 'GET',
      headers: getHeaders(),
    },
  );
  if (!res.ok) {
    throw new Error(`Supabase fetch user failed (${res.status}): ${redactSecret(await res.text())}`);
  }
  const rows = (await res.json()) as SupabaseUserRow[];
  return rows[0] || null;
}

export async function supabaseUpsertUser(user: SupabaseUserRow): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch('/rest/v1/app_users?on_conflict=uid', {
    method: 'POST',
    headers: getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(user),
  });
  if (!res.ok) {
    throw new Error(`Supabase upsert user failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

export async function supabaseEnsureUserRow(user: SupabaseUserRow): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch('/rest/v1/app_users?on_conflict=uid', {
    method: 'POST',
    headers: getHeaders({ Prefer: 'resolution=ignore-duplicates,return=minimal' }),
    body: JSON.stringify(user),
  });
  if (!res.ok) {
    throw new Error(`Supabase ensure user failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

export async function supabaseUpsertUsersBatch(users: SupabaseUserRow[]): Promise<void> {
  if (!isSupabaseConfigured() || users.length === 0) return;
  const chunkSize = 100;
  for (let i = 0; i < users.length; i += chunkSize) {
    const chunk = users.slice(i, i + chunkSize);
    const res = await sbFetch('/rest/v1/app_users?on_conflict=uid', {
      method: 'POST',
      headers: getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(chunk),
    });
    if (!res.ok) {
      throw new Error(`Supabase batch upsert users failed (${res.status}): ${redactSecret(await res.text())}`);
    }
  }
}

export async function supabasePatchUser(uid: string, patch: Partial<SupabaseUserRow>): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch(`/rest/v1/app_users?uid=eq.${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    headers: getHeaders({ Prefer: 'return=minimal' }),
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    throw new Error(`Supabase patch user failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

export async function supabaseRecordUserLoginSuccess(uid: string, timestampIso: string): Promise<void> {
  if (!isSupabaseConfigured() || !uid) return;
  let nextCount = 1;
  try {
    const check = await sbFetch(`/rest/v1/app_users?uid=eq.${encodeURIComponent(uid)}&select=login_count&limit=1`, {
      method: 'GET',
      headers: getHeaders(),
    });
    if (check.ok) {
      const rows = (await check.json()) as Array<{ login_count?: number }>;
      if (rows[0]) {
        nextCount = (Number(rows[0].login_count) || 0) + 1;
      }
    }
  } catch {
    // Proceed with best-effort last_login_at patch
  }
  await supabasePatchUser(uid, {
    last_login_at: timestampIso,
    login_count: nextCount,
    updated_at: timestampIso,
  });
}

export async function supabaseDeleteUser(uid: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch(`/rest/v1/app_users?uid=eq.${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    headers: getHeaders({ Prefer: 'return=minimal' }),
  });
  if (!res.ok) {
    throw new Error(`Supabase delete user failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

// ---------------------------------------------------------
// App Documents (app_documents — ALL tours, chats, gallery, polls, settings, etc.)
// ---------------------------------------------------------
export async function supabaseFetchAllDocuments(): Promise<SupabaseDocumentRow[]> {
  if (!isSupabaseConfigured()) return [];
  const all: SupabaseDocumentRow[] = [];
  const pageSize = 1000;
  let offset = 0;

  while (true) {
    const res = await sbFetch(
      `/rest/v1/app_documents?select=path,collection_path,doc_id,data_json,updated_at&order=path.asc&limit=${pageSize}&offset=${offset}`,
      {
        method: 'GET',
        headers: getHeaders(),
      },
    );
    if (!res.ok) {
      throw new Error(`Supabase fetch documents failed (${res.status}): ${redactSecret(await res.text())}`);
    }
    const batch = (await res.json()) as SupabaseDocumentRow[];
    all.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
    if (offset > 50000) break; // safety guard
  }
  return all;
}

export async function supabaseUpsertDocument(doc: SupabaseDocumentRow): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch('/rest/v1/app_documents?on_conflict=path', {
    method: 'POST',
    headers: getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(doc),
  });
  if (!res.ok) {
    throw new Error(`Supabase upsert document failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

export async function supabaseUpsertDocumentsBatch(docs: SupabaseDocumentRow[]): Promise<void> {
  if (!isSupabaseConfigured() || docs.length === 0) return;
  const chunkSize = 100;
  for (let i = 0; i < docs.length; i += chunkSize) {
    const chunk = docs.slice(i, i + chunkSize);
    const res = await sbFetch('/rest/v1/app_documents?on_conflict=path', {
      method: 'POST',
      headers: getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(chunk),
    });
    if (!res.ok) {
      throw new Error(`Supabase batch upsert documents failed (${res.status}): ${redactSecret(await res.text())}`);
    }
  }
}

export async function supabaseDeleteDocument(docPath: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch(`/rest/v1/app_documents?path=eq.${encodeURIComponent(docPath)}`, {
    method: 'DELETE',
    headers: getHeaders({ Prefer: 'return=minimal' }),
  });
  if (!res.ok) {
    throw new Error(`Supabase delete document failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

// ---------------------------------------------------------
// Sessions (user_sessions)
// ---------------------------------------------------------
export async function supabaseFetchActiveSessions(nowIso: string): Promise<SupabaseSessionRow[]> {
  if (!isSupabaseConfigured()) return [];
  const res = await sbFetch(
    `/rest/v1/user_sessions?select=*&expires_at=gt.${encodeURIComponent(nowIso)}`,
    {
      method: 'GET',
      headers: getHeaders(),
    },
  );
  if (!res.ok) {
    throw new Error(`Supabase fetch sessions failed (${res.status}): ${redactSecret(await res.text())}`);
  }
  return (await res.json()) as SupabaseSessionRow[];
}

export async function supabaseFetchSessionByHash(tokenHash: string, nowIso: string): Promise<SupabaseSessionRow | null> {
  if (!isSupabaseConfigured() || !tokenHash) return null;
  const res = await sbFetch(
    `/rest/v1/user_sessions?select=*&token_hash=eq.${encodeURIComponent(tokenHash)}&expires_at=gt.${encodeURIComponent(nowIso)}&limit=1`,
    {
      method: 'GET',
      headers: getHeaders(),
    },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as SupabaseSessionRow[];
  return rows[0] || null;
}

export async function supabaseUpsertSession(sess: SupabaseSessionRow): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch('/rest/v1/user_sessions?on_conflict=token_hash', {
    method: 'POST',
    headers: getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(sess),
  });
  if (!res.ok) {
    throw new Error(`Supabase upsert session failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

export async function supabaseDeleteSession(tokenHash: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch(`/rest/v1/user_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, {
    method: 'DELETE',
    headers: getHeaders({ Prefer: 'return=minimal' }),
  });
  if (!res.ok) {
    throw new Error(`Supabase delete session failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

export async function supabaseDeleteSessionsForUser(uid: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const res = await sbFetch(`/rest/v1/user_sessions?uid=eq.${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    headers: getHeaders({ Prefer: 'return=minimal' }),
  });
  if (!res.ok) {
    throw new Error(`Supabase delete user sessions failed (${res.status}): ${redactSecret(await res.text())}`);
  }
}

export async function supabaseDeleteExpiredSessions(nowIso: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await sbFetch(`/rest/v1/user_sessions?expires_at=lte.${encodeURIComponent(nowIso)}`, {
    method: 'DELETE',
    headers: getHeaders({ Prefer: 'return=minimal' }),
  }).catch(() => {});
}

// ---------------------------------------------------------
// Login Audit Logs (login_logs)
// ---------------------------------------------------------
export async function supabaseRecordLoginLog(entry: SupabaseLoginLogRow): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const payload = {
    uid: entry.uid || null,
    username: entry.username,
    display_name: entry.display_name,
    role: entry.role,
    status: entry.status,
    reason: entry.reason || '',
    ip_address: entry.ip_address || '',
    user_agent: (entry.user_agent || '').slice(0, 240),
    logged_in_at: entry.logged_in_at,
  };
  const res = await sbFetch('/rest/v1/login_logs', {
    method: 'POST',
    headers: getHeaders({ Prefer: 'return=minimal' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = redactSecret(await res.text());
    if (res.status === 409 && text.includes('23503') && payload.uid) {
      const retry = await sbFetch('/rest/v1/login_logs', {
        method: 'POST',
        headers: getHeaders({ Prefer: 'return=minimal' }),
        body: JSON.stringify({ ...payload, uid: null }),
      });
      if (retry.ok) return;
    }
    throw new Error(`Supabase insert login_log failed (${res.status}): ${text}`);
  }
}

export async function supabaseFetchLoginLogs(maxRows = 50): Promise<SupabaseLoginLogRow[]> {
  if (!isSupabaseConfigured()) return [];
  const limit = Math.min(Math.max(1, maxRows), 200);
  const res = await sbFetch(
    `/rest/v1/login_logs?select=*&order=logged_in_at.desc&limit=${limit}`,
    {
      method: 'GET',
      headers: getHeaders(),
    },
  );
  if (!res.ok) {
    throw new Error(`Supabase fetch login_logs failed (${res.status}): ${redactSecret(await res.text())}`);
  }
  return (await res.json()) as SupabaseLoginLogRow[];
}

// ---------------------------------------------------------
// Optional Storage & Backup Tables (media_files, app_backups)
// Graceful fallback when user hasn't run the SQL update yet
// ---------------------------------------------------------
export interface SupabaseMediaFileRow {
  file_id: string;
  storage_provider: string;
  url: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  context: string;
  conversation_id?: string;
  group_id?: string;
  uploader_id: string;
  uploader_name: string;
  is_public: boolean;
  is_deleted?: boolean;
  created_at: string;
  updated_at: string;
}

export interface SupabaseBackupRow {
  id: string;
  backup_type: 'manual' | 'daily' | 'weekly' | 'monthly' | 'pre_restore';
  created_by: string;
  record_count: number;
  media_count: number;
  size_bytes: number;
  snapshot_json?: Record<string, unknown>;
  created_at: string;
}

export async function supabaseCheckStorageTables(): Promise<{
  mediaFilesTable: boolean;
  appBackupsTable: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return { mediaFilesTable: false, appBackupsTable: false };
  }
  const check = async (tbl: string) => {
    try {
      const res = await sbFetch(`/rest/v1/${tbl}?select=*&limit=0`, {
        method: 'GET',
        headers: getHeaders(),
      });
      return res.ok;
    } catch {
      return false;
    }
  };
  const [mediaFilesTable, appBackupsTable] = await Promise.all([
    check('media_files'),
    check('app_backups'),
  ]);
  return { mediaFilesTable, appBackupsTable };
}

export async function supabaseUpsertMediaFile(row: SupabaseMediaFileRow): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const res = await sbFetch('/rest/v1/media_files?on_conflict=file_id', {
      method: 'POST',
      headers: getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(row),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function supabasePatchMediaFile(fileId: string, patch: Partial<SupabaseMediaFileRow>): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const res = await sbFetch(`/rest/v1/media_files?file_id=eq.${encodeURIComponent(fileId)}`, {
      method: 'PATCH',
      headers: getHeaders({ Prefer: 'return=minimal' }),
      body: JSON.stringify(patch),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function supabaseDeleteMediaFile(fileId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  try {
    const res = await sbFetch(`/rest/v1/media_files?file_id=eq.${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: getHeaders({ Prefer: 'return=minimal' }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function supabaseFetchMediaFiles(maxRows = 50): Promise<{ ok: boolean; rows: SupabaseMediaFileRow[] }> {
  if (!isSupabaseConfigured()) return { ok: false, rows: [] };
  const limit = Math.min(Math.max(1, maxRows), 200);
  try {
    const res = await sbFetch(
      `/rest/v1/media_files?select=*&is_deleted=eq.false&order=created_at.desc&limit=${limit}`,
      { method: 'GET', headers: getHeaders() },
    );
    if (!res.ok) return { ok: false, rows: [] };
    return { ok: true, rows: (await res.json()) as SupabaseMediaFileRow[] };
  } catch {
    return { ok: false, rows: [] };
  }
}

export async function supabaseInsertBackup(row: SupabaseBackupRow): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Supabase not configured.' };
  try {
    const res = await sbFetch('/rest/v1/app_backups?on_conflict=id', {
      method: 'POST',
      headers: getHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(row),
    });
    if (!res.ok) {
      return { ok: false, error: redactSecret(await res.text().catch(() => `HTTP ${res.status}`)) };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: redactSecret(err instanceof Error ? err.message : String(err)) };
  }
}

export async function supabaseFetchBackups(maxRows = 25): Promise<{ ok: boolean; rows: SupabaseBackupRow[] }> {
  if (!isSupabaseConfigured()) return { ok: false, rows: [] };
  const limit = Math.min(Math.max(1, maxRows), 100);
  try {
    const res = await sbFetch(
      `/rest/v1/app_backups?select=id,backup_type,created_by,record_count,media_count,size_bytes,created_at&order=created_at.desc&limit=${limit}`,
      { method: 'GET', headers: getHeaders() },
    );
    if (!res.ok) return { ok: false, rows: [] };
    return { ok: true, rows: (await res.json()) as SupabaseBackupRow[] };
  } catch {
    return { ok: false, rows: [] };
  }
}

export async function supabaseFetchBackupById(id: string): Promise<SupabaseBackupRow | null> {
  if (!isSupabaseConfigured()) return null;
  try {
    const res = await sbFetch(
      `/rest/v1/app_backups?id=eq.${encodeURIComponent(id)}&select=*&limit=1`,
      { method: 'GET', headers: getHeaders() },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as SupabaseBackupRow[];
    return rows[0] || null;
  } catch {
    return null;
  }
}
