-- CRM pela API do Bunker (pedido do Luiz, 01/12/2026): em vez do CSV exportado à mão, o portal busca as vendas do dia
-- na API ConsultaVendasLote e grava o mesmo resumo por loja × vendedor. Só troca o que segue (nada é apagado):
--   * crm_importar aceita também o robô (service_role), que roda sem usuário logado;
--   * crm_vendedores_bunker: o código do vendedor no Trier e o nome de cada vendedor do Bunker, pelo último dia em que
--     ele apareceu (a API não traz esses dois; o CSV trazia).

create or replace function public.crm_importar(p_arquivo text, p_dias date[], p_linhas jsonb, p_nome text, p_resumo jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $fn$
declare
  v_id uuid;
  v_antes jsonb;
begin
  if not ((select auth.role()) = 'service_role' or (select private.sou_admin()) or (select private.tem_papel('financeiro'))) then
    raise exception 'Sem permissão para importar o CRM.';
  end if;
  if coalesce(array_length(p_dias, 1), 0) = 0 or jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) = 0 then
    raise exception 'Arquivo sem linhas.';
  end if;
  select coalesce(jsonb_object_agg(x.d, jsonb_build_object('linhas', x.n, 'vendas', x.v, 'fidelizadas', x.f)), '{}'::jsonb)
    into v_antes
    from (select data::text as d, count(*) as n, sum(qtd_vendas) as v, sum(qtd_fidelizadas) as f
            from public.crm_fidelizacao_dia where data = any (p_dias) group by data) x;
  insert into public.crm_importacoes (arquivo, dias, linhas, resumo, criado_por_nome)
  values (left(p_arquivo, 300), p_dias, jsonb_array_length(p_linhas), coalesce(p_resumo, '{}'::jsonb) || jsonb_build_object('substituiu', v_antes), p_nome)
  returning id into v_id;
  delete from public.crm_fidelizacao_dia where data = any (p_dias);
  insert into public.crm_fidelizacao_dia (
    data, cod_univend, vendedor_bunker, filial_codigo, branch_id, vendedor_codigo, vendedor_nome,
    qtd_vendas, qtd_avulsas, qtd_fidelizadas, valor_vendas, valor_fidelizado, qtd_funcionario, valor_funcionario,
    qtd_inativo, valor_inativo, valor_vinculado, valor_resgate, valor_credito_gerado, importacao_id)
  select r.data, r.cod_univend, r.vendedor_bunker, r.filial_codigo, b.id, nullif(r.vendedor_codigo, ''), nullif(r.vendedor_nome, ''),
         r.qtd_vendas, r.qtd_avulsas, r.qtd_fidelizadas, r.valor_vendas, r.valor_fidelizado, r.qtd_funcionario, r.valor_funcionario,
         r.qtd_inativo, r.valor_inativo, r.valor_vinculado, r.valor_resgate, r.valor_credito_gerado, v_id
    from jsonb_to_recordset(p_linhas) as r(
           data date, cod_univend integer, vendedor_bunker integer, filial_codigo text, vendedor_codigo text, vendedor_nome text,
           qtd_vendas integer, qtd_avulsas integer, qtd_fidelizadas integer, valor_vendas numeric, valor_fidelizado numeric,
           qtd_funcionario integer, valor_funcionario numeric, qtd_inativo integer, valor_inativo numeric, valor_vinculado numeric,
           valor_resgate numeric, valor_credito_gerado numeric)
    left join public.branches b on upper(b.codigo) = upper(r.filial_codigo)
   where r.data = any (p_dias);
  return v_id;
end;
$fn$;
revoke all on function public.crm_importar(text, date[], jsonb, text, jsonb) from public, anon;
grant execute on function public.crm_importar(text, date[], jsonb, text, jsonb) to authenticated, service_role;

-- código do Trier e nome de cada vendedor do Bunker (o último dia em que apareceu com código)
create or replace function public.crm_vendedores_bunker()
returns table (vendedor_bunker integer, vendedor_codigo text, vendedor_nome text)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct on (c.vendedor_bunker) c.vendedor_bunker, c.vendedor_codigo, c.vendedor_nome
    from public.crm_fidelizacao_dia c
   where c.vendedor_codigo is not null
   order by c.vendedor_bunker, c.data desc
$$;
revoke all on function public.crm_vendedores_bunker() from public, anon;
grant execute on function public.crm_vendedores_bunker() to authenticated, service_role;
