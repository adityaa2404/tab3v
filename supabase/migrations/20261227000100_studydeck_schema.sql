create schema studydeck_private;
revoke all on schema studydeck_private from public, anon, authenticated;

create domain public.studydeck_id as text
  check (value ~ '^[a-z0-9][a-z0-9_-]{0,127}$');
create domain public.studydeck_ms as bigint check (value between 0 and 9007199254740991);
create domain public.studydeck_revision as bigint check (value between 1 and 9007199254740991);

create table public.profiles (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 100),
  timezone text not null check (char_length(timezone) between 1 and 80),
  active boolean not null default true,
  seeded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subjects (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 2000),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order integer not null default 0 check (sort_order >= 0),
  seed_key text,
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  primary key (owner_id, id),
  unique (owner_id, seed_key)
);
create unique index subjects_active_names on public.subjects (owner_id, lower(btrim(name)))
  where archived_at is null and deleted_at is null;

create table public.topics (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  subject_id public.studydeck_id not null,
  name text not null check (char_length(btrim(name)) between 1 and 150),
  notes text not null default '' check (char_length(notes) <= 2000),
  learning_status text not null default 'not_started'
    check (learning_status in ('not_started', 'in_progress', 'completed', 'revised')),
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  primary key (owner_id, id),
  unique (owner_id, subject_id, id),
  foreign key (owner_id, subject_id) references public.subjects(owner_id, id)
);
create unique index topics_active_names on public.topics (owner_id, subject_id, lower(btrim(name)))
  where archived_at is null and deleted_at is null;

create table public.goals (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  scope text not null check (scope in ('overall', 'subject')),
  subject_id public.studydeck_id,
  period text not null check (period in ('daily', 'weekly', 'custom')),
  target_minutes integer not null check (target_minutes > 0),
  effective_on date not null,
  ends_on date,
  enabled boolean not null default true,
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  primary key (owner_id, id),
  foreign key (owner_id, subject_id) references public.subjects(owner_id, id),
  check ((scope = 'subject') = (subject_id is not null)),
  check ((period = 'custom' and ends_on >= effective_on and ends_on is not null)
    or (period <> 'custom' and ends_on is null))
);
create unique index goals_active_period on public.goals (owner_id, scope, subject_id, period) nulls not distinct
  where enabled and archived_at is null and deleted_at is null;

create table public.recurrence_series (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  rule text not null check (rule in ('daily', 'weekly', 'monthly')),
  anchor_date date not null,
  anchor_day smallint not null check (anchor_day between 1 and 31),
  timezone text not null check (char_length(timezone) between 1 and 80),
  active boolean not null default true,
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  primary key (owner_id, id)
);

create table public.tasks (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  subject_id public.studydeck_id,
  topic_id public.studydeck_id,
  parent_id public.studydeck_id,
  priority smallint not null default 4 check (priority between 1 and 4),
  due_date date,
  due_time time without time zone,
  estimate_pomodoros integer check (estimate_pomodoros >= 0),
  status text not null default 'pending' check (status in ('pending', 'completed')),
  series_id public.studydeck_id,
  occurrence_key date,
  completed_at timestamptz,
  generated_from_id public.studydeck_id,
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  primary key (owner_id, id),
  unique (owner_id, series_id, occurrence_key),
  foreign key (owner_id, subject_id) references public.subjects(owner_id, id),
  foreign key (owner_id, subject_id, topic_id) references public.topics(owner_id, subject_id, id),
  foreign key (owner_id, parent_id) references public.tasks(owner_id, id),
  foreign key (owner_id, series_id) references public.recurrence_series(owner_id, id),
  foreign key (owner_id, generated_from_id) references public.tasks(owner_id, id),
  check (topic_id is null or subject_id is not null),
  check (due_time is null or due_date is not null),
  check (parent_id <> id and generated_from_id <> id),
  check ((series_id is null) = (occurrence_key is null)),
  check ((status = 'completed') = (completed_at is not null))
);
create index tasks_owner_due on public.tasks (owner_id, status, due_date, priority);
create index tasks_owner_parent on public.tasks (owner_id, parent_id);
create index tasks_owner_topic on public.tasks (owner_id, subject_id, topic_id);

