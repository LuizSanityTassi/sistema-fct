-- Cesta: a busca "pelo nome" aceita várias palavras e procura cada uma no nome do produto, na subcategoria e no
-- laboratório (no cupom é "PROT ANASOL F60", mas a subcategoria é "PROTETOR SOLAR"); e entra o tipo 'subcategoria'.

create or replace function public.crm_cesta_opcoes()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'de', (select min(data) from public.crm_vendas),
    'ate', (select max(data) from public.crm_vendas),
    'categorias', coalesce((select jsonb_agg(c order by c) from (select distinct categoria c from public.crm_produtos where categoria is not null) x), '[]'::jsonb),
    'subcategorias', coalesce((select jsonb_agg(c order by c) from (select distinct subcategoria c from public.crm_produtos where subcategoria is not null) x), '[]'::jsonb),
    'laboratorios', coalesce((select jsonb_agg(l order by l) from (select distinct laboratorio l from public.crm_produtos where laboratorio is not null) y), '[]'::jsonb)
  )
$$;

-- os produtos do alvo (usada pela análise)
create or replace function public.crm_cesta_alvo(p_tipo text, p_alvo text)
returns setof bigint
language sql
stable
security invoker
set search_path = public
as $$
  select p.cod_produto from public.crm_produtos p
   where case p_tipo
           when 'nome' then not exists (
             select 1 from regexp_split_to_table(trim(replace(replace(p_alvo, '%', ''), '_', '')), '\s+') w
              where w <> '' and concat_ws(' ', p.descricao, p.subcategoria, p.laboratorio) not ilike '%' || w || '%')
           when 'categoria' then p.categoria = p_alvo
           when 'subcategoria' then p.subcategoria = p_alvo
           when 'laboratorio' then p.laboratorio = p_alvo
           else p.cod_produto::text = p_alvo
         end
$$;
revoke all on function public.crm_cesta_alvo(text, text) from public, anon;
grant execute on function public.crm_cesta_alvo(text, text) to authenticated;

-- p_tipo: 'nome' (cada palavra no nome, subcategoria ou laboratório), 'categoria', 'subcategoria', 'laboratorio' ou 'produto'.
-- p_por: 'produto' ou 'categoria' (como agrupar o que vai junto). p_filial: F001… ou null (rede).
create or replace function public.crm_cesta_analise(
  p_de date, p_ate date, p_tipo text, p_alvo text, p_filial text default null, p_por text default 'produto',
  p_janela integer default 60, p_minimo integer default 5)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $fn$
declare
  v_alvo text := nullif(trim(p_alvo), '');
  v_res jsonb;
