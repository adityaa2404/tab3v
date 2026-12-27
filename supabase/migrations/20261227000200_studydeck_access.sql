do $access$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'subjects', 'topics', 'goals', 'recurrence_series', 'tasks',
    'task_completion_events', 'study_sessions', 'session_segments', 'timer_checkpoints',
    'timer_preferences', 'pomodoro_presets', 'laps', 'calendar_drafts', 'drive_items',
    'resources', 'backups', 'settings'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
    execute format(
      'create policy owner_reads on public.%I for select to authenticated using (owner_id = (select auth.uid()))',
      table_name
    );
  end loop;
end;
$access$;

revoke all on all tables in schema studydeck_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema studydeck_private from public, anon, authenticated, service_role;

create function studydeck_private.require_owner()
returns uuid
language plpgsql
stable
set search_path = ''
as $function$
declare
  requesting_owner uuid := auth.uid();
begin
  if requesting_owner is null then
    raise exception 'StudyDeck sign-in required' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles p where p.owner_id = requesting_owner and not p.active) then
    raise exception 'StudyDeck account is inactive' using errcode = '42501';
  end if;
  return requesting_owner;
end;
$function$;
revoke all on function studydeck_private.require_owner() from public, anon, authenticated, service_role;

create function public.studydeck_initialize_owner(p_timezone text default 'Asia/Kolkata')
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  requesting_owner uuid := studydeck_private.require_owner();
  profile public.profiles;
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Invalid StudyDeck timezone' using errcode = '22023';
  end if;
  insert into public.profiles (owner_id, timezone) values (requesting_owner, p_timezone)
    on conflict (owner_id) do nothing;
  select * into strict profile from public.profiles where owner_id = requesting_owner for update;
  if not profile.active then
    raise exception 'StudyDeck account is inactive' using errcode = '42501';
  end if;
  if profile.seeded_at is not null then
    return;
  end if;

  insert into public.settings (owner_id, timezone) values (requesting_owner, profile.timezone)
    on conflict (owner_id) do nothing;
  insert into public.timer_preferences (owner_id) values (requesting_owner) on conflict (owner_id) do nothing;
  insert into studydeck_private.owner_sync_cursor (owner_id) values (requesting_owner) on conflict (owner_id) do nothing;

  with catalog(seed_key, name, color, sort_order, topic_names) as (values
    ('oops', 'OOPs', '#FB7185', 1, array['Abstraction', 'Encapsulation', 'Inheritance', 'Polymorphism', 'SOLID']),
    ('dbms', 'DBMS', '#F59E0B', 2, array['SQL', 'Keys', 'Normalization', 'Indexing', 'Transactions', 'ACID']),
    ('os', 'OS', '#7DD3FC', 3, array['Processes', 'Threads', 'Scheduling', 'Memory', 'Deadlock', 'File systems']),
    ('cns', 'CNS', '#67E8F9', 4, array['TCP/IP', 'OSI', 'DNS', 'HTTP', 'Routing', 'TLS']),
    ('lld', 'LLD', '#C4B5FD', 5, array['Design patterns', 'UML', 'Interfaces', 'Class design', 'SOLID']),
    ('hld', 'HLD', '#A5B4FC', 6, array['Caching', 'Queues', 'Sharding', 'Load balancing', 'Distributed systems']),
    ('agentic-ai', 'Agentic AI', '#86EFAC', 7, array['Agent orchestration', 'MCP', 'RAG', 'Tool calling', 'Evaluations', 'Guardrails']),
    ('golang', 'Go Lang', '#6EE7B7', 8, array['Types', 'Interfaces', 'Goroutines', 'Channels', 'Context', 'Tests']),
    ('dsa', 'DSA', '#F0ABFC', 9, array['Arrays', 'Strings', 'Trees', 'Graphs', 'DP', 'Searching', 'Sorting'])
  ), inserted as (
    insert into public.subjects (owner_id, id, seed_key, name, color, sort_order)
    select requesting_owner, 'seed-' || seed_key, seed_key, name, color, sort_order from catalog
    returning id, seed_key
  )
  insert into public.topics (owner_id, id, subject_id, name)
  select requesting_owner, inserted.id || '-' || topic.ordinal, inserted.id, topic.name
    from inserted
    join catalog using (seed_key)
    cross join lateral unnest(catalog.topic_names) with ordinality as topic(name, ordinal);

  update public.profiles set seeded_at = now(), updated_at = now() where owner_id = requesting_owner;
