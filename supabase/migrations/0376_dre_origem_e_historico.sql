-- 0376 — DRE: o número do Trier fica guardado ao lado do que vale, com o histórico de cada valor.
--
-- Por quê: quando alguém digita venda, custo ou devolução, o número do Trier se perdia (ou o contrário, quando o robô regravava), e
-- não dava para comparar os dois nem voltar ao automático.
--
-- 1. dre_trier_valores: o último número que o Trier trouxe para cada filial, mês e conta. O que já é do Trier na DRE entra agora.
-- 2. As duas funções do robô passam a anotar ali o que leram. A regra de quem vale NÃO muda: continua no recurso
--    dre_digitado_vale_sobre_trier, desligado. O total da auditoria passa a ser o que foi gravado de fato (antes contava também a
--    célula mantida e a filial fora da DRE).
-- 3. dre_historico: quem digitou, trocou ou justificou cada valor, lido da auditoria que já existe (vale também para o passado).
-- 4. dre_voltar_ao_trier: troca o digitado pelo número do Trier numa célula, com motivo, tudo ou nada.
--
-- Funciona com o código antigo: nada muda de nome nem de retorno. Pode rodar de novo.
-- Desfazer: recriar as duas funções do robô como estão na 0330; drop function public.dre_historico(text, date, date),
-- public.dre_voltar_ao_trier(text, date, uuid, text, text), private.dre_trier_anotar(date, jsonb, text, integer, text);
-- drop table public.dre_trier_valores. Os valores da DRE não são tocados.

create table if not exists public.dre_trier_valores (
  empresa     text not null,
  branch_id   uuid not null references public.branches (id) on delete cascade,
  competencia date not null check (extract(day from competencia) = 1),
  linha       text not null check (linha in ('vendas', 'custo_mercadoria', 'devolucoes')),
  valor       numeric(16, 2) not null,
  -- nulo = já estava na DRE quando esta tabela foi criada: não se sabe a hora da leitura
  lido_em     timestamptz,
  primary key (empresa, competencia, linha, branch_id)
);
comment on table public.dre_trier_valores is 'Último valor que o robô do Trier trouxe para a DRE, com o sinal da DRE, mesmo quando vale o digitado.';
create index if not exists dre_trier_valores_branch_idx on public.dre_trier_valores (branch_id);
alter table public.dre_trier_valores enable row level security;
revoke all on public.dre_trier_valores from public, anon, authenticated;
grant select on public.dre_trier_valores to authenticated;
grant all on public.dre_trier_valores to service_role;
drop policy if exists dre_trier_sel on public.dre_trier_valores;
create policy dre_trier_sel on public.dre_trier_valores for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador')));

insert into public.dre_trier_valores (empresa, branch_id, competencia, linha, valor)
select empresa, branch_id, competencia, linha, sum(valor)
  from public.dre_contabil
 where origem = 'trier' and branch_id is not null and linha in ('vendas', 'custo_mercadoria', 'devolucoes')
 group by 1, 2, 3, 4
on conflict do nothing;

-- Anota o que o Trier trouxe (p_campo de cada filial, com o sinal da DRE).
create or replace function private.dre_trier_anotar(p_competencia date, p_valores jsonb, p_linha text, p_sinal integer, p_campo text)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.dre_trier_valores as t (empresa, branch_id, competencia, linha, valor, lido_em)
  select upper(o.nome_fantasia), b.id, p_competencia, p_linha,
         -- a devolução vem com ou sem sinal; venda e custo entram como vieram, igual ao que vai para a DRE
         p_sinal * round(sum(case when p_linha = 'devolucoes' then abs((x ->> p_campo)::numeric) else (x ->> p_campo)::numeric end), 2), now()
    from jsonb_array_elements(p_valores) x
    join public.branches b on b.id = (x ->> 'branch_id')::uuid
    join public.organizations o on o.id = b.organization_id
   group by 1, 2
  on conflict (empresa, competencia, linha, branch_id) do update set valor = excluded.valor, lido_em = excluded.lido_em
$$;
revoke all on function private.dre_trier_anotar(date, jsonb, text, integer, text) from public, anon, authenticated;

