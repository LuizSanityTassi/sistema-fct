-- Consultas da tela Comercial → Indicadores (Click): somas por loja, por mês, por linha e do estoque. Rodam com o login
-- de quem abre a tela (security invoker): a regra das tabelas click_* decide o que cada um vê (gerente só a loja dele).
-- Devolvem só somas; as razões a tela calcula (soma ÷ soma). Só cria funções novas.

-- venda de um período, por loja
create or replace function public.click_vendas_periodo(p_de date, p_ate date)
returns table (filial integer, branch_id uuid, venda numeric, margem numeric, desconto numeric, clientes bigint, itens numeric,
               aprov_num numeric, aprov_clientes bigint, dias bigint, ultimo_dia date)
language sql
stable
security invoker
set search_path = public
as $$
  select v.filial, max(v.branch_id::text)::uuid, sum(v.venda), sum(v.margem), sum(v.desconto), sum(v.clientes), sum(v.itens),
         sum(v.aprov_num), sum(case when v.aprov_num is not null then v.clientes else 0 end), count(distinct v.data), max(v.data)
    from public.click_vendas_dia v
   where v.data between p_de and p_ate
   group by v.filial
$$;

-- mês a mês (a rede ou uma loja)
create or replace function public.click_vendas_serie(p_de date, p_ate date, p_filial integer default null)
returns table (mes date, venda numeric, margem numeric, desconto numeric, clientes bigint, itens numeric,
               aprov_num numeric, aprov_clientes bigint, ultimo_dia date)
language sql
stable
security invoker
set search_path = public
as $$
  select date_trunc('month', v.data)::date, sum(v.venda), sum(v.margem), sum(v.desconto), sum(v.clientes), sum(v.itens),
         sum(v.aprov_num), sum(case when v.aprov_num is not null then v.clientes else 0 end), max(v.data)
    from public.click_vendas_dia v
   where v.data between p_de and p_ate and (p_filial is null or v.filial = p_filial)
   group by 1
   order by 1
$$;

-- mix por linha de um mês (a rede ou uma loja)
create or replace function public.click_linhas(p_mes date, p_filial integer default null)
returns table (linha text, venda numeric, margem numeric, desconto numeric, itens numeric)
language sql
stable
security invoker
set search_path = public
as $$
  select l.linha, sum(l.venda), sum(l.margem), sum(l.desconto), sum(l.itens)
    from public.click_linhas_mes l
   where l.mes = date_trunc('month', p_mes)::date and (p_filial is null or l.filial = p_filial)
   group by l.linha
$$;

-- foto do estoque somada por loja, linha, curva ou tempo parado (a rede ou uma loja)
create or replace function public.click_estoque_por(p_por text, p_filial integer default null)
returns table (chave text, filial integer, estoque numeric, demanda numeric, perda numeric, excesso numeric, qtd numeric, data_foto date)
language sql
stable
security invoker
set search_path = public
as $$
  select case p_por when 'linha' then e.linha when 'curva' then e.curva when 'faixa' then e.faixa_parado else e.filial::text end,
         case when p_por = 'filial' then e.filial end,
         sum(e.estoque), sum(e.demanda), sum(e.perda), sum(e.excesso), sum(e.qtd), max(e.data_foto)
    from public.click_estoque e
   where p_filial is null or e.filial = p_filial
   group by 1, 2
$$;

revoke all on function public.click_vendas_periodo(date, date) from public, anon;
revoke all on function public.click_vendas_serie(date, date, integer) from public, anon;
revoke all on function public.click_linhas(date, integer) from public, anon;
revoke all on function public.click_estoque_por(text, integer) from public, anon;
grant execute on function public.click_vendas_periodo(date, date) to authenticated, service_role;
grant execute on function public.click_vendas_serie(date, date, integer) to authenticated, service_role;
grant execute on function public.click_linhas(date, integer) to authenticated, service_role;
grant execute on function public.click_estoque_por(text, integer) to authenticated, service_role;