create table public.task_completion_events (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  task_id public.studydeck_id not null,
  completed_at timestamptz not null,
  reopened_at timestamptz,
  next_instance_id public.studydeck_id,
  completion_op_id public.studydeck_id not null,
  primary key (owner_id, id),
  unique (owner_id, completion_op_id),
  foreign key (owner_id, task_id) references public.tasks(owner_id, id),
  foreign key (owner_id, next_instance_id) references public.tasks(owner_id, id),
  check (reopened_at >= completed_at)
);
create index task_completion_history on public.task_completion_events (owner_id, task_id, completed_at desc);

create table studydeck_private.devices (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  prefix text not null unique default ('d-' || replace(gen_random_uuid()::text, '-', '')),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  csrf_hash text not null check (csrf_hash ~ '^[a-f0-9]{64}$'),
  capabilities jsonb not null default '{}' check (jsonb_typeof(capabilities) = 'object'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (owner_id, id),
  check (expires_at > created_at)
);
create index devices_owner_listing on studydeck_private.devices (owner_id, created_at desc, id);

create table studydeck_private.pairing_codes (
  code_hash text primary key check (code_hash ~ '^[a-f0-9]{64}$'),
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  check (expires_at > created_at)
);
create index pairing_codes_owner_recent on studydeck_private.pairing_codes (owner_id, created_at desc);

create table studydeck_private.pair_rate_limit (
  singleton boolean primary key default true check (singleton),
  window_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0)
);

create table public.study_sessions (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  device_id uuid,
  timer_kind text not null check (timer_kind in ('pomodoro', 'free', 'manual')),
  phase text not null check (phase in ('focus', 'short_break', 'long_break', 'utility')),
  tracked boolean not null,
  free_mode text check (free_mode in ('stopwatch', 'countdown')),
  subject_id public.studydeck_id,
  topic_id public.studydeck_id,
  task_id public.studydeck_id,
  label_snapshot jsonb not null default '{}' check (jsonb_typeof(label_snapshot) = 'object'),
  title text check (char_length(title) <= 200),
  planned_ms public.studydeck_ms check (planned_ms > 0),
  started_ms public.studydeck_ms not null,
  ended_ms public.studydeck_ms not null,
  outcome text not null check (outcome in ('completed', 'partial', 'discarded', 'manual')),
  provenance text not null check (provenance in ('timer', 'manual', 'edited')),
  natural_pomodoro_credit boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 2000),
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (owner_id, id),
  foreign key (owner_id, device_id) references studydeck_private.devices(owner_id, id),
  foreign key (owner_id, subject_id) references public.subjects(owner_id, id),
  foreign key (owner_id, subject_id, topic_id) references public.topics(owner_id, subject_id, id),
  foreign key (owner_id, task_id) references public.tasks(owner_id, id),
  check (ended_ms > started_ms),
  check (topic_id is null or subject_id is not null),
  check (not tracked or (subject_id is not null and phase = 'focus')),
  check (free_mode is null or timer_kind = 'free'),
  check (not natural_pomodoro_credit or
    (timer_kind = 'pomodoro' and phase = 'focus' and tracked and outcome = 'completed' and provenance = 'timer'))
);
create index study_sessions_history on public.study_sessions (owner_id, started_ms desc, id);
create index study_sessions_attribution on public.study_sessions (owner_id, subject_id, topic_id, ended_ms);
create index study_sessions_task on public.study_sessions (owner_id, task_id) where task_id is not null;
create index study_sessions_interval on public.study_sessions (owner_id, outcome, ended_ms, started_ms)
  where deleted_at is null and tracked;

