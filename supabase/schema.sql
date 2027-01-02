-- ============================================================================
-- PagePulse — Pure Supabase (PostgreSQL + RLS + Realtime) Schema
-- Run this entire script once in Supabase Dashboard -> SQL Editor -> New Query
-- Safe to re-run (idempotent).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Helper Functions (Email Verification, Master Developer & Updated Timestamp)
-- ----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.is_verified_user()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    auth.uid() is not null
    and (
      coalesce((auth.jwt() -> 'user_metadata' ->> 'email_verified')::boolean, false) = true
      or exists (
        select 1
        from auth.users u
        where u.id = auth.uid()
          and u.email_confirmed_at is not null
      )
    );
$$;

create or replace function public.is_master_developer()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    public.is_verified_user()
    and lower(coalesce(auth.jwt() ->> 'email', '')) = 'darahouthr@gmail.com';
$$;

-- ----------------------------------------------------------------------------
-- 2. Tables
-- ----------------------------------------------------------------------------

create table if not exists public.pages (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  category text not null check (char_length(category) between 1 and 50),
  page_handle text not null default '' check (char_length(page_handle) <= 80),
  fb_page_id text not null default '' check (char_length(fb_page_id) <= 64 and fb_page_id ~ '^[a-zA-Z0-9_-]*$'),
  auto_sync_enabled boolean not null default false,
  last_synced_at text not null default '' check (char_length(last_synced_at) <= 40),
  daily_chat_target integer not null default 0 check (daily_chat_target between 0 and 100000),
  daily_comment_target integer not null default 0 check (daily_comment_target between 0 and 100000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pages_owner_id on public.pages(owner_id);
create index if not exists idx_pages_fb_page_id on public.pages(fb_page_id) where fb_page_id <> '';

create table if not exists public.daily_reports (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null references public.pages(id) on delete cascade,
  page_name text not null check (char_length(page_name) between 1 and 80),
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  chat_count integer not null default 0 check (chat_count between 0 and 1000000),
  comment_count integer not null default 0 check (comment_count between 0 and 1000000),
  note text not null default '' check (char_length(note) <= 300),
  sync_source text not null default 'manual' check (sync_source in ('manual', 'facebook')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_daily_reports_owner_date on public.daily_reports(owner_id, date desc);
create index if not exists idx_daily_reports_page_id on public.daily_reports(page_id);

create table if not exists public.page_interactions (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null references public.pages(id) on delete cascade,
  fb_page_id text not null default '' check (char_length(fb_page_id) <= 64 and fb_page_id ~ '^[a-zA-Z0-9_-]*$'),
  page_name text not null check (char_length(page_name) between 1 and 80),
  interaction_type text not null check (interaction_type in ('comment', 'chat')),
  external_id text not null check (external_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  actor_id text not null default '' check (char_length(actor_id) <= 64 and actor_id ~ '^[a-zA-Z0-9_-]*$'),
  actor_name text not null check (char_length(actor_name) between 1 and 120),
  message text not null default '' check (char_length(message) <= 300),
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  occurred_at text not null default '' check (char_length(occurred_at) <= 40),
  permalink_url text not null default '' check (char_length(permalink_url) <= 300),
  responder_id text not null default '' check (char_length(responder_id) <= 64 and responder_id ~ '^[a-zA-Z0-9_-]*$'),
  responder_name text not null default '' check (char_length(responder_name) <= 120),
  reply_message text not null default '' check (char_length(reply_message) <= 300),
  replied_at text not null default '' check (char_length(replied_at) <= 40),
  reply_to_name text not null default '' check (char_length(reply_to_name) <= 120),
  media_type text not null default '' check (media_type in ('', 'image', 'video', 'audio', 'sticker', 'file')),
  media_url text not null default '' check (char_length(media_url) <= 2000),
  media_preview_url text not null default '' check (char_length(media_preview_url) <= 2000),
  media_name text not null default '' check (char_length(media_name) <= 200),
  latest_sender_role text not null default '' check (latest_sender_role in ('', 'customer', 'responder')),
  latest_sender_name text not null default '' check (char_length(latest_sender_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_page_interactions_owner_date on public.page_interactions(owner_id, date desc);
create index if not exists idx_page_interactions_page_actor on public.page_interactions(page_id, actor_id) where actor_id <> '';
create index if not exists idx_page_interactions_fb_page on public.page_interactions(fb_page_id) where fb_page_id <> '';

create table if not exists public.missed_sla_alerts (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null references public.pages(id) on delete cascade,
  fb_page_id text not null default '' check (char_length(fb_page_id) <= 64 and fb_page_id ~ '^[a-zA-Z0-9_-]*$'),
  page_name text not null check (char_length(page_name) between 1 and 80),
  interaction_id text not null check (interaction_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  interaction_type text not null check (interaction_type in ('comment', 'chat')),
  external_id text not null check (external_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  actor_id text not null default '' check (char_length(actor_id) <= 64 and actor_id ~ '^[a-zA-Z0-9_-]*$'),
  actor_name text not null check (char_length(actor_name) between 1 and 120),
  message text not null default '' check (char_length(message) <= 300),
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  occurred_at text not null default '' check (char_length(occurred_at) <= 40),
  detected_overdue_at text not null default '' check (char_length(detected_overdue_at) <= 40),
  responder_id text not null default '' check (char_length(responder_id) <= 64 and responder_id ~ '^[a-zA-Z0-9_-]*$'),
  responder_name text not null default '' check (char_length(responder_name) <= 120),
  reply_message text not null default '' check (char_length(reply_message) <= 300),
  replied_at text not null default '' check (char_length(replied_at) <= 40),
  status text not null check (status in ('unreplied', 'replied_late')),
  duration_ms bigint not null default 0 check (duration_ms between 0 and 31536000000),
  permalink_url text not null default '' check (char_length(permalink_url) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_missed_sla_owner_date on public.missed_sla_alerts(owner_id, date desc);
create index if not exists idx_missed_sla_page_id on public.missed_sla_alerts(page_id);

create table if not exists public.chat_bots (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null default '' check (char_length(page_id) <= 128 and page_id ~ '^[a-zA-Z0-9_-]*$'),
  page_ids text[] not null default '{}'::text[] check (coalesce(array_length(page_ids, 1), 0) <= 100),
  page_name text not null default '' check (char_length(page_name) <= 80),
  title text not null check (char_length(title) between 1 and 80),
  category text not null default '' check (char_length(category) <= 40),
  emoji text not null default '' check (char_length(emoji) <= 16),
  text text not null default '' check (char_length(text) <= 2000),
  image_data_url text not null default '' check (char_length(image_data_url) <= 450000),
  image_url text not null default '' check (char_length(image_url) <= 2000 and (image_url = '' or image_url like 'https://%')),
  audio_data_url text not null default '' check (char_length(audio_data_url) <= 450000),
  audio_url text not null default '' check (char_length(audio_url) <= 2000 and (audio_url = '' or audio_url like 'https://%')),
  audio_name text not null default '' check (char_length(audio_name) <= 120),
  video_url text not null default '' check (char_length(video_url) <= 2000 and (video_url = '' or video_url like 'https://%')),
  video_name text not null default '' check (char_length(video_name) <= 120),
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 50),
  sort_order integer not null default 0 check (sort_order between 0 and 100000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.chat_bots
  add column if not exists page_ids text[] not null default '{}'::text[];

update public.chat_bots
  set page_ids = array[page_id]
  where page_id <> ''
    and coalesce(array_length(page_ids, 1), 0) = 0;

create index if not exists idx_chat_bots_owner_id on public.chat_bots(owner_id);

create table if not exists public.user_licenses (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null check (char_length(email) between 3 and 160),
  display_name text not null default '' check (char_length(display_name) <= 120),
  photo_url text not null default '' check (char_length(photo_url) <= 500 and (photo_url = '' or photo_url like 'https://%')),
  status text not null check (status in ('active', 'disabled')),
  plan text not null check (plan in ('trial', 'paid', 'developer')),
  trial_started_at_ms bigint not null check (trial_started_at_ms between 1700000000000 and 4102444800000),
  expires_at_ms bigint not null check (expires_at_ms between 1700000000000 and 4102444800000),
  note text not null default '' check (char_length(note) <= 300),
  last_login_at_ms bigint not null check (last_login_at_ms between 1700000000000 and 4102444800000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_config (
  id text primary key check (id = 'developer'),
  telegram_url text not null default '' check (char_length(telegram_url) <= 300 and (telegram_url = '' or telegram_url ~ '^https://(t\.me|telegram\.me)/[A-Za-z0-9_/+\-?=&.%]+$')),
  telegram_handle text not null default '' check (char_length(telegram_handle) <= 80),
  support_note text not null default '' check (char_length(support_note) <= 300),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. Triggers (updated_at + License Privilege Escalation Guard)
-- ----------------------------------------------------------------------------

drop trigger if exists trg_pages_updated_at on public.pages;
create trigger trg_pages_updated_at before update on public.pages
  for each row execute function public.set_updated_at();

drop trigger if exists trg_daily_reports_updated_at on public.daily_reports;
create trigger trg_daily_reports_updated_at before update on public.daily_reports
  for each row execute function public.set_updated_at();

drop trigger if exists trg_page_interactions_updated_at on public.page_interactions;
create trigger trg_page_interactions_updated_at before update on public.page_interactions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_missed_sla_alerts_updated_at on public.missed_sla_alerts;
create trigger trg_missed_sla_alerts_updated_at before update on public.missed_sla_alerts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_chat_bots_updated_at on public.chat_bots;
create trigger trg_chat_bots_updated_at before update on public.chat_bots
  for each row execute function public.set_updated_at();

drop trigger if exists trg_user_licenses_updated_at on public.user_licenses;
create trigger trg_user_licenses_updated_at before update on public.user_licenses
  for each row execute function public.set_updated_at();

drop trigger if exists trg_app_config_updated_at on public.app_config;
create trigger trg_app_config_updated_at before update on public.app_config
  for each row execute function public.set_updated_at();

create or replace function public.enforce_user_license_update_guard()
returns trigger
language plpgsql
set search_path = public, auth
as $$
begin
  -- Service role / SQL editor admin bypasses JWT checks
  if current_user in ('postgres', 'service_role') then
    return new;
  end if;

  if public.is_master_developer() then
    new.user_id = old.user_id;
    new.email = old.email;
    new.trial_started_at_ms = old.trial_started_at_ms;
    new.created_at = old.created_at;
    return new;
  end if;

  -- Regular users can only refresh profile fields & last_login_at_ms
  if new.user_id is distinct from old.user_id
     or new.email is distinct from old.email
     or new.status is distinct from old.status
     or new.plan is distinct from old.plan
     or new.trial_started_at_ms is distinct from old.trial_started_at_ms
     or new.expires_at_ms is distinct from old.expires_at_ms
     or new.note is distinct from old.note
     or new.created_at is distinct from old.created_at then
    raise exception 'Only the Master Developer can modify license status, plan, expiry, or notes.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_user_licenses_guard on public.user_licenses;
create trigger trg_user_licenses_guard before update on public.user_licenses
  for each row execute function public.enforce_user_license_update_guard();

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (RLS)
-- ----------------------------------------------------------------------------

alter table public.pages enable row level security;
alter table public.daily_reports enable row level security;
alter table public.page_interactions enable row level security;
alter table public.missed_sla_alerts enable row level security;
alter table public.chat_bots enable row level security;
alter table public.user_licenses enable row level security;
alter table public.app_config enable row level security;

-- pages
drop policy if exists "pages_select_own" on public.pages;
create policy "pages_select_own" on public.pages for select
  using (auth.uid() = owner_id);

drop policy if exists "pages_insert_own" on public.pages;
create policy "pages_insert_own" on public.pages for insert
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "pages_update_own" on public.pages;
create policy "pages_update_own" on public.pages for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "pages_delete_own" on public.pages;
create policy "pages_delete_own" on public.pages for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

-- daily_reports
drop policy if exists "daily_reports_select_own" on public.daily_reports;
create policy "daily_reports_select_own" on public.daily_reports for select
  using (auth.uid() = owner_id);

drop policy if exists "daily_reports_insert_own" on public.daily_reports;
create policy "daily_reports_insert_own" on public.daily_reports for insert
  with check (
    public.is_verified_user()
    and auth.uid() = owner_id
    and exists (
      select 1 from public.pages p
      where p.id = page_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists "daily_reports_update_own" on public.daily_reports;
create policy "daily_reports_update_own" on public.daily_reports for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "daily_reports_delete_own" on public.daily_reports;
create policy "daily_reports_delete_own" on public.daily_reports for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

-- page_interactions
drop policy if exists "page_interactions_select_own" on public.page_interactions;
create policy "page_interactions_select_own" on public.page_interactions for select
  using (auth.uid() = owner_id);

drop policy if exists "page_interactions_insert_own" on public.page_interactions;
create policy "page_interactions_insert_own" on public.page_interactions for insert
  with check (
    public.is_verified_user()
    and auth.uid() = owner_id
    and exists (
      select 1 from public.pages p
      where p.id = page_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists "page_interactions_update_own" on public.page_interactions;
create policy "page_interactions_update_own" on public.page_interactions for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "page_interactions_delete_own" on public.page_interactions;
create policy "page_interactions_delete_own" on public.page_interactions for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

-- missed_sla_alerts
drop policy if exists "missed_sla_select_own" on public.missed_sla_alerts;
create policy "missed_sla_select_own" on public.missed_sla_alerts for select
  using (auth.uid() = owner_id);

drop policy if exists "missed_sla_insert_own" on public.missed_sla_alerts;
create policy "missed_sla_insert_own" on public.missed_sla_alerts for insert
  with check (
    public.is_verified_user()
    and auth.uid() = owner_id
    and exists (
      select 1 from public.pages p
      where p.id = page_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists "missed_sla_update_own" on public.missed_sla_alerts;
create policy "missed_sla_update_own" on public.missed_sla_alerts for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "missed_sla_delete_own" on public.missed_sla_alerts;
create policy "missed_sla_delete_own" on public.missed_sla_alerts for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

-- chat_bots
drop policy if exists "chat_bots_select_own" on public.chat_bots;
create policy "chat_bots_select_own" on public.chat_bots for select
  using (auth.uid() = owner_id);

drop policy if exists "chat_bots_insert_own" on public.chat_bots;
create policy "chat_bots_insert_own" on public.chat_bots for insert
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "chat_bots_update_own" on public.chat_bots;
create policy "chat_bots_update_own" on public.chat_bots for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "chat_bots_delete_own" on public.chat_bots;
create policy "chat_bots_delete_own" on public.chat_bots for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

-- user_licenses
drop policy if exists "user_licenses_select" on public.user_licenses;
create policy "user_licenses_select" on public.user_licenses for select
  using (
    public.is_verified_user()
    and (auth.uid() = user_id or public.is_master_developer())
  );

drop policy if exists "user_licenses_insert" on public.user_licenses;
create policy "user_licenses_insert" on public.user_licenses for insert
  with check (
    public.is_verified_user()
    and auth.uid() = user_id
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and (
      public.is_master_developer()
      or (
        status = 'active'
        and plan = 'trial'
        and expires_at_ms = trial_started_at_ms + 604800000
      )
    )
  );

drop policy if exists "user_licenses_update" on public.user_licenses;
create policy "user_licenses_update" on public.user_licenses for update
  using (
    public.is_verified_user()
    and (auth.uid() = user_id or public.is_master_developer())
  )
  with check (
    public.is_verified_user()
    and (auth.uid() = user_id or public.is_master_developer())
  );

drop policy if exists "user_licenses_delete" on public.user_licenses;
create policy "user_licenses_delete" on public.user_licenses for delete
  using (public.is_master_developer());

-- app_config
drop policy if exists "app_config_select" on public.app_config;
create policy "app_config_select" on public.app_config for select
  using (auth.uid() is not null and id = 'developer');

drop policy if exists "app_config_insert" on public.app_config;
create policy "app_config_insert" on public.app_config for insert
  with check (public.is_master_developer() and id = 'developer' and updated_by = auth.uid());

drop policy if exists "app_config_update" on public.app_config;
create policy "app_config_update" on public.app_config for update
  using (public.is_master_developer() and id = 'developer')
  with check (public.is_master_developer() and id = 'developer' and updated_by = auth.uid());

-- ----------------------------------------------------------------------------
-- 5. Enable Supabase Realtime
-- ----------------------------------------------------------------------------

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'pages',
    'daily_reports',
    'page_interactions',
    'missed_sla_alerts',
    'chat_bots',
    'user_licenses',
    'app_config'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 6. Explicit Table & Function Grants (Required for PostgREST / Supabase API)
-- ----------------------------------------------------------------------------

grant usage on schema public to authenticated, service_role;

grant execute on function public.is_verified_user() to authenticated, service_role;
grant execute on function public.is_master_developer() to authenticated, service_role;

revoke all on table public.pages from anon;
revoke all on table public.daily_reports from anon;
revoke all on table public.page_interactions from anon;
revoke all on table public.missed_sla_alerts from anon;
revoke all on table public.chat_bots from anon;
revoke all on table public.user_licenses from anon;
revoke all on table public.app_config from anon;

grant select, insert, update, delete on table public.pages to authenticated, service_role;
grant select, insert, update, delete on table public.daily_reports to authenticated, service_role;
grant select, insert, update, delete on table public.page_interactions to authenticated, service_role;
grant select, insert, update, delete on table public.missed_sla_alerts to authenticated, service_role;
grant select, insert, update, delete on table public.chat_bots to authenticated, service_role;
grant select, insert, update, delete on table public.user_licenses to authenticated, service_role;
grant select, insert, update, delete on table public.app_config to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. Meta Data Deletion Callback Log (Server/service_role only)
-- ----------------------------------------------------------------------------

create table if not exists public.data_deletion_requests (
  confirmation_code text primary key check (confirmation_code ~ '^ppdel_[a-f0-9]{16,40}$'),
  fb_user_id text not null default '' check (fb_user_id ~ '^[0-9]{0,64}$'),
  status text not null check (status in ('completed', 'pending_manual')),
  deleted_interactions integer not null default 0 check (deleted_interactions >= 0),
  deleted_alerts integer not null default 0 check (deleted_alerts >= 0),
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.data_deletion_requests enable row level security;

revoke all on table public.data_deletion_requests from anon, authenticated;
grant select, insert, update, delete on table public.data_deletion_requests to service_role;

-- ----------------------------------------------------------------------------
-- 8. Auto Comment → Private Reply (Inbox) & Anti-Spam Queue Engine
-- ----------------------------------------------------------------------------

-- Encrypted Facebook Page Access Tokens (SERVER-SIDE service_role ONLY)
create table if not exists public.page_tokens (
  fb_page_id text primary key check (fb_page_id ~ '^[0-9]{1,64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null references public.pages(id) on delete cascade,
  page_name text not null default '' check (char_length(page_name) <= 120),
  encrypted_token text not null,
  token_iv text not null,
  token_tag text not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_page_tokens_owner_id on public.page_tokens(owner_id);

alter table public.page_tokens enable row level security;
revoke all on table public.page_tokens from anon, authenticated;
grant select, insert, update, delete on table public.page_tokens to service_role;

-- Auto Comment Rules (per-user RLS)
create table if not exists public.auto_comment_rules (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null default '' check (char_length(page_id) <= 128 and page_id ~ '^[a-zA-Z0-9_-]*$'),
  fb_page_id text not null default '' check (char_length(fb_page_id) <= 64 and fb_page_id ~ '^[a-zA-Z0-9_-]*$'),
  page_name text not null default '' check (char_length(page_name) <= 80),
  name text not null check (char_length(name) between 1 and 100),
  post_id text not null default '' check (char_length(post_id) <= 128 and post_id ~ '^[a-zA-Z0-9_-]*$'),
  match_mode text not null default 'all' check (match_mode in ('all', 'keywords')),
  keywords text[] not null default '{}',
  public_reply_enabled boolean not null default false,
  public_reply_templates text[] not null default '{}',
  private_reply_enabled boolean not null default true,
  private_reply_templates text[] not null default '{}',
  delay_seconds integer not null default 5 check (delay_seconds between 0 and 300),
  is_active boolean not null default true,
  triggered_count integer not null default 0 check (triggered_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_auto_comment_rules_owner on public.auto_comment_rules(owner_id);
create index if not exists idx_auto_comment_rules_fb_page on public.auto_comment_rules(fb_page_id) where is_active = true;

drop trigger if exists trg_auto_comment_rules_updated_at on public.auto_comment_rules;
create trigger trg_auto_comment_rules_updated_at before update on public.auto_comment_rules
  for each row execute function public.set_updated_at();

alter table public.auto_comment_rules enable row level security;

drop policy if exists "auto_comment_rules_select_own" on public.auto_comment_rules;
create policy "auto_comment_rules_select_own" on public.auto_comment_rules for select
  using (auth.uid() = owner_id);

drop policy if exists "auto_comment_rules_insert_own" on public.auto_comment_rules;
create policy "auto_comment_rules_insert_own" on public.auto_comment_rules for insert
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "auto_comment_rules_update_own" on public.auto_comment_rules;
create policy "auto_comment_rules_update_own" on public.auto_comment_rules for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "auto_comment_rules_delete_own" on public.auto_comment_rules;
create policy "auto_comment_rules_delete_own" on public.auto_comment_rules for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

revoke all on table public.auto_comment_rules from anon;
grant select, insert, update, delete on table public.auto_comment_rules to authenticated, service_role;

-- Comment Reply Queue (deduplicated per fb_page_id + comment_id)
create table if not exists public.comment_reply_queue (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null default '' check (char_length(page_id) <= 128),
  fb_page_id text not null check (fb_page_id ~ '^[0-9]{1,64}$'),
  page_name text not null default '' check (char_length(page_name) <= 120),
  rule_id text not null default '' check (char_length(rule_id) <= 128),
  rule_name text not null default '' check (char_length(rule_name) <= 120),
  comment_id text not null check (char_length(comment_id) between 1 and 128),
  post_id text not null default '' check (char_length(post_id) <= 128),
  commenter_id text not null default '' check (char_length(commenter_id) <= 64),
  commenter_name text not null default '' check (char_length(commenter_name) <= 120),
  comment_text text not null default '' check (char_length(comment_text) <= 500),
  public_reply_text text not null default '' check (char_length(public_reply_text) <= 500),
  private_reply_text text not null default '' check (char_length(private_reply_text) <= 1000),
  public_enabled boolean not null default false,
  private_enabled boolean not null default true,
  public_sent boolean not null default false,
  private_sent boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'partial', 'failed', 'skipped')),
  error_message text not null default '' check (char_length(error_message) <= 500),
  attempts integer not null default 0 check (attempts between 0 and 10),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  next_run_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fb_page_id, comment_id)
);

create index if not exists idx_comment_queue_owner_created on public.comment_reply_queue(owner_id, created_at desc);
create index if not exists idx_comment_queue_due on public.comment_reply_queue(status, next_run_at) where status = 'pending';

drop trigger if exists trg_comment_reply_queue_updated_at on public.comment_reply_queue;
create trigger trg_comment_reply_queue_updated_at before update on public.comment_reply_queue
  for each row execute function public.set_updated_at();

alter table public.comment_reply_queue enable row level security;

drop policy if exists "comment_queue_select_own" on public.comment_reply_queue;
create policy "comment_queue_select_own" on public.comment_reply_queue for select
  using (auth.uid() = owner_id);

drop policy if exists "comment_queue_delete_own" on public.comment_reply_queue;
create policy "comment_queue_delete_own" on public.comment_reply_queue for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

revoke all on table public.comment_reply_queue from anon;
revoke insert, update on table public.comment_reply_queue from authenticated;
grant select, delete on table public.comment_reply_queue to authenticated;
grant select, insert, update, delete on table public.comment_reply_queue to service_role;

-- Enable Supabase Realtime for Auto Comment rules & queue
do $$
declare
  tbl text;
begin
  foreach tbl in array array['auto_comment_rules', 'comment_reply_queue']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 9. Inbox Auto-Reply Chat Bot (Keyword Trigger 24/7 from Webhook messages)
-- ----------------------------------------------------------------------------

create table if not exists public.inbox_auto_reply_rules (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null default '' check (char_length(page_id) <= 128 and page_id ~ '^[a-zA-Z0-9_-]*$'),
  fb_page_id text not null default '' check (char_length(fb_page_id) <= 64 and fb_page_id ~ '^[a-zA-Z0-9_-]*$'),
  page_name text not null default '' check (char_length(page_name) <= 80),
  name text not null check (char_length(name) between 1 and 100),
  match_mode text not null default 'keywords' check (match_mode in ('keywords', 'exact', 'all')),
  keywords text[] not null default '{}',
  chat_bot_id text not null default '' check (char_length(chat_bot_id) <= 128 and chat_bot_id ~ '^[a-zA-Z0-9_-]*$'),
  chat_bot_title text not null default '' check (char_length(chat_bot_title) <= 100),
  reply_templates text[] not null default '{}',
  cooldown_seconds integer not null default 300 check (cooldown_seconds between 0 and 86400),
  delay_seconds integer not null default 0 check (delay_seconds between 0 and 300),
  is_active boolean not null default true,
  triggered_count integer not null default 0 check (triggered_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_inbox_auto_rules_owner on public.inbox_auto_reply_rules(owner_id);
create index if not exists idx_inbox_auto_rules_fb_page on public.inbox_auto_reply_rules(fb_page_id) where is_active = true;

drop trigger if exists trg_inbox_auto_reply_rules_updated_at on public.inbox_auto_reply_rules;
create trigger trg_inbox_auto_reply_rules_updated_at before update on public.inbox_auto_reply_rules
  for each row execute function public.set_updated_at();

alter table public.inbox_auto_reply_rules enable row level security;

drop policy if exists "inbox_auto_rules_select_own" on public.inbox_auto_reply_rules;
create policy "inbox_auto_rules_select_own" on public.inbox_auto_reply_rules for select
  using (auth.uid() = owner_id);

drop policy if exists "inbox_auto_rules_insert_own" on public.inbox_auto_reply_rules;
create policy "inbox_auto_rules_insert_own" on public.inbox_auto_reply_rules for insert
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "inbox_auto_rules_update_own" on public.inbox_auto_reply_rules;
create policy "inbox_auto_rules_update_own" on public.inbox_auto_reply_rules for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "inbox_auto_rules_delete_own" on public.inbox_auto_reply_rules;
create policy "inbox_auto_rules_delete_own" on public.inbox_auto_reply_rules for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

revoke all on table public.inbox_auto_reply_rules from anon;
grant select, insert, update, delete on table public.inbox_auto_reply_rules to authenticated, service_role;

create table if not exists public.inbox_reply_queue (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  page_id text not null default '' check (char_length(page_id) <= 128),
  fb_page_id text not null check (fb_page_id ~ '^[0-9]{1,64}$'),
  page_name text not null default '' check (char_length(page_name) <= 120),
  rule_id text not null default '' check (char_length(rule_id) <= 128),
  rule_name text not null default '' check (char_length(rule_name) <= 120),
  message_id text not null check (char_length(message_id) between 1 and 200),
  sender_psid text not null check (sender_psid ~ '^[0-9]{1,64}$'),
  incoming_text text not null default '' check (char_length(incoming_text) <= 500),
  chat_bot_id text not null default '' check (char_length(chat_bot_id) <= 128),
  reply_text text not null default '' check (char_length(reply_text) <= 2000),
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'partial', 'failed', 'skipped')),
  error_message text not null default '' check (char_length(error_message) <= 500),
  attempts integer not null default 0 check (attempts between 0 and 10),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  next_run_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fb_page_id, message_id)
);

create index if not exists idx_inbox_queue_owner_created on public.inbox_reply_queue(owner_id, created_at desc);
create index if not exists idx_inbox_queue_due on public.inbox_reply_queue(status, next_run_at) where status = 'pending';
create index if not exists idx_inbox_queue_cooldown on public.inbox_reply_queue(fb_page_id, sender_psid, rule_id, created_at desc);

drop trigger if exists trg_inbox_reply_queue_updated_at on public.inbox_reply_queue;
create trigger trg_inbox_reply_queue_updated_at before update on public.inbox_reply_queue
  for each row execute function public.set_updated_at();

alter table public.inbox_reply_queue enable row level security;

drop policy if exists "inbox_queue_select_own" on public.inbox_reply_queue;
create policy "inbox_queue_select_own" on public.inbox_reply_queue for select
  using (auth.uid() = owner_id);

drop policy if exists "inbox_queue_delete_own" on public.inbox_reply_queue;
create policy "inbox_queue_delete_own" on public.inbox_reply_queue for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

revoke all on table public.inbox_reply_queue from anon;
revoke insert, update on table public.inbox_reply_queue from authenticated;
grant select, delete on table public.inbox_reply_queue to authenticated;
grant select, insert, update, delete on table public.inbox_reply_queue to service_role;

do $$
declare
  tbl text;
begin
  foreach tbl in array array['inbox_auto_reply_rules', 'inbox_reply_queue']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 10. SaaS Membership Plans, Page Quotas & Monthly Auto-Reply Usage Metering
-- ----------------------------------------------------------------------------

alter table public.user_licenses
  add column if not exists plan_tier text not null default 'trial',
  add column if not exists max_pages integer not null default 3,
  add column if not exists monthly_message_limit integer not null default 500;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'user_licenses_plan_tier_check'
  ) then
    alter table public.user_licenses
      add constraint user_licenses_plan_tier_check
      check (plan_tier in ('trial', 'starter', 'pro', 'business', 'developer'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'user_licenses_max_pages_check'
  ) then
    alter table public.user_licenses
      add constraint user_licenses_max_pages_check
      check (max_pages between 1 and 500);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'user_licenses_monthly_message_limit_check'
  ) then
    alter table public.user_licenses
      add constraint user_licenses_monthly_message_limit_check
      check (monthly_message_limit between 0 and 10000000);
  end if;
end $$;

-- Backfill existing developer & paid rows cleanly
update public.user_licenses
  set plan_tier = 'developer', max_pages = 500, monthly_message_limit = 0
  where plan = 'developer' and plan_tier = 'trial';

update public.user_licenses
  set plan_tier = 'pro', max_pages = 10, monthly_message_limit = 10000
  where plan = 'paid' and plan_tier = 'trial';

-- Harden license update guard so regular users cannot tamper with plan quotas
create or replace function public.enforce_user_license_update_guard()
returns trigger
language plpgsql
set search_path = public, auth
as $$
begin
  if current_user in ('postgres', 'service_role') then
    return new;
  end if;

  if public.is_master_developer() then
    new.user_id = old.user_id;
    new.email = old.email;
    new.trial_started_at_ms = old.trial_started_at_ms;
    new.created_at = old.created_at;
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.email is distinct from old.email
     or new.status is distinct from old.status
     or new.plan is distinct from old.plan
     or new.plan_tier is distinct from old.plan_tier
     or new.max_pages is distinct from old.max_pages
     or new.monthly_message_limit is distinct from old.monthly_message_limit
     or new.trial_started_at_ms is distinct from old.trial_started_at_ms
     or new.expires_at_ms is distinct from old.expires_at_ms
     or new.note is distinct from old.note
     or new.created_at is distinct from old.created_at then
    raise exception 'Only the Master Developer can modify license status, plan, quotas, expiry, or notes.';
  end if;

  return new;
end;
$$;

-- Monthly Auto-Reply Usage Table (server/service_role writes only)
create table if not exists public.usage_monthly (
  owner_id uuid not null references auth.users(id) on delete cascade,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  comment_replies_sent integer not null default 0 check (comment_replies_sent >= 0),
  inbox_replies_sent integer not null default 0 check (inbox_replies_sent >= 0),
  total_replies_sent integer generated always as (comment_replies_sent + inbox_replies_sent) stored,
  updated_at timestamptz not null default now(),
  primary key (owner_id, month_key)
);

create index if not exists idx_usage_monthly_month_key on public.usage_monthly(month_key);

drop trigger if exists trg_usage_monthly_updated_at on public.usage_monthly;
create trigger trg_usage_monthly_updated_at before update on public.usage_monthly
  for each row execute function public.set_updated_at();

alter table public.usage_monthly enable row level security;

drop policy if exists "usage_monthly_select_own_or_dev" on public.usage_monthly;
create policy "usage_monthly_select_own_or_dev" on public.usage_monthly for select
  using (
    public.is_verified_user()
    and (auth.uid() = owner_id or public.is_master_developer())
  );

revoke all on table public.usage_monthly from anon;
revoke insert, update, delete on table public.usage_monthly from authenticated;
grant select on table public.usage_monthly to authenticated;
grant select, insert, update, delete on table public.usage_monthly to service_role;

-- Atomic Usage Increment RPC (SERVER service_role ONLY)
create or replace function public.increment_monthly_usage(
  p_owner_id uuid,
  p_month_key text,
  p_kind text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_kind = 'comment' then
    insert into public.usage_monthly (owner_id, month_key, comment_replies_sent, inbox_replies_sent)
    values (p_owner_id, p_month_key, 1, 0)
    on conflict (owner_id, month_key)
    do update set
      comment_replies_sent = public.usage_monthly.comment_replies_sent + 1,
      updated_at = now();
  elsif p_kind = 'inbox' then
    insert into public.usage_monthly (owner_id, month_key, comment_replies_sent, inbox_replies_sent)
    values (p_owner_id, p_month_key, 0, 1)
    on conflict (owner_id, month_key)
    do update set
      inbox_replies_sent = public.usage_monthly.inbox_replies_sent + 1,
      updated_at = now();
  else
    raise exception 'Invalid usage kind: %', p_kind;
  end if;
end;
$$;

revoke all on function public.increment_monthly_usage(uuid, text, text) from public, anon, authenticated;
grant execute on function public.increment_monthly_usage(uuid, text, text) to service_role;

-- ============================================================
-- 11. 7-Day Free Trial Anti-Abuse (Gmail + Facebook Page ID)
-- ============================================================
create table if not exists public.trial_page_claims (
  fb_page_id text primary key check (char_length(fb_page_id) between 1 and 64 and fb_page_id ~ '^[a-zA-Z0-9_-]+$'),
  first_owner_id uuid not null,
  first_owner_email text not null default '' check (char_length(first_owner_email) <= 320),
  claimed_at timestamptz not null default now()
);

alter table public.trial_page_claims enable row level security;
revoke all on table public.trial_page_claims from anon, authenticated;
grant select, insert, update, delete on table public.trial_page_claims to service_role;

-- Backfill already connected Facebook Pages so existing pages cannot be re-trialed under a new Gmail
insert into public.trial_page_claims (fb_page_id, first_owner_id, first_owner_email)
select distinct on (p.fb_page_id)
  p.fb_page_id,
  p.owner_id,
  coalesce(lower(ul.email), '')
from public.pages p
left join public.user_licenses ul on ul.user_id = p.owner_id
where p.fb_page_id <> ''
order by p.fb_page_id, p.created_at asc
on conflict (fb_page_id) do nothing;

-- Upgrade enforce_page_quota() to also block reusing an already-trialed Page ID on a different free-trial Gmail
create or replace function public.enforce_page_quota()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_max_pages integer;
  v_plan text;
  v_plan_tier text;
  v_email text;
  v_current_count integer;
  v_claimed_owner uuid;
  v_fb_page_id text;
begin
  if current_user in ('postgres', 'service_role') then
    return new;
  end if;

  if public.is_master_developer() then
    return new;
  end if;

  select max_pages, plan, plan_tier, lower(email)
    into v_max_pages, v_plan, v_plan_tier, v_email
    from public.user_licenses
    where user_id = new.owner_id;

  if v_email = 'darahouthr@gmail.com' or v_plan_tier = 'developer' then
    return new;
  end if;

  v_max_pages := coalesce(v_max_pages, 3);
  v_plan := coalesce(v_plan, 'trial');
  v_plan_tier := coalesce(v_plan_tier, 'trial');

  select count(*)::integer
    into v_current_count
    from public.pages
    where owner_id = new.owner_id;

  if v_current_count >= v_max_pages then
    raise exception 'PAGE_LIMIT_REACHED:%/%', v_current_count, v_max_pages;
  end if;

  v_fb_page_id := trim(coalesce(new.fb_page_id, ''));
  if v_fb_page_id <> '' then
    select first_owner_id
      into v_claimed_owner
      from public.trial_page_claims
      where fb_page_id = v_fb_page_id;

    if v_claimed_owner is not null
       and v_claimed_owner <> new.owner_id
       and (v_plan = 'trial' or v_plan_tier = 'trial') then
      raise exception 'PAGE_TRIAL_ALREADY_USED:%', v_fb_page_id;
    end if;

    insert into public.trial_page_claims (fb_page_id, first_owner_id, first_owner_email)
    values (v_fb_page_id, new.owner_id, coalesce(v_email, ''))
    on conflict (fb_page_id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_pages_enforce_quota on public.pages;
create trigger trg_pages_enforce_quota before insert on public.pages
  for each row execute function public.enforce_page_quota();

do $$
begin
  execute 'alter publication supabase_realtime add table public.usage_monthly';
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- ============================================================
-- 12. Package Purchase Orders (Submitted from Pricing Form Cart -> Key Developer)
-- ============================================================
create table if not exists public.package_orders (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{4,64}$'),
  order_code text unique not null check (order_code ~ '^PP-[A-Z0-9]{6,12}$'),
  owner_id uuid references auth.users(id) on delete set null,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  customer_email text not null default '' check (char_length(customer_email) <= 160),
  customer_contact text not null check (char_length(customer_contact) between 1 and 120),
  note text not null default '' check (char_length(note) <= 500),
  package_id text check (package_id is null or package_id in ('trial', 'starter', 'pro', 'business', 'agency')),
  package_name text not null default '' check (char_length(package_name) <= 80),
  plan_tier text not null default 'trial' check (plan_tier in ('trial', 'starter', 'pro', 'business', 'developer')),
  billing_cycle text not null check (billing_cycle in ('1m', '3m', '6m', '12m')),
  paid_months integer not null default 1 check (paid_months between 1 and 12),
  bonus_months integer not null default 0 check (bonus_months between 0 and 6),
  months_granted integer not null default 1 check (months_granted between 0 and 24),
  discount_pct integer not null default 0 check (discount_pct between 0 and 50),
  extra_pages integer not null default 0 check (extra_pages between 0 and 200),
  extra_messages integer not null default 0 check (extra_messages between 0 and 500000),
  addons jsonb not null default '[]'::jsonb check (jsonb_typeof(addons) = 'array' and jsonb_array_length(addons) <= 20),
  subtotal_usd numeric(10, 2) not null default 0 check (subtotal_usd >= 0 and subtotal_usd <= 100000),
  discount_usd numeric(10, 2) not null default 0 check (discount_usd >= 0 and discount_usd <= 100000),
  total_usd numeric(10, 2) not null default 0 check (total_usd >= 0 and total_usd <= 100000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  license_applied boolean not null default false,
  reviewed_by text not null default '' check (char_length(reviewed_by) <= 160),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_package_orders_status_created on public.package_orders(status, created_at desc);
create index if not exists idx_package_orders_email on public.package_orders(lower(customer_email)) where customer_email <> '';

drop trigger if exists trg_package_orders_updated_at on public.package_orders;
create trigger trg_package_orders_updated_at before update on public.package_orders
  for each row execute function public.set_updated_at();

alter table public.package_orders enable row level security;

drop policy if exists "package_orders_select_dev" on public.package_orders;
create policy "package_orders_select_dev" on public.package_orders for select
  using (public.is_master_developer());

drop policy if exists "package_orders_update_dev" on public.package_orders;
create policy "package_orders_update_dev" on public.package_orders for update
  using (public.is_master_developer())
  with check (public.is_master_developer());

drop policy if exists "package_orders_delete_dev" on public.package_orders;
create policy "package_orders_delete_dev" on public.package_orders for delete
  using (public.is_master_developer());

revoke all on table public.package_orders from anon;
revoke insert on table public.package_orders from authenticated;
grant select, update, delete on table public.package_orders to authenticated;
grant select, insert, update, delete on table public.package_orders to service_role;

do $$
begin
  execute 'alter publication supabase_realtime add table public.package_orders';
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- ============================================================
-- 13. Web Push Notification Subscriptions (Closed-Browser Alerts)
-- ============================================================
create table if not exists public.push_subscriptions (
  id text primary key check (id ~ '^ps_[a-f0-9]{24,64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null check (char_length(endpoint) between 20 and 1000 and endpoint ~ '^https://'),
  p256dh text not null check (char_length(p256dh) between 20 and 300),
  auth text not null check (char_length(auth) between 8 and 100),
  notify_chat boolean not null default true,
  notify_comment boolean not null default true,
  device_label text not null default '' check (char_length(device_label) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, endpoint)
);

create index if not exists idx_push_subscriptions_owner on public.push_subscriptions(owner_id);

drop trigger if exists trg_push_subscriptions_updated_at on public.push_subscriptions;
create trigger trg_push_subscriptions_updated_at before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions for select
  using (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions for insert
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

revoke all on table public.push_subscriptions from anon;
grant select, insert, update, delete on table public.push_subscriptions to authenticated, service_role;

-- ============================================================
-- 14. Cached Facebook Page Profile Pictures (Zero Extra Meta API Calls)
-- ============================================================
alter table public.pages
  add column if not exists avatar_url text not null default ''
  check (char_length(avatar_url) <= 500);
