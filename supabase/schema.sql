-- =====================================================================
-- Afnan Friends (TourMate) — Complete Supabase SQL Schema
-- Run this entire script in: Supabase Dashboard -> SQL Editor -> New Query
-- =====================================================================

-- 1. Users & Super Admin accounts (scrypt-hashed passwords + profile metadata)
create table if not exists public.app_users (
  uid text primary key,
  username text unique not null,
  display_name text not null,
  role text not null default 'member' check (role in ('super_admin', 'member', 'guest')),
  status text not null default 'active' check (status in ('active', 'inactive')),
  password_salt text not null,
  password_hash text not null,
  phone text not null default '',
  bio text not null default '',
  photo_url text not null default '',
  last_login_at timestamptz,
  login_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_app_users_username on public.app_users (lower(username));
create index if not exists idx_app_users_role on public.app_users (role);

-- 2. All App Data (tours, routes, itinerary, announcements, expenses, checklist,
--    gallery metadata, albums, groups, DMs, messages, polls, GPS, notifications, settings)
create table if not exists public.app_documents (
  path text primary key,
  collection_path text not null,
  doc_id text not null,
  data_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_app_documents_col on public.app_documents (collection_path);
create index if not exists idx_app_documents_updated on public.app_documents (updated_at desc);

-- 3. Login Audit Logs (who logged in, role, success/failed/blocked, IP, device, time)
create table if not exists public.login_logs (
  id uuid primary key default gen_random_uuid(),
  uid text,
  username text not null,
  display_name text not null default '',
  role text not null default 'member',
  status text not null check (status in ('success', 'failed', 'blocked')),
  reason text not null default '',
  ip_address text not null default '',
  user_agent text not null default '',
  logged_in_at timestamptz not null default now()
);

create index if not exists idx_login_logs_time on public.login_logs (logged_in_at desc);
create index if not exists idx_login_logs_username on public.login_logs (lower(username));
create index if not exists idx_login_logs_uid on public.login_logs (uid);

-- 4. Active Sessions (persists logins safely across server restarts)
create table if not exists public.user_sessions (
  token_hash text primary key,
  uid text not null,
  username text not null,
  display_name text not null,
  role text not null,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_user_sessions_uid on public.user_sessions (uid);
create index if not exists idx_user_sessions_expires on public.user_sessions (expires_at);

-- =====================================================================
-- Row Level Security — Strict Server-Side Access Only (via service_role)
-- Blocks public browser / anon key from reading hashes, chats, or logs
-- =====================================================================
alter table public.app_users enable row level security;
alter table public.app_documents enable row level security;
alter table public.login_logs enable row level security;
alter table public.user_sessions enable row level security;

revoke all on table public.app_users from anon, authenticated;
revoke all on table public.app_documents from anon, authenticated;
revoke all on table public.login_logs from anon, authenticated;
revoke all on table public.user_sessions from anon, authenticated;

grant usage on schema public to service_role;
grant all privileges on table public.app_users to service_role;
grant all privileges on table public.app_documents to service_role;
grant all privileges on table public.login_logs to service_role;
grant all privileges on table public.user_sessions to service_role;
grant usage, select on all sequences in schema public to service_role;

notify pgrst, 'reload schema';

-- If upgrading from an older version of this script, drop strict FKs so env-admin overrides never fail inserts
do $$
begin
  if exists (
    select 1 from information_schema.table_constraints
    where table_schema = 'public' and table_name = 'login_logs' and constraint_type = 'FOREIGN KEY'
  ) then
    execute (
      select string_agg('alter table public.login_logs drop constraint ' || quote_ident(constraint_name) || ';', ' ')
      from information_schema.table_constraints
      where table_schema = 'public' and table_name = 'login_logs' and constraint_type = 'FOREIGN KEY'
    );
  end if;
  if exists (
    select 1 from information_schema.table_constraints
    where table_schema = 'public' and table_name = 'user_sessions' and constraint_type = 'FOREIGN KEY'
  ) then
    execute (
      select string_agg('alter table public.user_sessions drop constraint ' || quote_ident(constraint_name) || ';', ' ')
      from information_schema.table_constraints
      where table_schema = 'public' and table_name = 'user_sessions' and constraint_type = 'FOREIGN KEY'
    );
  end if;
end $$;