create table public.session_segments (
  owner_id uuid not null,
  session_id public.studydeck_id not null,
  id public.studydeck_id not null,
  ordinal integer not null check (ordinal >= 0),
  start_ms public.studydeck_ms not null,
  end_ms public.studydeck_ms not null,
  primary key (owner_id, session_id, id),
  unique (owner_id, session_id, ordinal) deferrable initially immediate,
  foreign key (owner_id, session_id) references public.study_sessions(owner_id, id) on delete cascade,
  check (end_ms > start_ms)
);
create index study_segments_interval on public.session_segments (owner_id, start_ms, end_ms);

create table public.timer_checkpoints (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  device_id uuid not null,
  engine text not null check (engine in ('pomodoro', 'free')),
  timer_session_id public.studydeck_id,
  phase text check (phase in ('focus', 'short_break', 'long_break', 'utility')),
  mode text check (mode in ('stopwatch', 'countdown')),
  state text not null check (state in ('idle', 'running', 'paused')),
  selected_metadata jsonb not null default '{}' check (jsonb_typeof(selected_metadata) = 'object'),
  accumulated_ms public.studydeck_ms not null default 0,
  remaining_ms public.studydeck_ms,
  deadline_ms public.studydeck_ms,
  last_transition_ms public.studydeck_ms not null,
  local_revision public.studydeck_revision not null,
  synced_at timestamptz not null default now(),
  primary key (owner_id, device_id, engine),
  foreign key (owner_id, device_id) references studydeck_private.devices(owner_id, id),
  check (state = 'idle' or timer_session_id is not null)
);