-- ---------- robô do Trier (0330 + a anotação e o total do que foi gravado) ----------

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
  v_gravado numeric;
  v_custo_gravado numeric;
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

  -- o que o Trier trouxe fica guardado mesmo quando a célula digitada é mantida
  perform private.dre_trier_anotar(p_competencia, p_valores, 'vendas', 1, 'valor');
  if v_com_custo then perform private.dre_trier_anotar(p_competencia, p_valores, 'custo_mercadoria', -1, 'custo'); end if;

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
    with entrou as (
      insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
      select v_emp.empresa, b.id, p_competencia, 'vendas', round(sum((x ->> 'valor')::numeric), 2), v_imp, true, 'trier'
        from jsonb_array_elements(p_valores) x
        join public.branches b on b.id = (x ->> 'branch_id')::uuid
        join public.organizations o on o.id = b.organization_id
       where upper(o.nome_fantasia) = v_emp.empresa
         and not private.dre_celula_poupada(v_emp.empresa, p_competencia, 'vendas', b.id, v_poupa)
       group by b.id
      returning valor)
    select count(*), coalesce(sum(valor), 0) into v_n, v_gravado from entrou;
    if v_com_custo then
      delete from public.dre_contabil d
       where d.empresa = v_emp.empresa and d.competencia = p_competencia and d.linha = 'custo_mercadoria'
         and not private.dre_celula_poupada(d.empresa, d.competencia, d.linha, d.branch_id, v_poupa);
      with entrou as (
        insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
        select v_emp.empresa, b.id, p_competencia, 'custo_mercadoria', -round(sum((x ->> 'custo')::numeric), 2), v_imp, true, 'trier'
          from jsonb_array_elements(p_valores) x
          join public.branches b on b.id = (x ->> 'branch_id')::uuid
          join public.organizations o on o.id = b.organization_id
         where upper(o.nome_fantasia) = v_emp.empresa
           and not private.dre_celula_poupada(v_emp.empresa, p_competencia, 'custo_mercadoria', b.id, v_poupa)
         group by b.id
        returning valor)
      select coalesce(sum(-valor), 0) into v_custo_gravado from entrou;
      v_custo_total := v_custo_total + v_custo_gravado;
    end if;
    if v_poupa then
      v_mantidos := v_mantidos + (select count(*) from public.dre_contabil d
                                   where d.empresa = v_emp.empresa and d.competencia = p_competencia and d.manual and d.origem is null and d.branch_id is not null
                                     and (d.linha = 'vendas' or v_com_custo and d.linha = 'custo_mercadoria'));
    end if;
    n := n + v_n;
    v_total := v_total + v_gravado;
    v_empresas := v_empresas || jsonb_build_object('empresa', v_emp.empresa, 'filiais', v_n, 'total', v_gravado, 'custo', case when v_com_custo then v_custo_gravado end);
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
  v_gravado numeric;
  v_custo_gravado numeric;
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

  perform private.dre_trier_anotar(p_competencia, p_valores, 'devolucoes', -1, 'valor');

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
    with entrou as (
      insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
      select v_emp.empresa, b.id, p_competencia, 'devolucoes', -round(sum(abs((x ->> 'valor')::numeric)), 2), v_imp, true, 'trier'
        from jsonb_array_elements(p_valores) x
        join public.branches b on b.id = (x ->> 'branch_id')::uuid
        join public.organizations o on o.id = b.organization_id
       where upper(o.nome_fantasia) = v_emp.empresa
         and not private.dre_celula_poupada(v_emp.empresa, p_competencia, 'devolucoes', b.id, v_poupa)
       group by b.id
      returning valor)
    select count(*), coalesce(sum(-valor), 0) into v_n, v_gravado from entrou;
    if v_com_custo then
      -- Crédito CMV: só a parte do Trier é trocada; a do contador fica e as duas somam na DRE
      delete from public.dre_contabil
       where empresa = v_emp.empresa and competencia = p_competencia and linha = 'ajuste_cmv' and origem = 'trier_credito_devolucoes';
      with entrou as (
        insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
        select v_emp.empresa, b.id, p_competencia, 'ajuste_cmv', round(sum(abs((x ->> 'custo')::numeric)), 2), v_imp, false, 'trier_credito_devolucoes'
          from jsonb_array_elements(p_valores) x
          join public.branches b on b.id = (x ->> 'branch_id')::uuid
          join public.organizations o on o.id = b.organization_id
         where upper(o.nome_fantasia) = v_emp.empresa
         group by b.id
        having round(sum(abs((x ->> 'custo')::numeric)), 2) <> 0
        returning valor)
      select coalesce(sum(valor), 0) into v_custo_gravado from entrou;
      v_custo_total := v_custo_total + v_custo_gravado;
    end if;
    if v_poupa then
      v_mantidos := v_mantidos + (select count(*) from public.dre_contabil d
                                   where d.empresa = v_emp.empresa and d.competencia = p_competencia and d.manual and d.origem is null and d.branch_id is not null
                                     and d.linha = 'devolucoes');
    end if;
    n := n + v_n;
    v_total := v_total + v_gravado;
    v_empresas := v_empresas || jsonb_build_object('empresa', v_emp.empresa, 'filiais', v_n, 'total', v_gravado, 'custo', case when v_com_custo then v_custo_gravado end);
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

-- ---------- histórico e volta ao automático ----------

