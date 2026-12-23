-- DRE contábil: gravações que entram inteiras ou não entram, item de rateio que não se repete, e o robô do Trier guarda o que trocou.
--
-- 1. Lançar à mão: os meses do mesmo formulário entram juntos. Uma chamada por mês deixava só parte salva quando a segunda falhava.
-- 2. Rateio: "ICMS" e "icms" no mesmo mês são o mesmo item. A chave antiga compara o texto como foi digitado, e os dois contavam na DRE.
--    Se já houver repetidos, a trava não é criada (sai um aviso) e o resto da migração segue. Para ver quais são:
--      select empresa, competencia, lower(btrim(item)) item, count(*), array_agg(valor) from public.dre_contabil_rateios group by 1, 2, 3 having count(*) > 1;
--    Depois de tirar os que sobram pela tela, rodar este arquivo de novo cria a trava.
-- 3. Robô do Trier: vendas, custo e devoluções do mês continuam sendo trocados pelo número do Trier, mas o que estava antes e não era do
--    Trier (digitado, do Omie ou da planilha) fica em audit_logs.valor_anterior. O recurso dre_digitado_vale_sobre_trier, desligado, faz
--    valer a célula digitada; o valor digitado para a empresa inteira, sem filial, continua sendo trocado nos dois casos.
--
-- Funciona com o código antigo? Sim: as funções do robô mantêm a assinatura e o retorno só ganha "trocados" e "mantidos".
-- Pode rodar de novo. Para desfazer: drop function public.dre_contabil_lancar_manual_meses(text, jsonb);
-- drop index public.dre_rateio_item_unico; e recriar as duas funções do robô como estão na 0140.

create or replace function public.dre_contabil_lancar_manual_meses(p_empresa text, p_valores jsonb)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select coalesce(sum(public.dre_contabil_lancar_manual(p_empresa, m.competencia, m.valores)), 0)::integer
    from (select (x ->> 'competencia')::date as competencia, jsonb_agg(x) as valores from jsonb_array_elements(p_valores) x group by 1) m
$$;
comment on function public.dre_contabil_lancar_manual_meses(text, jsonb) is 'Lança a DRE à mão em um ou mais meses, tudo ou nada. Cada valor: competencia, branch_id, linha, valor, formula.';
revoke all on function public.dre_contabil_lancar_manual_meses(text, jsonb) from public, anon;
grant execute on function public.dre_contabil_lancar_manual_meses(text, jsonb) to authenticated;

do $$
begin
  if exists (select 1 from public.dre_contabil_rateios group by empresa, competencia, lower(btrim(item)) having count(*) > 1) then
    raise warning 'Há itens de rateio repetidos no mesmo mês (só muda maiúscula ou espaço): a trava dre_rateio_item_unico não foi criada.';
  else
    create unique index if not exists dre_rateio_item_unico on public.dre_contabil_rateios (empresa, competencia, lower(btrim(item)));
  end if;
end $$;

-- ---------- robô do Trier ----------

-- O que o robô vai trocar e não veio do Trier. As filiais fora da DRE não entram: o banco não deixa apagar o que é delas.
create or replace function private.dre_trocados_pelo_trier(p_empresa text, p_competencia date, p_linhas text[], p_poupa boolean)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('empresa', d.empresa, 'filial', b.codigo, 'linha', d.linha, 'valor', d.valor, 'digitado', d.manual, 'conta', d.formula)
                            order by b.codigo, d.linha), '[]'::jsonb)
    from public.dre_contabil d
    left join public.branches b on b.id = d.branch_id
   where d.empresa = p_empresa and d.competencia = p_competencia and d.linha = any (p_linhas) and d.origem is null
     and not (p_poupa and d.manual and d.branch_id is not null)
     and not exists (select 1 from public.dre_filiais_bloqueadas f where f.branch_id = d.branch_id)
$$;
revoke all on function private.dre_trocados_pelo_trier(text, date, text[], boolean) from public, anon, authenticated;

-- Célula que vale como está: digitada por alguém, com o recurso ligado.
create or replace function private.dre_celula_poupada(p_empresa text, p_competencia date, p_linha text, p_branch uuid, p_poupa boolean)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select p_poupa and exists (select 1 from public.dre_contabil d
                              where d.empresa = p_empresa and d.competencia = p_competencia and d.linha = p_linha and d.branch_id = p_branch
                                and d.manual and d.origem is null)
