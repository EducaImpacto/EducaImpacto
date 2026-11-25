# Painel da equipe

Aplique as migrações `20261124000100_team_dashboard.sql` e
`20261124000200_team_registrations.sql`, nessa ordem. Não repita migrações já aplicadas.
No SQL Editor do Supabase, use o UUID de um usuário já cadastrado em Authentication.
Confirme o responsável antes de conceder acesso; o padrão é nenhum.

```sql
insert into public.team_dashboard_access (user_id, permission)
values ('<UUID>'::uuid, 'metrics')
on conflict (user_id) do update set permission = excluded.permission;
```

Use `metrics` para os indicadores. Use `review` somente para quem pode ler nomes,
respostas e versões de planos de todos os projetos. Reabra o site após a concessão.
O menu **Painel da equipe** abre `/equipe`. Para revogar:

```sql
delete from public.team_dashboard_access where user_id = '<UUID>'::uuid;
```

Cadastros contam contas de autenticação; início da trilha conta usuários distintos
com diagnóstico salvo ou missão respondida; planos gerados contam versões geradas
ou aprovadas. As respostas são as atuais, não uma reconstrução histórica por versão.
Rascunhos locais e uso anônimo não aparecem.
