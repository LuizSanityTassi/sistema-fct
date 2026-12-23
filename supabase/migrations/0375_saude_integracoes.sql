-- 0375 — Saúde das integrações: sinais de que o dado chegou e registro dos incidentes.
--
-- Por quê: "o robô terminou sem erro" não prova que o dado chegou. integracoes_sinais() devolve quando cada integração gravou
-- dado pela última vez, e integracao_incidentes guarda cada problema uma vez só, do começo ao fim (sem repetir aviso).
--
-- Só acrescenta: nenhuma tabela, regra ou dado que já existe muda. Quem grava incidente é o servidor (service_role), pela rotina
-- saude-integracoes. Desfazer: drop function public.integracoes_sinais(), public.integracao_incidentes_atualizar(jsonb);
-- drop table public.integracao_incidentes;

create table if not exists public.integracao_incidentes (
  id uuid primary key default gen_random_uuid(),
  integracao text not null check (length(integracao) between 2 and 80),
  nome text not null check (length(nome) <= 120),
  area text not null check (area in ('ti', 'financeiro', 'compras', 'comercial')),
  estado text not null check (length(estado) <= 40),
  motivo text not null check (length(motivo) <= 600),
  aberto_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  verificacoes integer not null default 1,
  normalizado_em timestamptz
);
comment on table public.integracao_incidentes is 'Um registro por problema de integração, da abertura à normalização. Aberto = normalizado_em nulo.';
-- um incidente aberto por integração: a verificação seguinte atualiza o mesmo, não abre outro
create unique index if not exists integracao_incidentes_aberto_uk on public.integracao_incidentes (integracao) where normalizado_em is null;
create index if not exists integracao_incidentes_aberto_em_idx on public.integracao_incidentes (aberto_em desc);

alter table public.integracao_incidentes enable row level security;
drop policy if exists iinc_sel on public.integracao_incidentes;
create policy iinc_sel on public.integracao_incidentes for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('ti')) or (area = 'financeiro' and (select private.tem_papel('financeiro'))));
revoke all on public.integracao_incidentes from anon, authenticated;
grant select on public.integracao_incidentes to authenticated;
grant select, insert, update, delete on public.integracao_incidentes to service_role;