$$;
revoke all on function private.dre_celula_poupada(text, date, text, uuid, boolean) from public, anon, authenticated;

create or replace function public.dre_receita_trier_gravar(p_competencia date, p_valores jsonb, p_arquivo text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_emp record;
  v_imp uuid;
  v_n integer;
  n integer := 0;
  v_total numeric := 0;
  v_custo_total numeric := 0;
  v_com_custo boolean;
  v_empresas jsonb := '[]'::jsonb;
  v_poupa boolean := private.recurso_ligado('dre_digitado_vale_sobre_trier');
  v_trocados jsonb := '[]'::jsonb;
  v_mantidos integer := 0;
begin
  if auth.uid() is not null and not ((select private.sou_admin()) or (select private.tem_papel('financeiro'))) then
    raise exception 'Só Administrador e Financeiro gravam a receita do Trier na DRE.' using errcode = 'P0001';
  end if;
  if p_competencia is null or extract(day from p_competencia) <> 1 then
    raise exception 'Mês inválido.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_valores) is distinct from 'array' or jsonb_array_length(p_valores) = 0 then
    raise exception 'Nenhuma filial com receita: nada foi gravado.' using errcode = 'P0001';
  end if;
  if exists (select 1
               from jsonb_array_elements(p_valores) x
               left join public.branches b on b.id = nullif(x ->> 'branch_id', '')::uuid
               left join public.organizations o on o.id = b.organization_id
              where o.id is null or x ->> 'valor' is null) then
    raise exception 'Há filial sem cadastro ou sem empresa no relatório: nada foi gravado.' using errcode = 'P0001';
  end if;
  v_com_custo := exists (select 1 from jsonb_array_elements(p_valores) x where x ? 'custo');
  if v_com_custo and exists (select 1 from jsonb_array_elements(p_valores) x where jsonb_typeof(x -> 'custo') is distinct from 'number') then
    raise exception 'Há filial sem o custo no relatório: nada foi gravado.' using errcode = 'P0001';
  end if;

  for v_emp in
    select upper(o.nome_fantasia) as empresa, count(distinct b.id) as filiais, round(sum((x ->> 'valor')::numeric), 2) as total,
           round(sum(coalesce((x ->> 'custo')::numeric, 0)), 2) as custo
      from jsonb_array_elements(p_valores) x
      join public.branches b on b.id = (x ->> 'branch_id')::uuid
      join public.organizations o on o.id = b.organization_id
     group by 1
  loop
    select importacao_id into v_imp from public.dre_contabil where empresa = v_emp.empresa and competencia = p_competencia limit 1;
    if v_imp is null then
      insert into public.dre_contabil_importacoes (empresa, arquivo, meses, filiais, valores, avisos)
      values (v_emp.empresa, left(p_arquivo, 200), array[p_competencia], v_emp.filiais, v_emp.filiais, null)
      returning id into v_imp;
    end if;
    v_trocados := v_trocados || private.dre_trocados_pelo_trier(v_emp.empresa, p_competencia, case when v_com_custo then array['vendas', 'custo_mercadoria'] else array['vendas'] end, v_poupa);
    delete from public.dre_contabil d
     where d.empresa = v_emp.empresa and d.competencia = p_competencia and d.linha = 'vendas'
       and not private.dre_celula_poupada(d.empresa, d.competencia, d.linha, d.branch_id, v_poupa);
    insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
    select v_emp.empresa, b.id, p_competencia, 'vendas', round(sum((x ->> 'valor')::numeric), 2), v_imp, true, 'trier'
      from jsonb_array_elements(p_valores) x
      join public.branches b on b.id = (x ->> 'branch_id')::uuid
      join public.organizations o on o.id = b.organization_id
     where upper(o.nome_fantasia) = v_emp.empresa
       and not private.dre_celula_poupada(v_emp.empresa, p_competencia, 'vendas', b.id, v_poupa)
     group by b.id;
    get diagnostics v_n = row_count;
    if v_com_custo then
      delete from public.dre_contabil d
       where d.empresa = v_emp.empresa and d.competencia = p_competencia and d.linha = 'custo_mercadoria'
         and not private.dre_celula_poupada(d.empresa, d.competencia, d.linha, d.branch_id, v_poupa);
      insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
      select v_emp.empresa, b.id, p_competencia, 'custo_mercadoria', -round(sum((x ->> 'custo')::numeric), 2), v_imp, true, 'trier'
        from jsonb_array_elements(p_valores) x
        join public.branches b on b.id = (x ->> 'branch_id')::uuid
        join public.organizations o on o.id = b.organization_id
       where upper(o.nome_fantasia) = v_emp.empresa
         and not private.dre_celula_poupada(v_emp.empresa, p_competencia, 'custo_mercadoria', b.id, v_poupa)
       group by b.id;
      v_custo_total := v_custo_total + v_emp.custo;
    end if;
    if v_poupa then
      v_mantidos := v_mantidos + (select count(*) from public.dre_contabil d
                                   where d.empresa = v_emp.empresa and d.competencia = p_competencia and d.manual and d.origem is null and d.branch_id is not null
                                     and (d.linha = 'vendas' or v_com_custo and d.linha = 'custo_mercadoria'));
    end if;
    n := n + v_n;
    v_total := v_total + v_emp.total;
    v_empresas := v_empresas || jsonb_build_object('empresa', v_emp.empresa, 'filiais', v_n, 'total', v_emp.total, 'custo', case when v_com_custo then v_emp.custo end);
  end loop;

  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_anterior, valor_novo)
  values (auth.uid(), 'editar', 'dre_contabil', null,
          case when v_trocados <> '[]'::jsonb then jsonb_build_object('competencia', p_competencia, 'trocados', v_trocados) end,
          jsonb_build_object('linha', case when v_com_custo then 'vendas + custo_mercadoria' else 'vendas' end, 'origem', 'Trier: Vendas Produtos',
                             'competencia', p_competencia, 'arquivo', left(p_arquivo, 200), 'filiais', n, 'total', v_total,
                             'custo', case when v_com_custo then v_custo_total end, 'empresas', v_empresas, 'mantidos', v_mantidos));
  return jsonb_build_object('linhas', n, 'total', v_total, 'custo', case when v_com_custo then v_custo_total end, 'empresas', v_empresas,
                            'trocados', jsonb_array_length(v_trocados), 'mantidos', v_mantidos);
