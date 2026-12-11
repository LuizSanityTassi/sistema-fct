-- O pessoal do televendas separado por central (Tele Criciúma, Tele Lages, Tele Concórdia) também no Click e no CRM,
-- como já é nas Vendas: a venda dos vendedores da equipe (vendas_televendas_vendedores) sai da loja onde foi lançada e
-- entra na central da cidade dele (branches 'TLV-…' com cidade = equipe). Pedido do Luiz em 10/12/2026.
--
-- Click: o painel "CMV e MB" tem a venda por vendedor (só pelo nome). O robô guarda a parte de cada vendedor do tele, sem
-- o e-commerce (que fica na filial, como nas Vendas; proporção do Trier), por dia × loja (click_tele_dia) e por mês × loja × linha (click_tele_linhas_mes), de setembro/2026 em diante (desde quando
-- as Vendas separam o tele). As funções da tela tiram essa parte da loja e mostram a central como uma loja à parte, com
-- um número só do portal (901 Criciúma, 902 Lages, 903 Concórdia). O aproveitamento (Painel de Bordo) não tem vendedor:
-- fica na loja e a central sai sem ele.
-- CRM: o Bunker traz o código do vendedor; a linha do vendedor do tele passa para a central.
-- A central só aparece para quem vê a rede (administrador, financeiro, contador) ou para o coordenador da regional dela;
-- o gerente vê a loja dele sem o tele, como nas Vendas.

-- ---------- Click ----------

create table if not exists public.click_tele_dia (
  data date not null,
  filial integer not null,
  branch_id uuid references public.branches(id),
  vendedor_codigo integer not null,
  vendedor_nome text not null,
  central_filial integer not null,
  central_id uuid not null references public.branches(id),
  venda numeric(14,2) not null default 0,
  margem numeric(14,2) not null default 0,
  desconto numeric(14,2) not null default 0,
  clientes integer not null default 0,
  itens numeric(14,3) not null default 0,
  coletado_em timestamptz not null default now(),
  primary key (data, filial, vendedor_codigo)
);
create index if not exists click_tele_dia_central on public.click_tele_dia (central_filial, data);

create table if not exists public.click_tele_linhas_mes (
  mes date not null,
  filial integer not null,
  branch_id uuid references public.branches(id),
  linha text not null,
  central_filial integer not null,
  central_id uuid not null references public.branches(id),
  venda numeric(14,2) not null default 0,
  margem numeric(14,2) not null default 0,
  desconto numeric(14,2) not null default 0,
  itens numeric(14,3) not null default 0,
  coletado_em timestamptz not null default now(),
  primary key (mes, filial, linha, central_filial)
);

-- meses já lidos (um mês sem venda do tele também conta como lido)
create table if not exists public.click_tele_meses (
  mes date primary key,
  dias integer not null default 0,
  linhas integer not null default 0,
  sem_nome text[] not null default '{}',
  coletado_em timestamptz not null default now()
);

alter table public.click_tele_dia enable row level security;
alter table public.click_tele_linhas_mes enable row level security;
alter table public.click_tele_meses enable row level security;