end;
$function$;
revoke all on function public.studydeck_initialize_owner(text) from public, anon, authenticated, service_role;
grant execute on function public.studydeck_initialize_owner(text) to authenticated;

create function public.studydeck_issue_pairing(p_code_hash text, p_timezone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  requesting_owner uuid := studydeck_private.require_owner();
  issued_until timestamptz;
begin
  perform public.studydeck_initialize_owner(p_timezone);
  perform 1 from public.profiles where owner_id = requesting_owner for update;
  if (select count(*) from studydeck_private.pairing_codes
      where owner_id = requesting_owner and created_at > now() - interval '5 minutes') >= 5 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  delete from studydeck_private.pairing_codes
    where owner_id = requesting_owner and expires_at < now() - interval '24 hours';
  insert into studydeck_private.pairing_codes (owner_id, code_hash, expires_at)
    values (requesting_owner, p_code_hash, now() + interval '5 minutes')
    returning expires_at into issued_until;
  return jsonb_build_object('status', 'issued', 'expiresAt', issued_until);
end;
$function$;

create function public.studydeck_devices()
returns table (id uuid, label text, created_at timestamptz, last_seen_at timestamptz,
  expires_at timestamptz, revoked_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $function$
  select d.id, d.label, d.created_at, d.last_seen_at, d.expires_at, d.revoked_at
    from studydeck_private.devices d
    where d.owner_id = studydeck_private.require_owner()
    order by d.created_at desc, d.id
    limit 100
$function$;

create function public.studydeck_rename_device(p_device_id uuid, p_label text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studydeck_private.devices set label = btrim(p_label)
    where owner_id = studydeck_private.require_owner() and id = p_device_id and revoked_at is null;
  return found;
end;
$function$;

create function public.studydeck_revoke_device(p_device_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studydeck_private.devices set revoked_at = coalesce(revoked_at, now())
    where owner_id = studydeck_private.require_owner() and id = p_device_id;
  return found;
end;
$function$;

revoke all on function public.studydeck_issue_pairing(text, text), public.studydeck_devices(),
  public.studydeck_rename_device(uuid, text), public.studydeck_revoke_device(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.studydeck_issue_pairing(text, text), public.studydeck_devices(),
  public.studydeck_rename_device(uuid, text), public.studydeck_revoke_device(uuid) to authenticated;

create function public.studydeck_pair_device(p_code_hash text, p_token_hash text, p_csrf_hash text, p_label text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  pairing studydeck_private.pairing_codes;
  device studydeck_private.devices;
  attempts_now integer;
begin
  -- The gateway has one durable attempt budget. Client IP headers do not influence it.
  insert into studydeck_private.pair_rate_limit (singleton) values (true) on conflict do nothing;
  update studydeck_private.pair_rate_limit
    set attempts = case when window_at <= now() - interval '1 minute' then 1 else least(attempts + 1, 31) end,
        window_at = case when window_at <= now() - interval '1 minute' then now() else window_at end
    where singleton
    returning attempts into attempts_now;
  if attempts_now > 30 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  select * into pairing from studydeck_private.pairing_codes where code_hash = p_code_hash for update;
  if not found then
    return jsonb_build_object('status', 'invalid_code');
  end if;
  update studydeck_private.pairing_codes set attempts = attempts + 1 where code_hash = p_code_hash;
  if pairing.used_at is not null or pairing.expires_at <= now() or not exists (
    select 1 from public.profiles p where p.owner_id = pairing.owner_id and p.active
  ) then
    return jsonb_build_object('status', 'invalid_code');
  end if;
  insert into studydeck_private.devices (owner_id, token_hash, csrf_hash, label, expires_at)
    values (pairing.owner_id, p_token_hash, p_csrf_hash, btrim(p_label), now() + interval '30 days')
    returning * into device;
  update studydeck_private.pairing_codes set used_at = now() where code_hash = p_code_hash;
  return jsonb_build_object('status', 'paired', 'deviceId', device.id,
    'devicePrefix', device.prefix, 'label', device.label, 'expiresAt', device.expires_at);
end;
$function$;

create function public.studydeck_device_bootstrap(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  device studydeck_private.devices;
  preferences public.settings;
  server_time timestamptz := now();
begin
  select d.* into device
    from studydeck_private.devices d join public.profiles p using (owner_id)
    where d.token_hash = p_token_hash and d.revoked_at is null and d.expires_at > server_time and p.active;
  if not found then
    return null;
  end if;
  update studydeck_private.devices set last_seen_at = server_time
    where owner_id = device.owner_id and id = device.id and revoked_at is null
      and last_seen_at <= server_time - interval '5 minutes';
  select * into strict preferences from public.settings where owner_id = device.owner_id;
  return jsonb_build_object(
    'deviceId', device.id, 'devicePrefix', device.prefix, 'deviceLabel', device.label, 'ownerId', device.owner_id,
    'serverNowMs', (extract(epoch from server_time) * 1000)::bigint,
    'timezone', preferences.timezone,
    'timezoneOffsetMinutes', (extract(epoch from (server_time at time zone preferences.timezone) -
      (server_time at time zone 'UTC')) / 60)::integer,
    'syncCursor', (select current_seq::text from studydeck_private.owner_sync_cursor where owner_id = device.owner_id),
    'settings', jsonb_build_object('launchView', preferences.launch_view, 'clockMode', preferences.clock_mode),
    'integrations', jsonb_build_object('calendar', 'disconnected', 'drive', 'disconnected'),
    'syncStatus', 'pairing_ready',
    'snapshot', jsonb_build_object(
      'subjects', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'color', s.color, 'description', s.description,
        'sortOrder', s.sort_order, 'version', s.version
      ) order by s.sort_order, s.id), '[]'::jsonb) from (
        select id, name, color, description, sort_order, version from public.subjects
          where owner_id = device.owner_id and archived_at is null and deleted_at is null order by sort_order, id limit 100
      ) s),
      'topics', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'subjectId', t.subject_id, 'name', t.name, 'learningStatus', t.learning_status,
        'notes', t.notes, 'version', t.version
      ) order by t.subject_id, t.id), '[]'::jsonb) from (
        select t.id, t.subject_id, t.name, t.learning_status, t.notes, t.version
          from public.topics t join public.subjects s on s.owner_id = t.owner_id and s.id = t.subject_id
          where t.owner_id = device.owner_id and t.archived_at is null and t.deleted_at is null
            and s.archived_at is null and s.deleted_at is null order by t.subject_id, t.id limit 200
      ) t)
    )
  );
end;
$function$;

create function public.studydeck_logout_device(p_token_hash text, p_csrf_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update studydeck_private.devices set revoked_at = coalesce(revoked_at, now())
    where token_hash = p_token_hash and csrf_hash = p_csrf_hash;
  return found;
end;
$function$;

revoke all on function public.studydeck_pair_device(text, text, text, text),
  public.studydeck_device_bootstrap(text), public.studydeck_logout_device(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.studydeck_pair_device(text, text, text, text),
  public.studydeck_device_bootstrap(text), public.studydeck_logout_device(text, text) to service_role;