end $$;

create or replace function public.dre_devolucoes_trier_gravar(p_competencia date, p_valores jsonb, p_arquivo text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_emp record;
  v_imp uuid;
  v_n integer;
  n integer := 0;
  v_total numeric := 0;
  v_custo_total numeric := 0;
  v_com_custo boolean;
  v_empresas jsonb := '[]'::jsonb;
  v_poupa boolean := private.recurso_ligado('dre_digitado_vale_sobre_trier');
  v_trocados jsonb := '[]'::jsonb;
  v_mantidos integer := 0;
begin
  if auth.uid() is not null and not ((select private.sou_admin()) or (select private.tem_papel('financeiro'))) then
    raise exception 'Só Administrador e Financeiro gravam as devoluções do Trier na DRE.' using errcode = 'P0001';
  end if;
  if p_competencia is null or extract(day from p_competencia) <> 1 then
    raise exception 'Mês inválido.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_valores) is distinct from 'array' or jsonb_array_length(p_valores) = 0 then
    raise exception 'Nenhuma filial com devolução: nada foi gravado.' using errcode = 'P0001';
  end if;
  if exists (select 1
               from jsonb_array_elements(p_valores) x
               left join public.branches b on b.id = nullif(x ->> 'branch_id', '')::uuid
               left join public.organizations o on o.id = b.organization_id
              where o.id is null or jsonb_typeof(x -> 'valor') is distinct from 'number') then
    raise exception 'Há filial sem cadastro, sem empresa ou sem valor no relatório: nada foi gravado.' using errcode = 'P0001';
  end if;
  -- custo das devoluções: ou vem de todas as filiais ou de nenhuma
  v_com_custo := exists (select 1 from jsonb_array_elements(p_valores) x where x ? 'custo');
  if v_com_custo and exists (select 1 from jsonb_array_elements(p_valores) x where jsonb_typeof(x -> 'custo') is distinct from 'number') then
    raise exception 'Há filial sem o custo no relatório: nada foi gravado.' using errcode = 'P0001';
  end if;

  for v_emp in
    select upper(o.nome_fantasia) as empresa, count(distinct b.id) as filiais, round(sum(abs((x ->> 'valor')::numeric)), 2) as total,
           round(sum(abs(coalesce((x ->> 'custo')::numeric, 0))), 2) as custo
      from jsonb_array_elements(p_valores) x
      join public.branches b on b.id = (x ->> 'branch_id')::uuid
      join public.organizations o on o.id = b.organization_id
     group by 1
  loop
    select importacao_id into v_imp from public.dre_contabil where empresa = v_emp.empresa and competencia = p_competencia limit 1;
    if v_imp is null then
      insert into public.dre_contabil_importacoes (empresa, arquivo, meses, filiais, valores, avisos)
      values (v_emp.empresa, left(p_arquivo, 200), array[p_competencia], v_emp.filiais, v_emp.filiais, null)
      returning id into v_imp;
    end if;
    -- (-) Devoluções: negativo, uma linha por filial; o que havia no mês nessa empresa (Omie/planilha) é trocado
    v_trocados := v_trocados || private.dre_trocados_pelo_trier(v_emp.empresa, p_competencia, array['devolucoes'], v_poupa);
    delete from public.dre_contabil d
     where d.empresa = v_emp.empresa and d.competencia = p_competencia and d.linha = 'devolucoes'
       and not private.dre_celula_poupada(d.empresa, d.competencia, d.linha, d.branch_id, v_poupa);
    insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
    select v_emp.empresa, b.id, p_competencia, 'devolucoes', -round(sum(abs((x ->> 'valor')::numeric)), 2), v_imp, true, 'trier'
      from jsonb_array_elements(p_valores) x
      join public.branches b on b.id = (x ->> 'branch_id')::uuid
      join public.organizations o on o.id = b.organization_id
     where upper(o.nome_fantasia) = v_emp.empresa
       and not private.dre_celula_poupada(v_emp.empresa, p_competencia, 'devolucoes', b.id, v_poupa)
     group by b.id;
    get diagnostics v_n = row_count;
    if v_com_custo then
      -- Crédito CMV: só a parte do Trier é trocada; a do contador fica e as duas somam na DRE
      delete from public.dre_contabil
       where empresa = v_emp.empresa and competencia = p_competencia and linha = 'ajuste_cmv' and origem = 'trier_credito_devolucoes';
      insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
      select v_emp.empresa, b.id, p_competencia, 'ajuste_cmv', round(sum(abs((x ->> 'custo')::numeric)), 2), v_imp, false, 'trier_credito_devolucoes'
        from jsonb_array_elements(p_valores) x
        join public.branches b on b.id = (x ->> 'branch_id')::uuid
        join public.organizations o on o.id = b.organization_id
       where upper(o.nome_fantasia) = v_emp.empresa
       group by b.id
      having round(sum(abs((x ->> 'custo')::numeric)), 2) <> 0;
      v_custo_total := v_custo_total + v_emp.custo;
    end if;
    if v_poupa then
      v_mantidos := v_mantidos + (select count(*) from public.dre_contabil d
                                   where d.empresa = v_emp.empresa and d.competencia = p_competencia and d.manual and d.origem is null and d.branch_id is not null
                                     and d.linha = 'devolucoes');
    end if;
    n := n + v_n;
    v_total := v_total + v_emp.total;
    v_empresas := v_empresas || jsonb_build_object('empresa', v_emp.empresa, 'filiais', v_n, 'total', v_emp.total, 'custo', case when v_com_custo then v_emp.custo end);
  end loop;

  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_anterior, valor_novo)
  values (auth.uid(), 'editar', 'dre_contabil', null,
          case when v_trocados <> '[]'::jsonb then jsonb_build_object('competencia', p_competencia, 'trocados', v_trocados) end,
          jsonb_build_object('linha', case when v_com_custo then 'devolucoes + ajuste_cmv (custo das devoluções)' else 'devolucoes' end,
                             'origem', 'Trier: Vendas Produtos (devoluções)', 'competencia', p_competencia, 'arquivo', left(p_arquivo, 200),
                             'filiais', n, 'total', v_total, 'custo', case when v_com_custo then v_custo_total end, 'empresas', v_empresas, 'mantidos', v_mantidos));
  return jsonb_build_object('linhas', n, 'total', v_total, 'custo', case when v_com_custo then v_custo_total end, 'empresas', v_empresas,
                            'trocados', jsonb_array_length(v_trocados), 'mantidos', v_mantidos);
end $$;
