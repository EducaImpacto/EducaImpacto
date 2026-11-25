begin;
create function public.team_registrations(p_page integer default 0)
returns table (name text, email text, registered_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.team_permission() is distinct from 'review' then
    raise insufficient_privilege;
  end if;
  return query
    select p.full_name, u.email::text, u.created_at
    from auth.users u left join public.profiles p on p.id = u.id
    order by u.created_at desc, u.id
    limit 21 offset greatest(0,p_page)::bigint * 20;
end $$;
revoke all on function public.team_registrations(integer) from public, anon;
grant execute on function public.team_registrations(integer) to authenticated;
commit;
