-- Produtos do Click: marca na própria linha a margem com problema (negativa ou acima de 90% da venda = custo suspeito),
-- para a lista "Margem negativa / custo suspeito" paginar no banco (o PostgREST não compara duas colunas).
alter table public.click_produtos_mes
  add column if not exists problema_margem boolean generated always as (margem < 0 or (venda > 0 and margem > venda * 0.9)) stored;
create index if not exists click_produtos_mes_problema_idx on public.click_produtos_mes (mes, filial, margem) where problema_margem;
