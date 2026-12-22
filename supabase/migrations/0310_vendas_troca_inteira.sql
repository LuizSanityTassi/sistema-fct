-- Vendas: a troca dos números de um dia (ou de um mês) acontece inteira ou não acontece.
--
-- Por quê: o robô apagava o dia numa chamada e gravava em outras. Quem abrisse o painel no meio via zero ou parte da venda, e uma falha na
-- gravação deixava o dia vazio até a leitura seguinte. Aqui apagar, gravar e marcar a busca como lida são uma transação só.
--
-- Funciona com o código antigo? Sim, só cria funções. E o código novo, sem elas, troca do jeito de antes (chamadas separadas).
-- Quem grava não muda: vale a RLS das tabelas de venda (administrador) e o robô usa a chave de serviço.
-- Para desfazer: drop function public.vendas_trocar(uuid, jsonb); drop function public.vendas_trocar_horas(uuid, date, jsonb);

-- O relatório e o período vêm da própria busca guardada; p_linhas traz as linhas com o nome das colunas da tabela.
create or replace function public.vendas_trocar(p_coleta uuid, p_linhas jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_rel text;
  v_de date;
  v_ate date;
  v_qtd integer;
begin
  select relatorio, de, ate into v_rel, v_de, v_ate from public.vendas_coletas where id = p_coleta;
  if v_rel is null then
    raise exception 'Busca de vendas não encontrada.' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_linhas) is distinct from 'array' then
    raise exception 'As linhas do relatório não vieram em lista.' using errcode = '22023';
  end if;
  if v_rel = 'vendedores' then
    if v_de <> date_trunc('month', v_de)::date or date_trunc('month', v_ate) <> date_trunc('month', v_de) then
      raise exception 'O relatório de vendedores por grupo vai do dia 1 até um dia do mesmo mês.' using errcode = '22023';
    end if;
  elsif v_de <> v_ate then
    raise exception 'Relatório diário com período de mais de um dia.' using errcode = '22023';
  end if;

  -- duas leituras do mesmo dia esperam a vez (atendimentos, tele-entrega e e-commerce dividem a mesma tabela)
  perform pg_advisory_xact_lock(hashtextextended(
    'vendas_trocar|' || case when v_rel in ('atendimentos', 'tele_entrega', 'ecommerce') then 'vendedor_dia' else v_rel end || '|' || v_de::text, 0));

  if v_rel = 'filiais' then
    delete from public.vendas_filial_dia where data = v_de;
    insert into public.vendas_filial_dia (branch_id, data, atendimentos, itens, unidades, valor_bruto, desconto, venda, coleta_id)
    select l.branch_id, v_de, l.atendimentos, l.itens, l.unidades, l.valor_bruto, l.desconto, l.venda, p_coleta
      from jsonb_to_recordset(p_linhas) as l(branch_id uuid, atendimentos integer, itens integer, unidades numeric, valor_bruto numeric, desconto numeric, venda numeric);
    get diagnostics v_qtd = row_count;

  elsif v_rel = 'grupos' then
    delete from public.vendas_grupo_dia where data = v_de;
    insert into public.vendas_grupo_dia (branch_id, data, grupo_codigo, grupo_nome, quantidade, venda, custo, coleta_id)
    select l.branch_id, v_de, l.grupo_codigo, l.grupo_nome, l.quantidade, l.venda, l.custo, p_coleta
      from jsonb_to_recordset(p_linhas) as l(branch_id uuid, grupo_codigo integer, grupo_nome text, quantidade numeric, venda numeric, custo numeric);
    get diagnostics v_qtd = row_count;

  elsif v_rel = 'laboratorios' then
    delete from public.vendas_laboratorio_dia where data = v_de;
    insert into public.vendas_laboratorio_dia (branch_id, data, laboratorio_codigo, laboratorio_nome, quantidade, venda, custo, coleta_id)
    select l.branch_id, v_de, l.laboratorio_codigo, l.laboratorio_nome, l.quantidade, l.venda, l.custo, p_coleta
      from jsonb_to_recordset(p_linhas) as l(branch_id uuid, laboratorio_codigo integer, laboratorio_nome text, quantidade numeric, venda numeric, custo numeric);
    get diagnostics v_qtd = row_count;

  elsif v_rel = 'tele_filial' then
    delete from public.vendas_tele_filial_dia where data = v_de;
    insert into public.vendas_tele_filial_dia (branch_id, data, venda, atendimentos, coleta_id)
    select l.branch_id, v_de, l.venda, l.atendimentos, p_coleta
      from jsonb_to_recordset(p_linhas) as l(branch_id uuid, venda numeric, atendimentos integer);
    get diagnostics v_qtd = row_count;

  elsif v_rel = 'vendedores' then
    delete from public.vendas_vendedor_grupo_mes where mes = v_de;
    insert into public.vendas_vendedor_grupo_mes (branch_id, mes, vendedor_codigo, vendedor_nome, grupo_codigo, grupo_nome, quantidade, desconto, custo, venda, lido_ate, coleta_id)
    select l.branch_id, v_de, l.vendedor_codigo, l.vendedor_nome, l.grupo_codigo, l.grupo_nome, l.quantidade, l.desconto, l.custo, l.venda, v_ate, p_coleta
      from jsonb_to_recordset(p_linhas) as l(branch_id uuid, vendedor_codigo integer, vendedor_nome text, grupo_codigo integer, grupo_nome text, quantidade numeric, desconto numeric, custo numeric, venda numeric);
    get diagnostics v_qtd = row_count;

  -- vendas_vendedor_dia junta três relatórios: cada um zera e grava só a parte dele; as outras ficam como estão
  elsif v_rel = 'atendimentos' then
    update public.vendas_vendedor_dia set atendimentos = 0, venda = 0, custo = 0 where data = v_de;
    insert into public.vendas_vendedor_dia (branch_id, data, vendedor_codigo, vendedor_nome, atendimentos, venda, custo, coleta_id)
    select l.branch_id, v_de, l.vendedor_codigo, l.vendedor_nome, l.atendimentos, l.venda, l.custo, p_coleta
      from jsonb_to_recordset(p_linhas) as l(branch_id uuid, vendedor_codigo integer, vendedor_nome text, atendimentos integer, venda numeric, custo numeric)
    on conflict (branch_id, data, vendedor_codigo) do update
      set vendedor_nome = excluded.vendedor_nome, atendimentos = excluded.atendimentos, venda = excluded.venda, custo = excluded.custo, coleta_id = excluded.coleta_id;
    get diagnostics v_qtd = row_count;

  elsif v_rel = 'tele_entrega' then
    update public.vendas_vendedor_dia set tele_atendimentos = 0, tele_venda = 0, tele_custo = 0 where data = v_de;
    insert into public.vendas_vendedor_dia (branch_id, data, vendedor_codigo, vendedor_nome, tele_atendimentos, tele_venda, tele_custo, coleta_id)
    select l.branch_id, v_de, l.vendedor_codigo, l.vendedor_nome, l.tele_atendimentos, l.tele_venda, l.tele_custo, p_coleta
      from jsonb_to_recordset(p_linhas) as l(branch_id uuid, vendedor_codigo integer, vendedor_nome text, tele_atendimentos integer, tele_venda numeric, tele_custo numeric)
    on conflict (branch_id, data, vendedor_codigo) do update
      set vendedor_nome = excluded.vendedor_nome, tele_atendimentos = excluded.tele_atendimentos, tele_venda = excluded.tele_venda, tele_custo = excluded.tele_custo, coleta_id = excluded.coleta_id;
    get diagnostics v_qtd = row_count;

  elsif v_rel = 'ecommerce' then
    update public.vendas_vendedor_dia set ecom_venda = 0, ecom_atendimentos = 0 where data = v_de and (ecom_venda <> 0 or ecom_atendimentos <> 0);
    -- o nome do vendedor vem dos outros dois relatórios; só entra um provisório para quem ainda não tem linha no dia
    insert into public.vendas_vendedor_dia (branch_id, data, vendedor_codigo, vendedor_nome, ecom_venda, ecom_atendimentos, coleta_id)
    select l.branch_id, v_de, l.vendedor_codigo, 'VENDEDOR ' || l.vendedor_codigo, l.ecom_venda, l.ecom_atendimentos, p_coleta
      from jsonb_to_recordset(p_linhas) as l(branch_id uuid, vendedor_codigo integer, ecom_venda numeric, ecom_atendimentos integer)
    on conflict (branch_id, data, vendedor_codigo) do update
      set ecom_venda = excluded.ecom_venda, ecom_atendimentos = excluded.ecom_atendimentos;
    get diagnostics v_qtd = row_count;

  else
    raise exception 'O relatório % não é trocado por aqui.', v_rel using errcode = '22023';
  end if;

  if v_rel in ('atendimentos', 'tele_entrega') then
    delete from public.vendas_vendedor_dia
     where data = v_de and atendimentos = 0 and venda = 0 and tele_atendimentos = 0 and tele_venda = 0 and ecom_venda = 0;
  end if;

  update public.vendas_coletas set lido_em = now(), linhas = v_qtd, erro = null where id = p_coleta;
  return v_qtd;
end $$;
revoke all on function public.vendas_trocar(uuid, jsonb) from public, anon;
grant execute on function public.vendas_trocar(uuid, jsonb) to authenticated, service_role;

-- A venda por hora de uma filial num dia. Só o robô grava (as tabelas não têm regra de gravação para usuário).
create or replace function public.vendas_trocar_horas(p_branch uuid, p_data date, p_linhas jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_qtd integer;
begin
  if jsonb_typeof(p_linhas) is distinct from 'array' then
    raise exception 'As horas não vieram em lista.' using errcode = '22023';
  end if;
  delete from public.vendas_hora_dia where branch_id = p_branch and data = p_data;
  insert into public.vendas_hora_dia (branch_id, data, hora, vendas, produtos, valor)
  select p_branch, p_data, l.hora, l.vendas, l.produtos, l.valor
    from jsonb_to_recordset(p_linhas) as l(hora smallint, vendas integer, produtos numeric, valor numeric);
  get diagnostics v_qtd = row_count;
  return v_qtd;
end $$;
revoke all on function public.vendas_trocar_horas(uuid, date, jsonb) from public, anon, authenticated;
grant execute on function public.vendas_trocar_horas(uuid, date, jsonb) to service_role;
