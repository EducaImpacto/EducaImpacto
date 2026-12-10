-- Free follow-up for the "improve my answer" AI button.
--
-- A charged suggestion that asks follow-up questions grants one free credit, valid for
-- 30 minutes, for the same project and trail question (mission). The next request that
-- uses it does not count toward the project or daily limits; it still counts as an attempt.
-- A free suggestion never grants another credit, so the chain stops after one round.
-- The credit is spent only when a suggestion is confirmed: a failed generation keeps it.
--
-- The 2-argument functions stay as wrappers so the previous backend keeps working
-- between this migration and the backend deploy.

alter table public.ai_improvement_user_quota
  add column reservation_mission_id integer,
  add column reservation_free boolean not null default false,
  add column free_project_id uuid,
  add column free_mission_id integer,
  add column free_until timestamptz;

-- The backend must check that p_project belongs to p_user before calling this.
-- p_free asks to use the credit; without a valid one the request is charged normally.
create function public.reserve_improvement(
  p_user uuid, p_project uuid, p_mission integer, p_free boolean
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  q public.ai_improvement_user_quota;
  v_now timestamptz;
  v_today date;
  v_usage jsonb;
  v_code text;
  v_id uuid;
  v_free boolean;
begin
  insert into public.ai_improvement_user_quota (user_id, day)
  values (p_user, (clock_timestamp() at time zone 'America/Sao_Paulo')::date)
  on conflict (user_id) do nothing;

  select * into strict q from public.ai_improvement_user_quota where user_id = p_user for update;

  -- Read the clock only after the lock: now() would predate the wait for it.
  v_now := clock_timestamp();
  v_today := (v_now at time zone 'America/Sao_Paulo')::date;

  if q.day < v_today then
    update public.ai_improvement_user_quota
    set day = v_today, day_used = 0, day_attempts = 0
    where user_id = p_user;
  end if;

  insert into public.ai_improvement_project_quota (project_id, user_id)
  values (p_project, p_user)
  on conflict (project_id) do nothing;

  v_usage := public.ai_improvement_usage(p_user, p_project);

  -- coalesce: with no credit the comparisons are null, which must mean "charged".
  v_free := coalesce(
    p_free
    and q.free_project_id = p_project
    and q.free_mission_id = p_mission
    and q.free_until > v_now,
    false);

  -- A free request skips the usage limits: the credit may come from the last improvement.
  v_code := case
    when q.reservation_id is not null and q.reserved_until > v_now then 'in_progress'
    when not v_free and (v_usage->>'project_remaining')::integer <= 0 then 'project_limit'
    when not v_free and (v_usage->>'daily_remaining')::integer <= 0 then 'daily_limit'
    when (v_usage->>'attempts_remaining')::integer <= 0 then 'attempt_limit'
  end;

  if v_code is not null then
    return v_usage || jsonb_build_object('ok', false, 'code', v_code);
  end if;

  v_id := gen_random_uuid();
  update public.ai_improvement_user_quota
  set day_attempts = day_attempts + 1,
      reservation_id = v_id,
      reservation_project_id = p_project,
      reservation_mission_id = p_mission,
      reservation_free = v_free,
      reserved_until = v_now + interval '2 minutes'
  where user_id = p_user;

  return public.ai_improvement_usage(p_user, p_project)
    || jsonb_build_object('ok', true, 'reservation_id', v_id, 'free', v_free);
end;
$$;

-- Counts a delivered suggestion. Safe to repeat. False means: do not deliver it.
-- p_grant_free: the suggestion asked follow-up questions, so the answers to them are free.
create function public.confirm_improvement(
  p_user uuid, p_reservation uuid, p_grant_free boolean
) returns boolean
language plpgsql set search_path = '' as $$
declare
  q public.ai_improvement_user_quota;
  v_now timestamptz;
  v_today date;
  v_grant boolean;
begin
  if p_reservation is null then
    return false;
  end if;

  select * into q from public.ai_improvement_user_quota where user_id = p_user for update;
  if not found then
    return false;
  end if;

  if q.last_confirmed_id = p_reservation then
    return true;
  end if;

  -- "is distinct from" also rejects a stale id when there is no reservation (null).
  if q.reservation_id is distinct from p_reservation then
    return false;
  end if;

  v_now := clock_timestamp();
  v_today := (v_now at time zone 'America/Sao_Paulo')::date;

  if q.reservation_free then
    -- Free: nothing is counted and the credit is spent.
    update public.ai_improvement_user_quota
    set last_confirmed_id = p_reservation,
        reservation_id = null,
        reservation_project_id = null,
        reservation_mission_id = null,
        reservation_free = false,
        reserved_until = null,
        free_project_id = null,
        free_mission_id = null,
        free_until = null
    where user_id = p_user;
    return true;
  end if;

  v_grant := coalesce(p_grant_free, false) and q.reservation_mission_id is not null;

  update public.ai_improvement_user_quota
  set day = greatest(day, v_today),
      day_used = case when day < v_today then 1 else day_used + 1 end,
      day_attempts = case when day < v_today then 0 else day_attempts end,
      last_confirmed_id = p_reservation,
      reservation_id = null,
      reservation_project_id = null,
      reservation_mission_id = null,
      reservation_free = false,
      reserved_until = null,
      -- A new charged suggestion replaces any previous credit.
      free_project_id = case when v_grant then q.reservation_project_id end,
      free_mission_id = case when v_grant then q.reservation_mission_id end,
      free_until = case when v_grant then v_now + interval '30 minutes' end
  where user_id = p_user;

  update public.ai_improvement_project_quota
  set used = used + 1
  where project_id = q.reservation_project_id;

  return true;
end;
$$;

create or replace function public.reserve_improvement(p_user uuid, p_project uuid) returns jsonb
language sql set search_path = '' as $$
  select public.reserve_improvement(p_user, p_project, null::integer, false);
$$;

create or replace function public.confirm_improvement(p_user uuid, p_reservation uuid)
returns boolean
language sql set search_path = '' as $$
  select public.confirm_improvement(p_user, p_reservation, false);
$$;

-- Frees the slot without counting; the credit, if any, is kept.
create or replace function public.release_improvement(p_user uuid, p_reservation uuid)
returns void
language sql set search_path = '' as $$
  update public.ai_improvement_user_quota
  set reservation_id = null, reservation_project_id = null, reservation_mission_id = null,
      reservation_free = false, reserved_until = null
  where user_id = p_user and reservation_id = p_reservation;
$$;

revoke execute on function
  public.reserve_improvement(uuid, uuid, integer, boolean),
  public.confirm_improvement(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function
  public.reserve_improvement(uuid, uuid, integer, boolean),
  public.confirm_improvement(uuid, uuid, boolean)
  to service_role;
