begin;

create table public.team_dashboard_access (
  user_id uuid primary key references auth.users on delete cascade,
  permission text not null check (permission in ('metrics', 'review'))
);
alter table public.team_dashboard_access enable row level security;
revoke all on public.team_dashboard_access from public, anon, authenticated;

create function public.team_permission() returns text
language sql stable security definer set search_path = '' as $$
  select permission from public.team_dashboard_access where user_id = auth.uid()
$$;

create function public.team_dashboard(p_page integer default 0, p_project uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  access_level text := public.team_permission();
  projects jsonb := '[]';
begin
  if access_level is null or (p_project is not null and access_level <> 'review') then
    raise insufficient_privilege;
  end if;
  if p_project is not null then
    return jsonb_build_object(
      'answers', (select coalesce(jsonb_agg(jsonb_build_object('question',question,'answer',answer)
        order by module_id, mission_id),'[]') from public.mission_answers where project_id=p_project),
      'plans', (select coalesce(jsonb_agg(jsonb_build_object('version',version,'body',content->'generatedPlan')
        order by version desc),'[]') from public.business_plans where project_id=p_project
        and status in ('generated','approved') and jsonb_typeof(content->'generatedPlan')='object')
    );
  end if;
  if access_level='review' then
    select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id),'[]') into projects from (
      select b.id,b.name,b.created_at,f.full_name from public.business_projects b
      join public.profiles f on f.id=b.user_id order by b.created_at desc,b.id
      limit 21 offset greatest(0,p_page)::bigint*20
    ) p;
  end if;
  return jsonb_build_object('registered',(select count(*) from auth.users),
    'started',(select count(distinct p.user_id) from public.business_projects p
      where exists(select from public.mission_answers a where a.project_id=p.id and a.status<>'draft')
         or exists(select from public.diagnostics d where d.project_id=p.id)),
    'generated',(select count(*) from public.business_plans where status in ('generated','approved')),
    'projects',projects);
end $$;

revoke all on function public.team_permission(), public.team_dashboard(integer,uuid) from public, anon;
grant execute on function public.team_permission(), public.team_dashboard(integer,uuid) to authenticated;
commit;
