-- Afnan Friends (TourMate) — Supabase Update Script
-- Uses CURRENT_TIMESTAMP (no nested parentheses, safe for mobile SQL Editor)

CREATE TABLE IF NOT EXISTS public.media_files (
  file_id text PRIMARY KEY,
  storage_provider text NOT NULL DEFAULT 'turso',
  url text NOT NULL,
  original_name text NOT NULL,
  mime_type text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes bigint NOT NULL DEFAULT 0,
  sha256 text NOT NULL DEFAULT '',
  context text NOT NULL DEFAULT 'gallery',
  conversation_id text NOT NULL DEFAULT '',
  group_id text NOT NULL DEFAULT '',
  uploader_id text NOT NULL DEFAULT '',
  uploader_name text NOT NULL DEFAULT '',
  is_public boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.app_backups (
  id text PRIMARY KEY,
  backup_type text NOT NULL DEFAULT 'manual',
  created_by text NOT NULL DEFAULT 'Super Admin',
  record_count integer NOT NULL DEFAULT 0,
  media_count integer NOT NULL DEFAULT 0,
  size_bytes bigint NOT NULL DEFAULT 0,
  snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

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

NOTIFY pgrst, 'reload schema';