-- Recebe o retrato de agora: [{integracao, nome, area, estado, motivo, problema, normal}]. problema abre ou atualiza; normal encerra;
-- nenhum dos dois (processando, aguardando, desconhecida) deixa como está.
create or replace function public.integracao_incidentes_atualizar(p_itens jsonb)
returns table (abertos integer, normalizados integer, em_aberto integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_abertos integer;
  v_normalizados integer;
begin
  with itens as (
    select * from jsonb_to_recordset(p_itens) as x(integracao text, nome text, area text, estado text, motivo text, problema boolean)
  ), gravados as (
    insert into public.integracao_incidentes as i (integracao, nome, area, estado, motivo)
    select x.integracao, x.nome, x.area, x.estado, left(x.motivo, 600) from itens x where x.problema
    on conflict (integracao) where normalizado_em is null
    do update set nome = excluded.nome, area = excluded.area, estado = excluded.estado, motivo = excluded.motivo, atualizado_em = now(), verificacoes = i.verificacoes + 1
    returning i.verificacoes
  )
  select count(*) filter (where g.verificacoes = 1) into v_abertos from gravados g;

  with fechados as (
    update public.integracao_incidentes i set normalizado_em = now(), atualizado_em = now()
      from jsonb_to_recordset(p_itens) as x(integracao text, normal boolean)
     where i.integracao = x.integracao and x.normal and i.normalizado_em is null
    returning 1
  )
  select count(*) into v_normalizados from fechados;

  return query select v_abertos, v_normalizados, (select count(*)::integer from public.integracao_incidentes i where i.normalizado_em is null);
end $$;
revoke all on function public.integracao_incidentes_atualizar(jsonb) from public, anon, authenticated;
grant execute on function public.integracao_incidentes_atualizar(jsonb) to service_role;

-- Datas e contagens, sem nome de arquivo, fornecedor ou valor: por isso a TI pode ler mesmo sem acesso às tabelas do Financeiro.
create or replace function public.integracoes_sinais()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (coalesce((select auth.role()), '') = 'service_role' or (select private.sou_admin()) or (select private.tem_papel('ti'))) then
    raise exception 'Só o administrador e a TI veem a saúde das integrações.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    -- retorno do banco por faixa de filiais (a mesma divisão da conciliação automática)
    'retornos', (
      with faixas as (
        select x.nome, x.min, x.max, x.ordem
          from rows from (jsonb_to_recordset(coalesce(
                 (select c.valor from public.conc_config c where c.chave = 'faixas' and jsonb_typeof(c.valor) = 'array'),
                 '[{"nome":"Nazário","min":301,"max":504},{"nome":"Varela","min":1,"max":112},{"nome":"Itajaí","min":201,"max":205}]'::jsonb))
               as (nome text, min integer, max integer)) with ordinality as x(nome, min, max, ordem)
      ), lojas as (
        select right(regexp_replace(b.cnpj, '\D', '', 'g'), 14) as cnpj, substring(b.codigo from '^[Ff]?0*(\d{1,3})$')::integer as numero
          from public.branches b where b.cnpj is not null and b.codigo ~ '^[Ff]?0*\d{1,3}$'
      ), arquivos as (
        select a.id, a.enviado_em, a.origem, a.filial, a.meta
          from public.conc_arquivos a
         where a.tipo in ('dda_ret', 'dda_planilha') and a.arquivado_em is null
      ), cobertura as (
        select a.id, a.enviado_em, a.origem, a.filial as numero from arquivos a where a.filial is not null
        union
        select a.id, a.enviado_em, a.origem, l.numero
          from arquivos a
          cross join lateral (
            select a.meta ->> 'cnpj' as cnpj
            union all
            select t.v from jsonb_array_elements_text(case when jsonb_typeof(a.meta -> 'lotes') = 'array' then a.meta -> 'lotes' else '[]'::jsonb end) as t(v)
          ) c
          join lojas l on l.cnpj = right(regexp_replace(c.cnpj, '\D', '', 'g'), 14)
      )
      select coalesce(jsonb_agg(jsonb_build_object('nome', q.nome, 'ultimo', q.ultimo, 'pelo_agente', q.pelo_agente, 'arquivos_30d', q.arquivos_30d) order by q.ordem), '[]'::jsonb)
        from (
          select f.nome, f.ordem, max(c.enviado_em) as ultimo, max(c.enviado_em) filter (where c.origem = 'agente') as pelo_agente,
                 count(distinct c.id) filter (where c.enviado_em > now() - interval '30 days') as arquivos_30d
            from faixas f left join cobertura c on c.numero between f.min and f.max
           group by f.nome, f.ordem
        ) q
    ),
    'agente', (
      select jsonb_build_object('ativos', count(*) filter (where g.revogado_em is null), 'ultimo_contato', max(g.ultimo_uso) filter (where g.revogado_em is null),
               'recusados_7d', (select count(*) from public.integracao_diagnosticos d where d.sistema = 'agente' and d.criado_em > now() - interval '7 days'))
        from public.conc_agentes g
    ),
    'whatsapp', (
      select jsonb_build_object('configurado', coalesce(bool_or(w.token_hash is not null), false), 'ultimo_contato', max(w.ultimo_contato), 'conectado', coalesce(bool_or(w.conectado), false),
               'parados', (select count(*) from public.wpp_fila q where q.enviado_em is null and q.criado_em < now() - interval '1 hour' and q.criado_em > now() - interval '7 days'))
        from public.wpp_agente w
    ),
    -- última vez que cada robô gravou dado de verdade
    'dados', jsonb_build_object(
      'caixa-omie', (select min(t.em) from (select max(d.coletado_em) as em from public.fin_caixa_omie_dias d group by d.empresa) t),
      'caixa-trier', (select max(c.coletado_em) from public.caixa_coletas c where c.status = 'ok' and c.coletado_por is null),
      'click-produtos', null,
      'click-indicadores', (select max(c.terminado_em) from public.click_coletas c where c.ok),
      'compras-trier', (select max(i.criado_em) from public.cmp_importacoes i where i.tipo = 'notas' and i.resumo ->> 'origem' = 'robo' and not (i.resumo ? 'erro')),
      'conciliacao', (select max(c.criado_em) from public.conc_conciliacoes c where c.titulo like 'Automática%'),
      'crm-bunker', (select max(i.criado_em) from public.crm_importacoes i where i.criado_por_nome = 'Robô do Bunker'),
      'pagar-omie', (select min(t.em) from (select max(i.criado_em) as em from public.fin_fluxo_pagar_importacoes i group by i.empresa) t),
      'retiradas-trier', (select max(m.coletado_em) from public.caixa_movimentos_coletas m where m.erro is null),
      'vendas-hoje', (select max(v.coletado_em) from public.vendas_coletas v where v.status = 'ok' and v.parcial),
      'vendas-trier', (select max(v.coletado_em) from public.vendas_coletas v where v.status = 'ok' and not v.parcial)
    ),
    -- o que a última rodada terminada de cada robô anotou
    'ultimas', (
      select coalesce(jsonb_object_agg(u.rotina, jsonb_build_object('motivo', u.detalhes ->> 'motivo', 'registros', u.detalhes -> 'registros')), '{}'::jsonb)
        from (select distinct on (e.rotina) e.rotina, e.detalhes from public.robo_execucoes e where e.situacao <> 'rodando' order by e.rotina, e.iniciada_em desc) u
    ),
    'feriados', (select coalesce(jsonb_agg(distinct f.data), '[]'::jsonb) from public.ponto_feriados f where f.abrangencia = 'nacional' and f.data between current_date - 60 and current_date + 30)
  );
end $$;
revoke all on function public.integracoes_sinais() from public, anon;
grant execute on function public.integracoes_sinais() to authenticated, service_role;