create table public.timer_preferences (
  owner_id uuid primary key references public.profiles(owner_id) on delete cascade,
  focus_minutes smallint not null default 25 check (focus_minutes between 1 and 180),
  short_break_minutes smallint not null default 5 check (short_break_minutes between 1 and 60),
  long_break_minutes smallint not null default 15 check (long_break_minutes between 1 and 120),
  cycle_target smallint not null default 4 check (cycle_target between 1 and 12),
  default_free_mode text not null default 'stopwatch' check (default_free_mode in ('stopwatch', 'countdown')),
  sound_enabled boolean not null default false,
  auto_start boolean not null default false,
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pomodoro_presets (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  focus_minutes smallint not null check (focus_minutes between 1 and 180),
  short_break_minutes smallint not null check (short_break_minutes between 1 and 60),
  long_break_minutes smallint not null check (long_break_minutes between 1 and 120),
  cycle_target smallint not null check (cycle_target between 1 and 12),
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  primary key (owner_id, id)
);
create unique index presets_active_names on public.pomodoro_presets (owner_id, lower(btrim(title)))
  where archived_at is null and deleted_at is null;

create table public.laps (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  session_id public.studydeck_id,
  device_id uuid,
  active_timer_id public.studydeck_id,
  elapsed_ms public.studydeck_ms not null,
  label text check (char_length(label) <= 100),
  notes text check (char_length(notes) <= 2000),
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (owner_id, id),
  foreign key (owner_id, session_id) references public.study_sessions(owner_id, id),
  foreign key (owner_id, device_id) references studydeck_private.devices(owner_id, id),
  check ((session_id is not null and active_timer_id is null)
    or (session_id is null and active_timer_id is not null and device_id is not null))
);
create index laps_session on public.laps (owner_id, session_id, elapsed_ms);

create table public.calendar_drafts (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  all_day boolean not null,
  start_on date,
  end_on date,
  starts_at timestamptz,
  ends_at timestamptz,
  timezone text not null check (char_length(timezone) between 1 and 80),
  recurrence text check (recurrence in ('daily', 'weekly')),
  location text check (char_length(location) <= 300),
  notes text check (char_length(notes) <= 2000),
  subject_id public.studydeck_id,
  topic_id public.studydeck_id,
  publishing_status text not null default 'draft' check (publishing_status in ('draft', 'published', 'unknown')),
  provider_calendar_id text,
  provider_event_id text,
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (owner_id, id),
  foreign key (owner_id, subject_id) references public.subjects(owner_id, id),
  foreign key (owner_id, subject_id, topic_id) references public.topics(owner_id, subject_id, id),
  check (topic_id is null or subject_id is not null),
  check ((all_day and start_on is not null and end_on is not null and end_on > start_on and starts_at is null and ends_at is null)
      or (not all_day and start_on is null and end_on is null and starts_at is not null and ends_at is not null and ends_at > starts_at)),
  check ((provider_calendar_id is null) = (provider_event_id is null))
);
create index calendar_drafts_day on public.calendar_drafts (owner_id, start_on);
create index calendar_drafts_time on public.calendar_drafts (owner_id, starts_at);

create table public.drive_items (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  provider_file_id text not null check (char_length(provider_file_id) between 1 and 512),
  parent_id public.studydeck_id,
  mime_type text not null check (char_length(mime_type) between 1 and 200),
  name text not null check (char_length(btrim(name)) between 1 and 500),
  size_bytes bigint check (size_bytes between 0 and 9007199254740991),
  managed boolean not null default false,
  provider_version text,
  provider_modified_at timestamptz,
  can_edit boolean not null default false,
  can_trash boolean not null default false,
  synced_at timestamptz,
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (owner_id, id),
  unique (owner_id, provider_file_id),
  foreign key (owner_id, parent_id) references public.drive_items(owner_id, id),
  check (parent_id <> id)
);
create index drive_items_parent on public.drive_items (owner_id, parent_id, name);

create table public.resources (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  kind text not null check (kind in ('url', 'note', 'drive-file')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  url text check (url ~* '^https?://' and char_length(url) <= 2048),
  notes text check (char_length(notes) <= 2000),
  subject_id public.studydeck_id,
  topic_id public.studydeck_id,
  task_id public.studydeck_id,
  drive_item_id public.studydeck_id,
  tags text[] not null default '{}',
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  deleted_at timestamptz,
  primary key (owner_id, id),
  foreign key (owner_id, subject_id) references public.subjects(owner_id, id),
  foreign key (owner_id, subject_id, topic_id) references public.topics(owner_id, subject_id, id),
  foreign key (owner_id, task_id) references public.tasks(owner_id, id),
  foreign key (owner_id, drive_item_id) references public.drive_items(owner_id, id),
  check (topic_id is null or subject_id is not null),
  check ((kind = 'drive-file') = (drive_item_id is not null)),
  check ((kind = 'url') = (url is not null))
);
create index resources_attribution on public.resources (owner_id, subject_id, topic_id, task_id);
create index resources_file on public.resources (owner_id, drive_item_id);

create table public.backups (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id public.studydeck_id not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  format text not null check (format in ('json', 'csv')),
  schema_version integer not null check (schema_version > 0),
  checksum text check (checksum ~ '^[a-f0-9]{64}$'),
  size_bytes bigint check (size_bytes between 0 and 9007199254740991),
  destination text not null check (destination in ('local', 'supabase', 'drive')),
  drive_item_id public.studydeck_id,
  status text not null check (status in ('pending', 'ready', 'failed')),
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (owner_id, id),
  foreign key (owner_id, drive_item_id) references public.drive_items(owner_id, id),
  check (drive_item_id is null or destination = 'drive'),
  check (status <> 'ready' or (checksum is not null and size_bytes is not null))
);
create index backups_owner_created on public.backups (owner_id, created_at desc);

create table public.settings (
  owner_id uuid primary key references public.profiles(owner_id) on delete cascade,
  timezone text not null check (char_length(timezone) between 1 and 80),
  location_label text check (char_length(location_label) <= 100),
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  clock_mode smallint not null default 24 check (clock_mode in (12, 24)),
  launch_view text not null default 'menu' check (launch_view in ('menu', 'dashboard', 'last')),
  display_preferences jsonb not null default '{}' check (jsonb_typeof(display_preferences) = 'object'),
  privacy_preferences jsonb not null default '{}' check (jsonb_typeof(privacy_preferences) = 'object'),
  network_preferences jsonb not null default '{}' check (jsonb_typeof(network_preferences) = 'object'),
  sync_enabled boolean not null default true,
  backup_preferences jsonb not null default '{}' check (jsonb_typeof(backup_preferences) = 'object'),
  version public.studydeck_revision not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((latitude is null) = (longitude is null))
);

create table studydeck_private.owner_sync_cursor (
  owner_id uuid primary key references public.profiles(owner_id) on delete cascade,
  current_seq bigint not null default 0 check (current_seq >= 0)
);
create table studydeck_private.sync_operations (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  device_id uuid not null,
  op_id public.studydeck_id not null,
  payload_hash text not null check (payload_hash ~ '^[a-f0-9]{64}$'),
  status text not null check (status in ('applied', 'conflict', 'rejected')),
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  processed_at timestamptz not null default now(),
  primary key (owner_id, device_id, op_id),
  foreign key (owner_id, device_id) references studydeck_private.devices(owner_id, id)
);
create table studydeck_private.change_log (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  seq bigint not null check (seq > 0),
  entity text not null,
  entity_id public.studydeck_id not null,
  revision public.studydeck_revision not null,
  operation text not null check (operation in ('upsert', 'delete')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  changed_at timestamptz not null default now(),
  primary key (owner_id, seq)
);
create table studydeck_private.audit_log (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  id bigint generated always as identity,
  actor_device_id uuid,
  entity text not null,
  entity_id public.studydeck_id not null,
  action text not null,
  previous_fields jsonb,
  new_fields jsonb,
  occurred_at timestamptz not null default now(),
  primary key (owner_id, id),
  foreign key (owner_id, actor_device_id) references studydeck_private.devices(owner_id, id)
);
create index audit_log_entity on studydeck_private.audit_log (owner_id, entity, entity_id, occurred_at);

create table studydeck_private.provider_operations (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  provider text not null check (provider in ('calendar', 'drive')),
  request_id public.studydeck_id not null,
  action text not null,
  external_id text,
  expected_etag text,
  status text not null check (status in ('processing', 'applied', 'conflict', 'unknown', 'rejected')),
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, provider, request_id)
);
create table studydeck_private.google_connections (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  provider text not null check (provider in ('calendar', 'drive')),
  account_id text not null,
  granted_scopes text[] not null,
  encrypted_refresh_token bytea not null,
  key_version integer not null check (key_version > 0),
  status text not null check (status in ('connected', 'reauthorize', 'revoked')),
  updated_at timestamptz not null default now(),
  primary key (owner_id, provider)
);
create table studydeck_private.oauth_states (
  state_hash text primary key check (state_hash ~ '^[a-f0-9]{64}$'),
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  provider text not null check (provider in ('calendar', 'drive')),
  encrypted_pkce_verifier bytea not null,
  requested_scopes text[] not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
create index oauth_states_owner on studydeck_private.oauth_states (owner_id, expires_at);
create table studydeck_private.calendar_cache (
  owner_id uuid not null references public.profiles(owner_id) on delete cascade,
  calendar_id text not null,
  event_id text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  etag text,
  can_write boolean not null default false,
  fetched_at timestamptz not null,
  source_updated_at timestamptz,
  expires_at timestamptz not null,
  primary key (owner_id, calendar_id, event_id)
);
create index calendar_cache_expiry on studydeck_private.calendar_cache (owner_id, expires_at);
create table studydeck_private.environment_cache (
  location_key text primary key,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  fetched_at timestamptz not null,
  expires_at timestamptz not null,
  check (expires_at >= fetched_at)
);
