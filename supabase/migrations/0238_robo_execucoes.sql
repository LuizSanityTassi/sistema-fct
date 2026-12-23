-- Registro das execuções dos robôs (rotinas de /api/cron).
--
-- Por quê: a falha de um robô só aparecia no log do servidor. As telas mostravam a última vez que deu certo, então robô parado e
-- robô sem nada para fazer pareciam iguais. Aqui cada rodada deixa quando começou, como terminou e um resumo.
--
-- Quem grava é o servidor (service_role), por src/lib/robos/execucao.ts. Administrador e TI leem. O resumo é texto para gente e não
-- leva nome de pessoa, documento nem senha. Antes desta migração os robôs seguem rodando igual, só sem registro.
-- Para desfazer: drop function public.robo_execucao_abrir(text), public.robo_saude(); drop table public.robo_execucoes;

create table if not exists public.robo_execucoes (
  id uuid primary key default gen_random_uuid(),
  rotina text not null check (rotina ~ '^[a-z0-9-]{2,60}$'),
  iniciada_em timestamptz not null default now(),
  terminada_em timestamptz,
  situacao text not null default 'rodando' check (situacao in ('rodando', 'ok', 'parcial', 'erro', 'pulada')),
  resumo text check (length(resumo) <= 500),
  detalhes jsonb not null default '{}'::jsonb
);
comment on table public.robo_execucoes is 'Uma linha por rodada de robô: quando começou, como terminou e um resumo. Guarda 60 dias.';
create index if not exists robo_execucoes_rotina_idx on public.robo_execucoes (rotina, iniciada_em desc);

alter table public.robo_execucoes enable row level security;
drop policy if exists rex_sel on public.robo_execucoes;
create policy rex_sel on public.robo_execucoes for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('ti')));
revoke all on public.robo_execucoes from anon, authenticated;
grant select on public.robo_execucoes to authenticated;
grant select, insert, update, delete on public.robo_execucoes to service_role;

-- Abre uma rodada. A rodada anterior que ficou aberta morreu no meio (a função do servidor tem 5 minutos): vira erro.
create or replace function public.robo_execucao_abrir(p_rotina text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  update public.robo_execucoes
     set situacao = 'erro', terminada_em = now(), resumo = 'Interrompida: não terminou no tempo que o servidor permite.'
   where rotina = p_rotina and situacao = 'rodando' and iniciada_em < now() - interval '10 minutes';
  delete from public.robo_execucoes where rotina = p_rotina and iniciada_em < now() - interval '60 days';
  insert into public.robo_execucoes (rotina) values (p_rotina) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.robo_execucao_abrir(text) from public, anon, authenticated;
grant execute on function public.robo_execucao_abrir(text) to service_role;

-- Situação de cada robô: última rodada, último sucesso e quantas falhas seguidas. A RLS da tabela decide quem lê.
create or replace function public.robo_saude()
returns table (
  rotina text, ultima_em timestamptz, ultima_situacao text, ultimo_resumo text, ultimo_sucesso_em timestamptz, falhas_seguidas integer, rodadas_7d integer, falhas_7d integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (
    select e.rotina, e.iniciada_em, e.resumo,
           -- aberta há mais de 10 minutos: morreu no meio e ninguém fechou ainda
           case when e.situacao = 'rodando' and e.iniciada_em < now() - interval '10 minutes' then 'erro' else e.situacao end as situacao
      from public.robo_execucoes e
  ), bom as (
    select r.rotina, max(r.iniciada_em) as em from r where r.situacao in ('ok', 'pulada') group by r.rotina
  )
  select r.rotina,
         max(r.iniciada_em),
         (array_agg(r.situacao order by r.iniciada_em desc))[1],
         (array_agg(r.resumo order by r.iniciada_em desc))[1],
         b.em,
         (count(*) filter (where r.situacao in ('erro', 'parcial') and (b.em is null or r.iniciada_em > b.em)))::integer,
         (count(*) filter (where r.iniciada_em > now() - interval '7 days'))::integer,
         (count(*) filter (where r.iniciada_em > now() - interval '7 days' and r.situacao = 'erro'))::integer
    from r left join bom b on b.rotina = r.rotina
   group by r.rotina, b.em
$$;
revoke all on function public.robo_saude() from public, anon;
grant execute on function public.robo_saude() to authenticated, service_role;
