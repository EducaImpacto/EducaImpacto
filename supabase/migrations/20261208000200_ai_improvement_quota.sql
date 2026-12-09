-- Usage limits for the "improve my answer" AI button: 8 per project and 20 per day
-- (America/Sao_Paulo) for each user, plus 60 attempts per day because failures are free.
--
-- Flow: reserve -> call the model -> confirm (counts) or release (does not count).
-- Every function locks the user row first, so concurrent requests are serialized.
-- The lock lasts only for the function call; the reservation covers the model call.
-- Changing a limit means changing ai_improvement_usage() and the check constraints.

create table public.ai_improvement_user_quota (
  user_id uuid primary key references auth.users(id) on delete cascade,
  day date not null,
  day_used integer not null default 0 check (day_used between 0 and 20),
  day_attempts integer not null default 0 check (day_attempts between 0 and 60),
  reservation_id uuid,
  reservation_project_id uuid,
  reserved_until timestamptz,
  last_confirmed_id uuid
);

-- No foreign key to business_projects: users can delete projects, which must not reset counts.
create table public.ai_improvement_project_quota (
  project_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  used integer not null default 0 check (used between 0 and 8)
);

alter table public.ai_improvement_user_quota enable row level security;
alter table public.ai_improvement_project_quota enable row level security;
revoke all on public.ai_improvement_user_quota, public.ai_improvement_project_quota
  from public, anon, authenticated;
grant select, insert, update on public.ai_improvement_user_quota, public.ai_improvement_project_quota
  to service_role;

-- Remaining balance. Also the single place where the limits are written.
create function public.ai_improvement_usage(p_user uuid, p_project uuid) returns jsonb
language sql volatile set search_path = '' as $$
  select jsonb_build_object(
    'project_remaining', 8 - coalesce((
      select used from public.ai_improvement_project_quota where project_id = p_project), 0),
    'daily_remaining', 20 - coalesce(u.day_used, 0),
    'attempts_remaining', 60 - coalesce(u.day_attempts, 0))
  from (select 1) as one
  left join public.ai_improvement_user_quota u
    on u.user_id = p_user
    -- Counters from a previous day no longer apply.
    and u.day >= (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
$$;

-- The backend must check that p_project belongs to p_user before calling this.
create function public.reserve_improvement(p_user uuid, p_project uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  q public.ai_improvement_user_quota;
  v_now timestamptz;
  v_today date;
  v_usage jsonb;
  v_code text;
  v_id uuid;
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

  v_code := case
    when q.reservation_id is not null and q.reserved_until > v_now then 'in_progress'
    when (v_usage->>'project_remaining')::integer <= 0 then 'project_limit'
    when (v_usage->>'daily_remaining')::integer <= 0 then 'daily_limit'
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
      reserved_until = v_now + interval '2 minutes'
  where user_id = p_user;

  return public.ai_improvement_usage(p_user, p_project)
    || jsonb_build_object('ok', true, 'reservation_id', v_id);
end;
$$;

-- Counts a delivered suggestion. Safe to repeat. False means: do not deliver it.
create function public.confirm_improvement(p_user uuid, p_reservation uuid) returns boolean
language plpgsql set search_path = '' as $$
declare
  q public.ai_improvement_user_quota;
  v_today date;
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

  v_today := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;

  update public.ai_improvement_user_quota
  set day = greatest(day, v_today),
      day_used = case when day < v_today then 1 else day_used + 1 end,
      day_attempts = case when day < v_today then 0 else day_attempts end,
      last_confirmed_id = p_reservation,
      reservation_id = null,
      reservation_project_id = null,
      reserved_until = null
  where user_id = p_user;

  update public.ai_improvement_project_quota
  set used = used + 1
  where project_id = q.reservation_project_id;

  return true;
end;
$$;

-- Frees the slot without counting. Only the owner of the reservation can free it.
create function public.release_improvement(p_user uuid, p_reservation uuid) returns void
language sql set search_path = '' as $$
  update public.ai_improvement_user_quota
  set reservation_id = null, reservation_project_id = null, reserved_until = null
  where user_id = p_user and reservation_id = p_reservation;
$$;

revoke execute on function
  public.ai_improvement_usage(uuid, uuid),
  public.reserve_improvement(uuid, uuid),
  public.confirm_improvement(uuid, uuid),
  public.release_improvement(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.ai_improvement_usage(uuid, uuid),
  public.reserve_improvement(uuid, uuid),
  public.confirm_improvement(uuid, uuid),
  public.release_improvement(uuid, uuid)
  to service_role;