create policy clickt_sel on public.click_tele_dia for select to authenticated using (
  (select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador'))
  or branch_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or central_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
);
create policy clicktl_sel on public.click_tele_linhas_mes for select to authenticated using (
  (select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador'))
  or branch_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or central_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
);
create policy clicktm_sel on public.click_tele_meses for select to authenticated using ((select private.sou_admin()));

revoke insert, update, delete on public.click_tele_dia, public.click_tele_linhas_mes, public.click_tele_meses from anon, authenticated;

/** Grava o tele de um mês (troca o mês inteiro). Só o robô (service_role). */
create or replace function public.click_gravar_tele(p_mes date, p_dias jsonb, p_linhas jsonb, p_sem_nome text[] default '{}')
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_ini date := date_trunc('month', p_mes)::date;
  v_fim date := (date_trunc('month', p_mes) + interval '1 month')::date;
  v_qtd integer := 0;
  v_lin integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Só o robô do Click grava os indicadores.' using errcode = 'P0001';
  end if;
  delete from public.click_tele_dia where data >= v_ini and data < v_fim;
  insert into public.click_tele_dia (data, filial, branch_id, vendedor_codigo, vendedor_nome, central_filial, central_id, venda, margem, desconto, clientes, itens)
  select d.data, d.filial, (select b.id from public.branches b where b.codigo = 'F' || lpad(d.filial::text, 3, '0') limit 1),
         d.vendedor_codigo, max(d.vendedor_nome), d.central_filial, (select b.id from public.branches b where b.codigo = d.central_codigo limit 1),
         sum(coalesce(d.venda, 0)), sum(coalesce(d.margem, 0)), sum(coalesce(d.desconto, 0)), sum(coalesce(d.clientes, 0)), sum(coalesce(d.itens, 0))
    from jsonb_to_recordset(coalesce(p_dias, '[]'::jsonb)) as d(data date, filial integer, vendedor_codigo integer, vendedor_nome text, central_filial integer, central_codigo text,
                                                              venda numeric, margem numeric, desconto numeric, clientes integer, itens numeric)
   where d.data >= v_ini and d.data < v_fim
   group by d.data, d.filial, d.vendedor_codigo, d.central_filial, d.central_codigo;
  get diagnostics v_qtd = row_count;
  delete from public.click_tele_linhas_mes where mes = v_ini;
  insert into public.click_tele_linhas_mes (mes, filial, branch_id, linha, central_filial, central_id, venda, margem, desconto, itens)
  select v_ini, l.filial, (select b.id from public.branches b where b.codigo = 'F' || lpad(l.filial::text, 3, '0') limit 1),
         coalesce(nullif(trim(l.linha), ''), '(sem linha)'), l.central_filial, (select b.id from public.branches b where b.codigo = l.central_codigo limit 1),
         sum(coalesce(l.venda, 0)), sum(coalesce(l.margem, 0)), sum(coalesce(l.desconto, 0)), sum(coalesce(l.itens, 0))
    from jsonb_to_recordset(coalesce(p_linhas, '[]'::jsonb)) as l(filial integer, linha text, central_filial integer, central_codigo text, venda numeric, margem numeric, desconto numeric, itens numeric)
   group by l.filial, coalesce(nullif(trim(l.linha), ''), '(sem linha)'), l.central_filial, l.central_codigo;
  get diagnostics v_lin = row_count;
  insert into public.click_tele_meses (mes, dias, linhas, sem_nome, coletado_em) values (v_ini, v_qtd, v_lin, coalesce(p_sem_nome, '{}'), now())
  on conflict (mes) do update set dias = excluded.dias, linhas = excluded.linhas, sem_nome = excluded.sem_nome, coletado_em = excluded.coletado_em;
  return v_qtd;
end;
$$;
revoke all on function public.click_gravar_tele(date, jsonb, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.click_gravar_tele(date, jsonb, jsonb, text[]) to service_role;

/** Venda do período por loja, sem o tele, mais uma linha por central do tele (para quem a vê). */
create or replace function public.click_vendas_periodo(p_de date, p_ate date)
returns table(filial integer, branch_id uuid, venda numeric, margem numeric, desconto numeric, clientes bigint, itens numeric, aprov_num numeric, aprov_clientes bigint, dias bigint, ultimo_dia date)
language sql
stable
set search_path to 'public'
as $$
  with base as (
    select v.filial, max(v.branch_id::text)::uuid branch_id, sum(v.venda) venda, sum(v.margem) margem, sum(v.desconto) desconto, sum(v.clientes) clientes, sum(v.itens) itens,
           sum(v.aprov_num) aprov_num, sum(case when v.aprov_num is not null then v.clientes else 0 end) aprov_clientes, count(distinct v.data) dias, max(v.data) ultimo_dia
      from public.click_vendas_dia v
     where v.data between p_de and p_ate
     group by v.filial
  ), tele as (
    select t.* from public.click_tele_dia t where t.data between p_de and p_ate
  ), menos as (
    select t.filial, sum(t.venda) venda, sum(t.margem) margem, sum(t.desconto) desconto, sum(t.clientes) clientes, sum(t.itens) itens
      from tele t group by t.filial
  )
  select b.filial, b.branch_id, b.venda - coalesce(m.venda, 0), b.margem - coalesce(m.margem, 0), b.desconto - coalesce(m.desconto, 0),
         (b.clientes - coalesce(m.clientes, 0))::bigint, b.itens - coalesce(m.itens, 0), b.aprov_num, b.aprov_clientes::bigint, b.dias, b.ultimo_dia
    from base b
    left join menos m on m.filial = b.filial
  union all
  select t.central_filial, max(t.central_id::text)::uuid, sum(t.venda), sum(t.margem), sum(t.desconto), sum(t.clientes)::bigint, sum(t.itens),
         null::numeric, 0::bigint, count(distinct t.data), max(t.data)
    from tele t
   where (select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador'))
      or t.central_id = any ((select private.filiais_da_coordenacao())::uuid[])
   group by t.central_filial
$$;

/** Mês a mês: a rede (o que a pessoa vê), uma loja (sem o tele) ou uma central do tele (901, 902, 903). */
create or replace function public.click_vendas_serie(p_de date, p_ate date, p_filial integer default null)
returns table(mes date, venda numeric, margem numeric, desconto numeric, clientes bigint, itens numeric, aprov_num numeric, aprov_clientes bigint, ultimo_dia date)
language sql
stable
set search_path to 'public'
as $$
  with partes as (
    select date_trunc('month', v.data)::date mes, v.venda, v.margem, v.desconto, v.clientes::numeric clientes, v.itens, v.aprov_num,
           case when v.aprov_num is not null then v.clientes else 0 end aprov_clientes, v.data
      from public.click_vendas_dia v
     where v.data between p_de and p_ate and (p_filial is null or v.filial = p_filial)
    union all
    -- o tele sai da loja onde foi lançado (só das lojas que a pessoa vê)
    select date_trunc('month', t.data)::date, -t.venda, -t.margem, -t.desconto, -t.clientes, -t.itens, null, 0, null
      from public.click_tele_dia t
     where t.data between p_de and p_ate and (p_filial is null or t.filial = p_filial)
       and exists (select 1 from public.click_vendas_dia v2 where v2.data = t.data and v2.filial = t.filial)
    union all
    -- e entra na central (para quem a vê)
    select date_trunc('month', t.data)::date, t.venda, t.margem, t.desconto, t.clientes, t.itens, null, 0, t.data
      from public.click_tele_dia t
     where t.data between p_de and p_ate and (p_filial is null or t.central_filial = p_filial)
       and ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador'))
            or t.central_id = any ((select private.filiais_da_coordenacao())::uuid[]))
  )
  select p.mes, sum(p.venda), sum(p.margem), sum(p.desconto), sum(p.clientes)::bigint, sum(p.itens), sum(p.aprov_num), sum(p.aprov_clientes)::bigint, max(p.data)
    from partes p
   group by p.mes
   order by p.mes
$$;

/** Mix por linha do mês: a rede, uma loja (sem o tele) ou uma central do tele. */
create or replace function public.click_linhas(p_mes date, p_filial integer default null)
returns table(linha text, venda numeric, margem numeric, desconto numeric, itens numeric)
language sql
stable
set search_path to 'public'
as $$
  with partes as (
    select l.linha, l.venda, l.margem, l.desconto, l.itens
      from public.click_linhas_mes l
     where l.mes = date_trunc('month', p_mes)::date and (p_filial is null or l.filial = p_filial)
    union all
    select t.linha, -t.venda, -t.margem, -t.desconto, -t.itens
      from public.click_tele_linhas_mes t
     where t.mes = date_trunc('month', p_mes)::date and (p_filial is null or t.filial = p_filial)
       and exists (select 1 from public.click_linhas_mes l2 where l2.mes = t.mes and l2.filial = t.filial and l2.linha = t.linha)
    union all
    select t.linha, t.venda, t.margem, t.desconto, t.itens
      from public.click_tele_linhas_mes t
     where t.mes = date_trunc('month', p_mes)::date and (p_filial is null or t.central_filial = p_filial)
       and ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador'))
            or t.central_id = any ((select private.filiais_da_coordenacao())::uuid[]))
  )
  select p.linha, sum(p.venda), sum(p.margem), sum(p.desconto), sum(p.itens)
    from partes p
   group by p.linha
$$;

-- ---------- CRM ----------

/** Central do tele de cada vendedor da equipe (lida também por quem não lê a equipe, para tirar o tele da loja). */
create or replace function private.tele_central_por_vendedor()
returns table(vendedor_codigo text, central_codigo text, central_id uuid)
language sql
stable
security definer
set search_path to ''
as $$
  select t.vendedor_codigo::text, c.codigo, c.id
    from public.vendas_televendas_vendedores t
    join lateral (
      select b.id, b.codigo from public.branches b where b.codigo like 'TLV-%' and b.cidade = t.equipe and b.ativo order by b.codigo limit 1
    ) c on true
$$;
revoke all on function private.tele_central_por_vendedor() from public, anon;
grant execute on function private.tele_central_por_vendedor() to authenticated;

/** CRM do período por loja × vendedor; o vendedor do tele vai para a central dele (para quem a vê). */
create or replace function public.crm_fidelizacao_resumo(p_de date, p_ate date)
returns table(filial_codigo text, branch_id uuid, vendedor_codigo text, vendedor_nome text, dias bigint, qtd_vendas bigint, qtd_avulsas bigint, qtd_fidelizadas bigint, valor_vendas numeric, valor_fidelizado numeric, qtd_funcionario bigint, qtd_inativo bigint, valor_resgate numeric, valor_credito_gerado numeric)
language sql
stable
set search_path to 'public'
as $$
  select coalesce(e.central_codigo, c.filial_codigo), max(coalesce(e.central_id, c.branch_id)::text)::uuid, c.vendedor_codigo,
         (array_agg(c.vendedor_nome order by c.data desc))[1],
         count(distinct c.data),
         sum(c.qtd_vendas), sum(c.qtd_avulsas), sum(c.qtd_fidelizadas), sum(c.valor_vendas), sum(c.valor_fidelizado),
         sum(c.qtd_funcionario), sum(c.qtd_inativo), sum(c.valor_resgate), sum(c.valor_credito_gerado)
    from public.crm_fidelizacao_dia c
    left join private.tele_central_por_vendedor() e on e.vendedor_codigo = c.vendedor_codigo
   where c.data between p_de and p_ate
     and (e.central_id is null or (select private.sou_admin()) or (select private.tem_papel('financeiro'))
          or e.central_id = any ((select private.filiais_da_coordenacao())::uuid[]))
   group by coalesce(e.central_codigo, c.filial_codigo), c.vendedor_codigo, case when c.vendedor_codigo is null then c.vendedor_bunker end
$$;
