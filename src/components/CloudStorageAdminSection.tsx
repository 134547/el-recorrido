import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  HardDrive,
  RefreshCw,
  Check,
  AlertCircle,
  Copy,
  Archive,
  RotateCcw,
  Images,
  Video,
  FileText,
  Mic,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { getAuthBearerHeaders } from '../lib/firebase.ts';
import { formatBytes, formatRelativeTime } from '../lib/files.ts';

interface TursoFileItem {
  fileId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  context: string;
  uploaderName: string;
  isPublic: boolean;
  createdAt: string;
}

interface BackupItem {
  id: string;
  backup_type: string;
  created_by: string;
  record_count: number;
  media_count: number;
  size_bytes: number;
  created_at: string;
  source?: string;
}

interface StorageOverview {
  supabase: {
    configured: boolean;
    ready: boolean;
    coreCheck?: { reachable: boolean; ready: boolean; missingTables: string[]; error?: string } | null;
    mediaFilesTable: boolean;
    appBackupsTable: boolean;
    indexedMediaCount: number;
  };
  turso: {
    configured: boolean;
    ready: boolean;
    tables: string[];
    fileCount: number;
    totalBytes: number;
    photoCount: number;
    videoCount: number;
    audioCount: number;
    documentCount: number;
    chatAttachmentCount: number;
    recentFiles: TursoFileItem[];
    error?: string;
  };
  backups: BackupItem[];
}

const SUPABASE_UPDATE_SQL = `CREATE TABLE IF NOT EXISTS public.media_files (file_id text PRIMARY KEY, storage_provider text NOT NULL DEFAULT 'turso', url text NOT NULL, original_name text NOT NULL, mime_type text NOT NULL DEFAULT 'application/octet-stream', size_bytes bigint NOT NULL DEFAULT 0, sha256 text NOT NULL DEFAULT '', context text NOT NULL DEFAULT 'gallery', conversation_id text NOT NULL DEFAULT '', group_id text NOT NULL DEFAULT '', uploader_id text NOT NULL DEFAULT '', uploader_name text NOT NULL DEFAULT '', is_public boolean NOT NULL DEFAULT true, is_deleted boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS public.app_backups (id text PRIMARY KEY, backup_type text NOT NULL DEFAULT 'manual', created_by text NOT NULL DEFAULT 'Super Admin', record_count integer NOT NULL DEFAULT 0, media_count integer NOT NULL DEFAULT 0, size_bytes bigint NOT NULL DEFAULT 0, snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE INDEX IF NOT EXISTS idx_media_files_created ON public.media_files (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_files_sha256 ON public.media_files (sha256);
CREATE INDEX IF NOT EXISTS idx_app_backups_created ON public.app_backups (created_at DESC);
ALTER TABLE public.media_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_backups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.media_files FROM anon, authenticated;
REVOKE ALL ON TABLE public.app_backups FROM anon, authenticated;
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.media_files TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.app_backups TO service_role;
NOTIFY pgrst, 'reload schema';`;