-- A auditoria só o administrador lê; esta função mostra dela apenas os valores da DRE, para quem já vê a DRE.
create or replace function public.dre_historico(p_empresa text, p_de date, p_ate date)
returns table (quando timestamptz, quem text, tipo text, branch_id uuid, competencia date, linha text, antes numeric, depois numeric, conta text, motivo text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador'))) then
    raise exception 'Só Administrador, Financeiro e Contador veem o histórico da DRE.' using errcode = '42501';
  end if;
  return query
  with registros as materialized (
    select a.created_at, coalesce(a.autor_nome, 'Robô do Trier') as nome, a.valor_novo, a.valor_anterior
      from public.audit_logs a
     where a.entidade = 'dre_contabil'
  ), digitados as (
    select r.created_at, r.nome, coalesce(v ->> 'tipo', 'digitado') as tipo, nullif(v ->> 'branch', '')::uuid as branch, ((v ->> 'mes') || '-01')::date as mes,
           v ->> 'linha' as linha, (v ->> 'antes')::numeric as antes, (v ->> 'valor')::numeric as depois, v ->> 'formula' as conta, r.valor_novo ->> 'motivo' as motivo
      from registros r, lateral jsonb_array_elements(r.valor_novo -> 'lancamento_manual') v
     where jsonb_typeof(r.valor_novo -> 'lancamento_manual') = 'array' and r.valor_novo ->> 'empresa' = p_empresa and v ->> 'mes' ~ '^[0-9]{4}-[0-9]{2}$'
  ), trocados as (
    select r.created_at, r.nome, 'trier'::text, b.id, (r.valor_anterior ->> 'competencia')::date, v ->> 'linha', (v ->> 'valor')::numeric, null::numeric, v ->> 'conta', null::text
      from registros r, lateral jsonb_array_elements(r.valor_anterior -> 'trocados') v
      join public.branches b on b.codigo = v ->> 'filial'
     where jsonb_typeof(r.valor_anterior -> 'trocados') = 'array' and v ->> 'empresa' = p_empresa and (v ->> 'digitado')::boolean
  )
  select * from (select * from digitados union all select * from trocados) t (quando, quem, tipo, branch_id, competencia, linha, antes, depois, conta, motivo)
   where t.competencia between p_de and p_ate
   order by t.quando desc;
end $$;
revoke all on function public.dre_historico(text, date, date) from public, anon;
grant execute on function public.dre_historico(text, date, date) to authenticated, service_role;

-- Troca o valor digitado de uma célula pelo do Trier. A trava do contador e as filiais fora da DRE continuam valendo.
create or replace function public.dre_voltar_ao_trier(p_empresa text, p_competencia date, p_branch uuid, p_linha text, p_motivo text)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trier numeric;
  v_antes numeric;
  v_imp uuid;
  v_novo uuid;
begin
  if not ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador'))) then
    raise exception 'Só Administrador, Financeiro e Contador lançam a DRE.' using errcode = 'P0001';
  end if;
  if coalesce(length(btrim(p_motivo)), 0) < 5 then
    raise exception 'Escreva o motivo.' using errcode = 'P0001';
  end if;
  select t.valor into v_trier from public.dre_trier_valores t where t.empresa = p_empresa and t.competencia = p_competencia and t.branch_id = p_branch and t.linha = p_linha;
  if v_trier is null then
    raise exception 'O Trier não trouxe este valor: não há para o que voltar.' using errcode = 'P0001';
  end if;
  -- trava as linhas da célula: dois cliques ao mesmo tempo não gravam duas vezes
  perform 1 from public.dre_contabil d where d.empresa = p_empresa and d.competencia = p_competencia and d.branch_id = p_branch and d.linha = p_linha for update;
  select sum(d.valor), (array_agg(d.importacao_id))[1] into v_antes, v_imp
    from public.dre_contabil d
   where d.empresa = p_empresa and d.competencia = p_competencia and d.branch_id = p_branch and d.linha = p_linha and d.manual and d.origem is null;
  if v_antes is null then
    raise exception 'Este valor não está mais digitado à mão. Atualize a página.' using errcode = 'P0001';
  end if;
  delete from public.dre_contabil d where d.empresa = p_empresa and d.competencia = p_competencia and d.branch_id = p_branch and d.linha = p_linha;
  insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem)
  values (p_empresa, p_branch, p_competencia, p_linha, v_trier, v_imp, true, 'trier') returning id into v_novo;
  if v_novo is null then
    raise exception 'Esta filial está fora da DRE: o valor dela não muda.' using errcode = 'P0001';
  end if;
  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_anterior, valor_novo)
  values (auth.uid(), 'editar', 'dre_contabil', null, null,
          jsonb_build_object('empresa', p_empresa, 'motivo', left(btrim(p_motivo), 500), 'lancamento_manual', jsonb_build_array(jsonb_build_object(
            'tipo', 'voltou_ao_trier', 'branch', p_branch, 'mes', to_char(p_competencia, 'YYYY-MM'), 'linha', p_linha, 'antes', v_antes, 'valor', v_trier, 'formula', null))));
  return v_trier;
end $$;
revoke all on function public.dre_voltar_ao_trier(text, date, uuid, text, text) from public, anon;
grant execute on function public.dre_voltar_ao_trier(text, date, uuid, text, text) to authenticated;
