#!/usr/bin/env bash
# Testa as migrações do melhorador num Postgres descartável (Docker). Não toca no Supabase.
# Uso: supabase/tests/ai_improvement_quota_test.sh
# No WSL sem integração: DOCKER="/mnt/c/Program Files/Docker/Docker/resources/bin/docker.exe"
set -euo pipefail

DOCKER="${DOCKER:-docker}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CASES="${SAFETY_CASES:-$ROOT/../educaimpacto-agents/tests/fixtures/safety_cases.json}"
NAME="ei-quota-test-$$"
WORK="$(mktemp -d)"

cleanup() {
  "$DOCKER" rm -f "$NAME" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

"$DOCKER" run -d --name "$NAME" -e POSTGRES_PASSWORD=test postgres:15-alpine >/dev/null
# -h 127.0.0.1: o servidor temporário da inicialização só escuta no socket.
for _ in $(seq 60); do
  "$DOCKER" exec "$NAME" pg_isready -q -h 127.0.0.1 && break
  sleep 1
done

sql() { "$DOCKER" exec -i "$NAME" psql -U postgres -h 127.0.0.1 -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }

# Imita o Supabase, inclusive os privilégios padrão que expõem objetos novos ao navegador.
sql <<'SQL'
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create table public.business_projects (name text);
create table public.mission_answers (answer text);
create table public.business_plans (status text, content jsonb, generated_from jsonb);
SQL

sql < "$ROOT/supabase/migrations/20261118000200_business_safety.sql"
sql < "$ROOT/supabase/migrations/20261208000100_business_safety_false_positive.sql"
sql < "$ROOT/supabase/migrations/20261208000200_ai_improvement_quota.sql"
sql < "$ROOT/supabase/migrations/20261210000100_ai_improvement_free_follow_up.sql"
echo "ok - migrações aplicadas"

python3 - "$CASES" > "$WORK/safety.sql" <<'PY'
import json, sys
cases = json.load(open(sys.argv[1], encoding="utf-8"))
for key, expected in (("blocked", "true"), ("allowed", "false")):
    for text in cases[key]:
        quoted = "'" + text.replace("'", "''") + "'"
        print(f"do $$ begin assert public.unsafe_business_text({quoted.replace('$$', '')}) = {expected}, {quoted}; end $$;")
PY
sql < "$WORK/safety.sql"
echo "ok - filtro SQL: $(wc -l < "$WORK/safety.sql") casos"

sql <<'SQL'
insert into auth.users select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
from generate_series(1, 9) n;

create function pg_temp.u(n int) returns uuid language sql as
  $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as
  $$ select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.reserve(n int, proj int) returns jsonb language sql as
  $$ select public.reserve_improvement(pg_temp.u(n), pg_temp.p(proj)) $$;
create function pg_temp.id(r jsonb) returns uuid language sql as
  $$ select (r->>'reservation_id')::uuid $$;
create function pg_temp.expire(n int) returns void language sql as
  $$ update public.ai_improvement_user_quota set reserved_until = clock_timestamp() - interval '1 second'
     where user_id = pg_temp.u(n) $$;
create function pg_temp.used(n int) returns int language sql as
  $$ select day_used from public.ai_improvement_user_quota where user_id = pg_temp.u(n) $$;

-- Reserva expirada e substituída não confirma, nem depois de a substituta confirmar.
do $$
declare a jsonb; b jsonb;
begin
  a := pg_temp.reserve(1, 1);
  assert (a->>'ok')::boolean;
  assert pg_temp.reserve(1, 1)->>'code' = 'in_progress';
  perform pg_temp.expire(1);
  b := pg_temp.reserve(1, 1);
  assert (b->>'ok')::boolean;
  assert not public.confirm_improvement(pg_temp.u(1), pg_temp.id(a)), 'antiga confirmou';
  -- Liberação antiga não apaga a reserva nova.
  perform public.release_improvement(pg_temp.u(1), pg_temp.id(a));
  assert pg_temp.reserve(1, 1)->>'code' = 'in_progress', 'liberação antiga apagou a nova';
  assert public.confirm_improvement(pg_temp.u(1), pg_temp.id(b));
  assert not public.confirm_improvement(pg_temp.u(1), pg_temp.id(a)), 'antiga confirmou com coluna nula';
  assert not public.confirm_improvement(pg_temp.u(1), null), 'id nulo confirmou';
  -- Confirmar duas vezes soma uma.
  assert public.confirm_improvement(pg_temp.u(1), pg_temp.id(b));
  assert pg_temp.used(1) = 1;
end $$;

-- Liberar não consome, mas a tentativa conta.
do $$
declare a jsonb; usage jsonb;
begin
  a := pg_temp.reserve(2, 2);
  perform public.release_improvement(pg_temp.u(2), pg_temp.id(a));
  assert not public.confirm_improvement(pg_temp.u(2), pg_temp.id(a));
  usage := public.ai_improvement_usage(pg_temp.u(2), pg_temp.p(2));
  assert usage = '{"project_remaining": 8, "daily_remaining": 20, "attempts_remaining": 59}'::jsonb, usage::text;
end $$;

-- 9ª no negócio e 21ª no dia são recusadas; outro negócio não zera o dia.
do $$
declare r jsonb;
begin
  for proj in 3..4 loop
    for i in 1..8 loop
      r := pg_temp.reserve(3, proj);
      assert public.confirm_improvement(pg_temp.u(3), pg_temp.id(r));
    end loop;
    assert pg_temp.reserve(3, proj)->>'code' = 'project_limit';
  end loop;
  for i in 1..4 loop
    r := pg_temp.reserve(3, 5);
    assert public.confirm_improvement(pg_temp.u(3), pg_temp.id(r));
  end loop;
  assert pg_temp.reserve(3, 5)->>'code' = 'daily_limit';
end $$;

-- 61ª tentativa é recusada.
do $$
begin
  for i in 1..60 loop
    perform public.release_improvement(pg_temp.u(4), pg_temp.id(pg_temp.reserve(4, 6)));
  end loop;
  assert pg_temp.reserve(4, 6)->>'code' = 'attempt_limit';
end $$;

-- Virada do dia: zera o diário, mantém o do negócio; vale na reserva e na confirmação.
do $$
declare r jsonb;
begin
  update public.ai_improvement_user_quota
  set day = day - 1, day_used = 20, day_attempts = 60 where user_id = pg_temp.u(3);
  assert (public.ai_improvement_usage(pg_temp.u(3), pg_temp.p(3))->>'daily_remaining')::int = 20;
  assert pg_temp.reserve(3, 3)->>'code' = 'project_limit';
  r := pg_temp.reserve(3, 5);
  assert (r->>'ok')::boolean and pg_temp.used(3) = 0;
  update public.ai_improvement_user_quota set day = day - 1, day_used = 7 where user_id = pg_temp.u(3);
  assert public.confirm_improvement(pg_temp.u(3), pg_temp.id(r));
  assert pg_temp.used(3) = 1, 'confirmação contou no dia anterior';
end $$;

-- As travas das tabelas seguram mesmo um erro de função.
do $$
begin
  begin
    update public.ai_improvement_project_quota set used = 9 where project_id = pg_temp.p(3);
    assert false, 'aceitou used = 9';
  exception when check_violation then null;
  end;
  begin
    update public.ai_improvement_user_quota set day_used = 21 where user_id = pg_temp.u(3);
    assert false, 'aceitou day_used = 21';
  exception when check_violation then null;
  end;
end $$;
SQL
echo "ok - reserva, confirmação, liberação, limites e virada do dia"

# Rodada grátis depois das perguntas.
sql <<'SQL'
insert into auth.users select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
from generate_series(10, 14) n;

create function pg_temp.u(n int) returns uuid language sql as
  $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as
  $$ select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.res(n int, proj int, mission int, free boolean) returns jsonb language sql as
  $$ select public.reserve_improvement(pg_temp.u(n), pg_temp.p(proj), mission, free) $$;
create function pg_temp.ok(n int, r jsonb, grant_free boolean) returns boolean language sql as
  $$ select public.confirm_improvement(pg_temp.u(n), (r->>'reservation_id')::uuid, grant_free) $$;
create function pg_temp.counts(n int, proj int) returns text language sql as
  $$ select u.day_used || '/' || p.used from public.ai_improvement_user_quota u
     join public.ai_improvement_project_quota p on p.user_id = u.user_id
     where u.user_id = pg_temp.u(n) and p.project_id = pg_temp.p(proj) $$;

do $$
declare r jsonb;
begin
  -- Paga com perguntas: a seguinte na mesma missão sai grátis, uma vez só.
  r := pg_temp.res(10, 10, 5, false);
  assert not (r->>'free')::boolean;
  assert pg_temp.ok(10, r, true);
  assert pg_temp.counts(10, 10) = '1/1', pg_temp.counts(10, 10);
  r := pg_temp.res(10, 10, 5, true);
  assert (r->>'free')::boolean, 'crédito não foi usado';
  -- A grátis não gera outro crédito, mesmo pedindo.
  assert pg_temp.ok(10, r, true);
  assert pg_temp.counts(10, 10) = '1/1', 'grátis contou: ' || pg_temp.counts(10, 10);
  r := pg_temp.res(10, 10, 5, true);
  assert not (r->>'free')::boolean, 'crédito usado duas vezes';
  assert pg_temp.ok(10, r, false);
  assert pg_temp.counts(10, 10) = '2/2';

  -- Sem pedir crédito, a paga sem perguntas não deixa crédito.
  r := pg_temp.res(10, 10, 5, false);
  assert pg_temp.ok(10, r, false);
  assert not (pg_temp.res(10, 10, 5, true)->>'free')::boolean;
end $$;

do $$
declare r jsonb;
begin
  -- Outra missão e outro negócio são cobrados.
  assert pg_temp.ok(11, pg_temp.res(11, 11, 1, false), true);
  r := pg_temp.res(11, 11, 2, true);
  assert not (r->>'free')::boolean, 'outra missão saiu grátis';
  perform public.release_improvement(pg_temp.u(11), (r->>'reservation_id')::uuid);
  r := pg_temp.res(11, 12, 1, true);
  assert not (r->>'free')::boolean, 'outro negócio saiu grátis';
  perform public.release_improvement(pg_temp.u(11), (r->>'reservation_id')::uuid);

  -- Falha (liberação) mantém o crédito.
  r := pg_temp.res(11, 11, 1, true);
  assert (r->>'free')::boolean;
  perform public.release_improvement(pg_temp.u(11), (r->>'reservation_id')::uuid);
  r := pg_temp.res(11, 11, 1, true);
  assert (r->>'free')::boolean, 'liberação gastou o crédito';
  perform public.release_improvement(pg_temp.u(11), (r->>'reservation_id')::uuid);

  -- Crédito vencido é cobrado.
  update public.ai_improvement_user_quota set free_until = clock_timestamp() - interval '1 second'
  where user_id = pg_temp.u(11);
  r := pg_temp.res(11, 11, 1, true);
  assert not (r->>'free')::boolean, 'crédito vencido saiu grátis';
  perform public.release_improvement(pg_temp.u(11), (r->>'reservation_id')::uuid);

  -- Missão nula nunca gera nem usa crédito.
  assert pg_temp.ok(11, pg_temp.res(11, 11, null, false), true);
  assert not (pg_temp.res(11, 11, null, true)->>'free')::boolean;
end $$;

do $$
declare r jsonb;
begin
  -- A 8ª melhoria do negócio com perguntas ainda permite a rodada grátis.
  for i in 1..7 loop
    assert pg_temp.ok(12, pg_temp.res(12, 13, 1, false), false);
  end loop;
  assert pg_temp.ok(12, pg_temp.res(12, 13, 1, false), true);
  assert pg_temp.res(12, 13, 2, false)->>'code' = 'project_limit';
  r := pg_temp.res(12, 13, 1, true);
  assert (r->>'free')::boolean, 'esgotado bloqueou a grátis: ' || r::text;
  assert pg_temp.ok(12, r, false);
  assert pg_temp.counts(12, 13) = '8/8';
  -- A grátis conta como tentativa.
  assert (public.ai_improvement_usage(pg_temp.u(12), pg_temp.p(13))->>'attempts_remaining')::int = 51, 'tentativas';
end $$;
SQL
echo "ok - rodada grátis: uma vez, mesma missão, vence, não encadeia e sobrevive à falha"

# O navegador (anon e authenticated) não lê, não altera e não executa nada.
for role in anon authenticated; do
  for statement in \
    "select * from public.ai_improvement_user_quota" \
    "select * from public.ai_improvement_project_quota" \
    "update public.ai_improvement_project_quota set used = 0" \
    "select public.ai_improvement_usage(null, null)" \
    "select public.reserve_improvement(null, null)" \
    "select public.confirm_improvement(null, null)" \
    "select public.release_improvement(null, null)" \
    "select public.reserve_improvement(null, null, 1, true)" \
    "select public.confirm_improvement(null, null, true)"; do
    if out="$(sql -c "set role $role" -c "$statement" 2>&1)" || [[ "$out" != *"permission denied"* ]]; then
      echo "FALHOU - $role conseguiu: $statement ($out)"
      exit 1
    fi
  done
done
sql -c "set role service_role" \
  -c "select public.reserve_improvement('00000000-0000-0000-0000-000000000005', gen_random_uuid())" \
  | grep -q '"ok": true'
echo "ok - permissões: navegador bloqueado, service_role funciona"

# Concorrência: 30 conexões esperam o mesmo instante antes de chamar.
race() { # $1 = SQL executado por cada conexão depois da largada
  local start
  start="$(sql -c "select clock_timestamp() + interval '6 seconds'")"
  rm -f "$WORK"/race.*
  local pids=()
  for i in $(seq 30); do
    sql > "$WORK/race.$i" 2>&1 <<SQL &
select pg_sleep(greatest(0, extract(epoch from timestamptz '$start' - clock_timestamp())));
select case when clock_timestamp() < timestamptz '$start' + interval '1 second' then 'na-largada' else 'atrasada' end;
$1
SQL
    pids+=($!)
  done
  local failed=0
  for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
  if [[ "$failed" -ne 0 ]]; then
    echo "FALHOU - erro em conexão concorrente:"
    cat "$WORK"/race.* | grep -m3 'ERROR' || true
    exit 1
  fi
  local on_time
  on_time="$(cat "$WORK"/race.* | grep -c '^na-largada$' || true)"
  [[ "$on_time" -eq 30 ]] || { echo "FALHOU - só $on_time conexões largaram juntas"; exit 1; }
}
count() { cat "$WORK"/race.* | grep -c "$1" || true; }
expect() { [[ "$1" == "$2" ]] || { echo "FALHOU - $3: esperado $2, veio $1"; exit 1; }; echo "ok - $3: $1"; }

U=00000000-0000-0000-0000-000000000006
P=22222222-0000-0000-0000-000000000006
race "select public.reserve_improvement('$U', '$P');"
expect "$(count '"ok": true')" 1 "30 reservas simultâneas no primeiro uso"
expect "$(count '"code": "in_progress"')" 29 "demais recebem in_progress"

# Mesma corrida com a linha já existente: aqui só o "for update" serializa.
sql -c "update public.ai_improvement_user_quota set reserved_until = clock_timestamp() - interval '1 second' where user_id = '$U'"
race "select public.reserve_improvement('$U', '$P');"
expect "$(count '"ok": true')" 1 "30 reservas simultâneas de quem já usou"

U=00000000-0000-0000-0000-000000000007
P=22222222-0000-0000-0000-000000000007
sql -c "select public.release_improvement('$U', (public.reserve_improvement('$U', '$P')->>'reservation_id')::uuid)" >/dev/null
sql -c "update public.ai_improvement_project_quota set used = 7 where project_id = '$P'"
race "select public.confirm_improvement('$U', (public.reserve_improvement('$U', '$P')->>'reservation_id')::uuid);"
expect "$(count '^t$')" 1 "saldo 1 e 30 pedidos completos, entregas"
expect "$(sql -c "select used from public.ai_improvement_project_quota where project_id = '$P'")" 8 "contador do negócio"

U=00000000-0000-0000-0000-000000000008
P=22222222-0000-0000-0000-000000000008
R="$(sql -c "select public.reserve_improvement('$U', '$P')->>'reservation_id'")"
race "select public.confirm_improvement('$U', '$R');"
expect "$(sql -c "select day_used from public.ai_improvement_user_quota where user_id = '$U'")" 1 "30 confirmações do mesmo pedido somam"

# Corrida pelo mesmo crédito: as conexões terminam uma após a outra e só a primeira sai grátis.
U=00000000-0000-0000-0000-000000000013
P=22222222-0000-0000-0000-000000000013
sql -c "select public.confirm_improvement('$U', (public.reserve_improvement('$U', '$P', 3, false)->>'reservation_id')::uuid, true)" >/dev/null
race "select public.confirm_improvement('$U', (public.reserve_improvement('$U', '$P', 3, true)->>'reservation_id')::uuid, false);"
DELIVERED="$(count '^t$')"
# 1 paga antes da corrida + (entregas - 1 grátis).
expect "$(sql -c "select day_used from public.ai_improvement_user_quota where user_id = '$U'")" "$DELIVERED" "$DELIVERED entregas na corrida, só uma grátis"
expect "$(sql -c "select coalesce(free_until::text, 'sem-credito') from public.ai_improvement_user_quota where user_id = '$U'")" "sem-credito" "crédito gasto"

echo "TUDO PASSOU"