export function CloudStorageAdminSection() {
  const [data, setData] = useState<StorageOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupItem | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const headers = await getAuthBearerHeaders();
      const res = await fetch('/api/admin/storage/overview', { headers });
      if (!res.ok) throw new Error('Could not load storage overview.');
      const json = (await res.json()) as StorageOverview;
      setData(json);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to load status.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleInitTurso = async () => {
    setBusyAction('init-turso');
    setNotice(null);
    try {
      const headers = await getAuthBearerHeaders();
      const res = await fetch('/api/admin/storage/init-turso', { method: 'POST', headers });
      const json = (await res.json()) as { ok?: boolean; tables?: string[]; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Could not initialize Turso tables.');
      setNotice({ kind: 'ok', text: `Turso tables verified: ${(json.tables || []).join(', ')}` });
      await loadOverview();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Turso init failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateBackup = async (type: 'manual' | 'daily' | 'weekly' | 'monthly') => {
    setBusyAction(`backup-${type}`);
    setNotice(null);
    try {
      const headers = { ...(await getAuthBearerHeaders()), 'Content-Type': 'application/json' };
      const res = await fetch('/api/admin/storage/backup', {
        method: 'POST',
        headers,
        body: JSON.stringify({ type }),
      });
      const json = (await res.json()) as { ok?: boolean; backup?: BackupItem & { savedToTable?: boolean }; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Backup failed.');
      setNotice({
        kind: 'ok',
        text: json.backup?.savedToTable
          ? `Backup saved in Supabase (${json.backup.record_count} records).`
          : `Backup saved (${json.backup?.record_count || 0} records). Run SQL update to enable app_backups table.`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Backup failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreBackup = async () => {
    if (!restoreTarget) return;
    const backupId = restoreTarget.id;
    setRestoreTarget(null);
    setBusyAction(`restore-${backupId}`);
    setNotice(null);
    try {
      const headers = await getAuthBearerHeaders();
      const res = await fetch(`/api/admin/storage/backups/${encodeURIComponent(backupId)}/restore`, {
        method: 'POST',
        headers,
      });
      const json = (await res.json()) as { ok?: boolean; restoredCount?: number; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Restore failed.');
      setNotice({
        kind: 'ok',
        text: `Restored ${json.restoredCount || 0} records (safety backup created first).`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Restore failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_UPDATE_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      setShowSql(true);
    }
  };

  if (loading) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
        Checking Supabase &amp; Turso storage...
      </div>
    );
  }

  const sb = data?.supabase;
  const turso = data?.turso;
  const needsSqlUpdate = Boolean(sb?.configured && (!sb.mediaFilesTable || !sb.appBackupsTable));

  return (
    <div className="space-y-3">
      {notice && (
        <div
          className={`rounded-xl px-3 py-2 text-[11px] font-medium flex items-center gap-2 ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
          }`}
        >
          {notice.kind === 'ok' ? <Check className="w-3.5 h-3.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
          <span className="min-w-0">{notice.text}</span>
        </div>
      )}

      {/* Header Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              Supabase + Turso Storage
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
              All images, videos, voice notes &amp; attachments save directly to Turso. Records, metadata &amp; backups save to Supabase.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 shrink-0"
            aria-label="Refresh storage status"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Status Grid */}
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <Database className="w-3.5 h-3.5 text-emerald-500" />
              Supabase
            </div>
            <p className={`text-[10px] font-semibold ${sb?.ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {sb?.ready ? 'Connected & Active' : sb?.configured ? 'Schema Needs Check' : 'Not Configured'}
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              media_files: {sb?.mediaFilesTable ? 'Ready' : 'Run SQL'} · app_backups: {sb?.appBackupsTable ? 'Ready' : 'Run SQL'}
            </p>
          </div>

          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <HardDrive className="w-3.5 h-3.5 text-sky-500" />
              Turso Media
            </div>
            <p className={`text-[10px] font-semibold ${turso?.ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {turso?.ready ? 'Tables Live & Saving' : turso?.configured ? 'Needs Init' : 'Not Configured'}
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {turso?.tables?.includes('media_blobs') ? 'media_blobs, media_chunks' : 'Pending init'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleInitTurso}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold disabled:opacity-60"
          >
            {busyAction === 'init-turso' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HardDrive className="w-3.5 h-3.5" />}
            Verify / Add Turso Tables
          </button>
          <button
            type="button"
            onClick={handleCopySql}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-semibold"
          >
            {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSql ? 'SQL Copied!' : 'Copy Supabase SQL'}
          </button>
        </div>
      </div>

      {/* Supabase SQL Update Banner / Accordion */}
      <div
        className={`rounded-2xl border p-3 space-y-2 ${
          needsSqlUpdate
            ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowSql((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-left"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-white">
              {needsSqlUpdate ? 'Supabase Table Update SQL (Run Once)' : 'Supabase Table Update SQL'}
            </p>
            <p className="text-[10px] text-slate-600 dark:text-slate-400">
              {needsSqlUpdate
                ? 'Paste into Supabase Dashboard → SQL Editor to add media_files & app_backups.'
                : 'Both media_files and app_backups tables are active in Supabase.'}
            </p>
          </div>
          {showSql ? <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />}
        </button>
        {showSql && (
          <pre className="text-[9px] leading-relaxed font-mono bg-slate-950 text-emerald-300 p-2.5 rounded-xl overflow-x-auto max-h-56">
            {SUPABASE_UPDATE_SQL}
          </pre>
        )}
      </div>

      {/* Turso Media KPIs */}
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center">
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Total Files</p>
          <p className="font-display font-bold text-base text-slate-900 dark:text-white">{turso?.fileCount ?? 0}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center">
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Turso Used</p>
          <p className="font-display font-bold text-base text-sky-600 dark:text-sky-400">{formatBytes(turso?.totalBytes ?? 0)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center">
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Photos</p>
          <p className="font-display font-bold text-base text-emerald-600 dark:text-emerald-400">{turso?.photoCount ?? 0}</p>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5 text-[10px]">
        <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center gap-1 justify-center">
          <Video className="w-3 h-3 text-purple-500" />
          <span className="font-semibold text-slate-800 dark:text-slate-100">{turso?.videoCount ?? 0}</span>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center gap-1 justify-center">
          <Mic className="w-3 h-3 text-amber-500" />
          <span className="font-semibold text-slate-800 dark:text-slate-100">{turso?.audioCount ?? 0}</span>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center gap-1 justify-center">
          <FileText className="w-3 h-3 text-sky-500" />
          <span className="font-semibold text-slate-800 dark:text-slate-100">{turso?.documentCount ?? 0}</span>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center gap-1 justify-center">
          <MessageSquare className="w-3 h-3 text-emerald-500" />
          <span className="font-semibold text-slate-800 dark:text-slate-100">{turso?.chatAttachmentCount ?? 0}</span>
        </div>
      </div>

      {/* Backups (Supabase) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
              <Archive className="w-3.5 h-3.5 text-emerald-500" />
              Supabase Database Backups
            </h3>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Restoring automatically creates a safety backup first.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCreateBackup('manual')}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold disabled:opacity-60 shrink-0"
          >
            {busyAction === 'backup-manual' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Archive className="w-3 h-3" />}
            Backup Now
          </button>
        </div>

        <div className="flex gap-1.5 flex-wrap">
          {(['daily', 'weekly', 'monthly'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => void handleCreateBackup(t)}
              disabled={busyAction !== null}
              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 capitalize disabled:opacity-60"
            >
              {busyAction === `backup-${t}` ? 'Saving...' : `Save ${t}`}
            </button>
          ))}
        </div>

        {(data?.backups || []).length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 py-2 text-center">
            No backups created yet. Tap Backup Now to snapshot your Supabase records.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {data!.backups.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 capitalize">
                    {b.backup_type.replace('_', ' ')} · {b.record_count} recs
                  </p>
                  <p className="text-[9px] text-slate-500 dark:text-slate-400 truncate">
                    {formatBytes(b.size_bytes)} · {b.media_count} Turso files · {formatRelativeTime(b.created_at)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRestoreTarget(b)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Turso Media Files */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
        <h3 className="font-display font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
          <Images className="w-3.5 h-3.5 text-sky-500" />
          Recent Files in Turso
        </h3>
        {(turso?.recentFiles || []).length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 py-2 text-center">
            New gallery photos, camera snaps &amp; chat attachments will appear here automatically.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {turso!.recentFiles.map((f) => (
              <div
                key={f.fileId}
                className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/50 dark:border-slate-700/50"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {f.originalName}
                  </p>
                  <p className="text-[9px] text-slate-500 dark:text-slate-400 truncate">
                    {formatBytes(f.sizeBytes)} · {f.context.replace('_', ' ')} · {f.uploaderName || 'Member'}
                  </p>
                </div>
                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 shrink-0">
                  {f.isPublic ? 'Public' : 'Private'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Restore Confirmation Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 max-w-xs w-full space-y-3 shadow-xl">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">Restore Backup?</h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              Restore <strong>{restoreTarget.record_count}</strong> records from{' '}
              <strong>{restoreTarget.backup_type.replace('_', ' ')}</strong> backup? A fresh safety backup of your current database will be saved first.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRestoreBackup}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
              >
                Restore Safely
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