begin
  if p_de is null or p_ate is null or p_de > p_ate then raise exception 'Período inválido.'; end if;
  if p_ate - p_de > 400 then raise exception 'Período longo demais (no máximo 400 dias).'; end if;
  if v_alvo is null then raise exception 'Escolha o que analisar.'; end if;
  if p_tipo not in ('nome', 'categoria', 'subcategoria', 'laboratorio', 'produto') then raise exception 'Tipo inválido.'; end if;
  if p_tipo = 'nome' and char_length(v_alvo) < 3 then raise exception 'Digite pelo menos 3 letras do produto.'; end if;
  p_janela := least(greatest(coalesce(p_janela, 60), 1), 180);
  p_minimo := greatest(coalesce(p_minimo, 5), 1);

  with alvo as (select a as cod_produto from public.crm_cesta_alvo(p_tipo, v_alvo) a),
  v as (
    select cod_venda, data, cliente, val_venda, val_produtos from public.crm_vendas
     where data between p_de and p_ate and (p_filial is null or filial_codigo = p_filial)
  ),
  it as (
    select i.cod_venda, i.cliente, i.data, i.cod_produto, i.val_total, (i.cod_produto in (select cod_produto from alvo)) as eh_alvo,
           case when p_por = 'categoria' then coalesce(p.categoria, '(sem categoria)') else i.cod_produto::text end as k
      from public.crm_venda_itens i
      join v using (cod_venda)
      join public.crm_produtos p on p.cod_produto = i.cod_produto
  ),
  va as (select distinct cod_venda from it where eh_alvo),
  n as (select (select count(*) from v) as vendas, (select count(*) from va) as vendas_alvo),
  base as (select k, count(distinct cod_venda) as n from it group by k),
  junto as (
    select it.k, count(distinct it.cod_venda) as n
      from it join va using (cod_venda)
     where not it.eh_alvo
     group by it.k
  ),
  junto_calc as (
    select j.k, j.n,
           j.n::numeric / nullif(n.vendas_alvo, 0) as pct,
           b.n::numeric / nullif(n.vendas, 0) as base_pct
      from junto j join base b using (k) cross join n
  ),
  junto_top as (
    select * from (select *, row_number() over (order by n desc) as r1,
                          row_number() over (order by case when n >= p_minimo then pct / nullif(base_pct, 0) end desc nulls last) as r2
                     from junto_calc) x
     where r1 <= 40 or (r2 <= 40 and n >= p_minimo)
  ),
  -- clientes que levaram o alvo: a 1ª compra com o alvo no período
  ca as (select cliente, min(data) as d0 from it where eh_alvo and cliente is not null group by cliente),
  -- todos os clientes identificados: a 1ª compra no período (base de comparação da volta)
  ct as (select cliente, min(data) as d0 from v where cliente is not null group by cliente),
  volta_alvo as (
    select ca.cliente, i.data, i.cod_produto, i.cod_venda
      from ca join public.crm_venda_itens i on i.cliente = ca.cliente and i.data > ca.d0 and i.data <= ca.d0 + p_janela
  ),
  volta_todos as (
    select ct.cliente, i.cod_produto
      from ct join public.crm_venda_itens i on i.cliente = ct.cliente and i.data > ct.d0 and i.data <= ct.d0 + p_janela
  ),
  dias_volta as (select va2.cliente, min(va2.data) - ca.d0 as dias from volta_alvo va2 join ca using (cliente) group by va2.cliente, ca.d0),
  depois as (
    select case when p_por = 'categoria' then coalesce(p.categoria, '(sem categoria)') else x.cod_produto::text end as k,
           count(distinct x.cliente) as n
      from volta_alvo x join public.crm_produtos p on p.cod_produto = x.cod_produto
     group by 1
  ),
  depois_base as (
    select case when p_por = 'categoria' then coalesce(p.categoria, '(sem categoria)') else x.cod_produto::text end as k,
           count(distinct x.cliente) as n
      from volta_todos x join public.crm_produtos p on p.cod_produto = x.cod_produto
     group by 1
  ),
  nc as (select (select count(*) from ca) as clientes_alvo, (select count(*) from ct) as clientes_todos,
                (select count(*) from dias_volta) as voltaram,
                (select count(distinct cliente) from volta_todos) as voltaram_todos),
  depois_calc as (
    select d.k, d.n, d.n::numeric / nullif(nc.clientes_alvo, 0) as pct,
           coalesce(db.n, 0)::numeric / nullif(nc.clientes_todos, 0) as base_pct
      from depois d left join depois_base db using (k) cross join nc
  ),
  depois_top as (
    select * from (select *, row_number() over (order by n desc) as r1,
                          row_number() over (order by case when n >= p_minimo then pct / nullif(base_pct, 0) end desc nulls last) as r2
                     from depois_calc) x
     where r1 <= 40 or (r2 <= 40 and n >= p_minimo)
  ),
  rotulo as (
    select k, case when p_por = 'categoria' then k else (select descricao from public.crm_produtos where cod_produto::text = k) end as nome,
              case when p_por = 'categoria' then null else (select categoria from public.crm_produtos where cod_produto::text = k) end as categoria
      from (select k from junto_top union select k from depois_top) u
  )
  select jsonb_build_object(
    'resumo', (select jsonb_build_object(
        'vendas', n.vendas,
        'vendas_alvo', n.vendas_alvo,
        'produtos_alvo', (select count(*) from alvo),
        'ticket_alvo', (select round(avg(val_produtos), 2) from v where cod_venda in (select cod_venda from va)),
        'ticket_geral', (select round(avg(val_produtos), 2) from v),
        'itens_alvo', (select round(count(*)::numeric / nullif(n.vendas_alvo, 0), 2) from it where cod_venda in (select cod_venda from va)),
        'itens_geral', (select round(count(*)::numeric / nullif(n.vendas, 0), 2) from it),
        'clientes_alvo', nc.clientes_alvo,
        'voltaram', nc.voltaram,
        'clientes_todos', nc.clientes_todos,
        'voltaram_todos', nc.voltaram_todos,
        'dias_mediana', (select percentile_cont(0.5) within group (order by dias) from dias_volta),
        'dias_volta_max', (select max(data) from public.crm_vendas) - (select min(d0) from ca)
      ) from n cross join nc),
    'alvo', coalesce((select jsonb_agg(jsonb_build_object('cod', a.cod_produto, 'nome', p.descricao, 'categoria', p.categoria, 'vendas', a.n) order by a.n desc)
                        from (select cod_produto, count(distinct cod_venda) as n from it where eh_alvo group by cod_produto order by n desc limit 30) a
                        join public.crm_produtos p using (cod_produto)), '[]'::jsonb),
    'junto', coalesce((select jsonb_agg(jsonb_build_object('k', j.k, 'nome', r.nome, 'categoria', r.categoria, 'n', j.n,
                                                           'pct', round(j.pct * 100, 2), 'base_pct', round(j.base_pct * 100, 2),
                                                           'ligacao', round(j.pct / nullif(j.base_pct, 0), 2)) order by j.n desc)
                         from junto_top j join rotulo r using (k)), '[]'::jsonb),
    'depois', coalesce((select jsonb_agg(jsonb_build_object('k', d.k, 'nome', r.nome, 'categoria', r.categoria, 'n', d.n,
                                                            'pct', round(d.pct * 100, 2), 'base_pct', round(d.base_pct * 100, 2),
                                                            'ligacao', round(d.pct / nullif(d.base_pct, 0), 2)) order by d.n desc)
                          from depois_top d join rotulo r using (k)), '[]'::jsonb)
  ) into v_res;
  return v_res;
end;
$fn$;
revoke all on function public.crm_cesta_analise(date, date, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.crm_cesta_analise(date, date, text, text, text, text, integer, integer) to authenticated;
