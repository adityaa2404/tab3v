-- Lock the owner before changing study intervals or their inclusion in totals.
-- Deferring validation lets one transaction correct the session and all segments together.
create function studydeck_private.lock_study_intervals()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE' and new.owner_id <> old.owner_id then
    raise exception 'A study record cannot change owners' using errcode = '23514';
  end if;
  if tg_table_name = 'session_segments' and tg_op = 'UPDATE' then
    if new.session_id <> old.session_id then
      raise exception 'A segment cannot change sessions' using errcode = '23514';
    end if;
  end if;
  perform 1 from public.profiles where owner_id = new.owner_id for update;
  return new;
end;
$function$;

create function studydeck_private.validate_study_intervals()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  target_id public.studydeck_id;
  target public.study_sessions;
begin
  if tg_table_name = 'session_segments' then
    target_id := new.session_id;
  else
    target_id := new.id;
  end if;
  select * into target from public.study_sessions where owner_id = new.owner_id and id = target_id;
  if not found then return null; end if;

  if exists (
    select 1 from (
      select start_ms, end_ms, lag(end_ms) over (order by ordinal) as preceding_end
        from public.session_segments where owner_id = target.owner_id and session_id = target.id
    ) intervals
    where start_ms < target.started_ms or end_ms > target.ended_ms or start_ms < preceding_end
  ) then
    raise exception 'Study segments are outside the session bounds, unordered, or overlapping'
      using errcode = '23514';
  end if;

  if target.tracked and target.deleted_at is null and target.outcome <> 'discarded' and exists (
    select 1
    from public.session_segments proposed
    join public.session_segments existing on existing.owner_id = proposed.owner_id
      and existing.session_id <> proposed.session_id
      and existing.start_ms < proposed.end_ms and proposed.start_ms < existing.end_ms
    join public.study_sessions s on s.owner_id = existing.owner_id and s.id = existing.session_id
    where proposed.owner_id = target.owner_id and proposed.session_id = target.id
      and s.tracked and s.deleted_at is null and s.outcome <> 'discarded'
  ) then
    raise exception 'Tracked study intervals overlap' using errcode = '23P01';
  end if;
  return null;
end;
$function$;

create trigger lock_study_session before insert or update on public.study_sessions
  for each row execute function studydeck_private.lock_study_intervals();
create trigger lock_study_segment before insert or update on public.session_segments
  for each row execute function studydeck_private.lock_study_intervals();
create constraint trigger check_study_session after insert or update on public.study_sessions
  deferrable initially deferred for each row execute function studydeck_private.validate_study_intervals();
create constraint trigger check_study_segment after insert or update on public.session_segments
  deferrable initially deferred for each row execute function studydeck_private.validate_study_intervals();

revoke all on function studydeck_private.lock_study_intervals(), studydeck_private.validate_study_intervals()
  from public, anon, authenticated, service_role;
