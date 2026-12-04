-- Produtos do Click (pedido do Luiz em 04/12/2026: "faz os 6 em ordem", 1º = a lista de produtos dos Indicadores, como
-- a da NGV). Duas fotos, gravadas só pelo robô do Click (service_role):
--   click_produtos      a foto mais recente do estoque por loja × produto (painel Excesso): estoque, demanda de 30 dias,
--                       falta (perda), excesso, dias parado, última venda/entrada, pendência, comprador. Serve às listas
--                       (em falta, parados, excesso) e à Agenda de compras (o pedido sugerido sai daqui).
--                       zerado_visto_em = a primeira foto em que o produto apareceu zerado (antes de 04/12/2026 não há
--                       como saber; o portal não guardava).
--   click_produtos_mes  a venda e a margem do mês por produto (painel CMV e MB): a rede inteira (filial 0) e, por loja,
--                       os 200 mais vendidos + os de margem negativa ou de custo suspeito (margem acima de 90%).
--   click_produtos_status  o que o robô já trouxe de cada loja (para continuar de onde parou).
-- Só cria coisas novas.

create table if not exists public.click_produtos (
  filial integer not null,
  cdprod text not null,
  branch_id uuid references public.branches (id) on delete set null,
  ean text,
  descricao text not null default '',
  fabricante text not null default '',
  linha text not null default '',
  curva text not null default '',
  comprador text not null default '',
  qtd numeric(14,2) not null default 0,          -- unidades em estoque
  estoque numeric(14,2) not null default 0,      -- estoque R$ (custo)
  demanda_un numeric(14,3) not null default 0,   -- venda média de 30 dias, em unidades (MediaF)
  demanda numeric(14,2) not null default 0,      -- venda média de 30 dias, R$ a custo
  perda numeric(14,2) not null default 0,        -- venda que não aconteceu por falta, R$
  excesso numeric(14,2) not null default 0,      -- excesso da loja, R$
  qtd_excesso numeric(14,2) not null default 0,
  pendente numeric(14,2) not null default 0,     -- pedido pendente da loja (unidades)
  qtd_seguranca numeric(14,2),
  qtd_maxima numeric(14,2),
  dias_parado integer,
  ult_venda date,
  ult_entrada date,
  zerado_visto_em date,
  data_foto date not null,
  atualizado_em timestamptz not null default now(),
  primary key (filial, cdprod)
);
create index if not exists click_produtos_branch_idx on public.click_produtos (branch_id);
create index if not exists click_produtos_fabricante_idx on public.click_produtos (fabricante);
create index if not exists click_produtos_falta_idx on public.click_produtos (perda desc) where qtd <= 0 and demanda_un > 0;
create index if not exists click_produtos_parado_idx on public.click_produtos (estoque desc) where qtd > 0 and dias_parado > 90;
create index if not exists click_produtos_excesso_idx on public.click_produtos (excesso desc) where excesso > 0;

create table if not exists public.click_produtos_mes (
  mes date not null check (extract(day from mes) = 1),
  filial integer not null,                        -- 0 = a rede inteira
  cdprod text not null,
  branch_id uuid references public.branches (id) on delete set null,
  descricao text not null default '',
  fabricante text not null default '',
  linha text not null default '',
  venda numeric(14,2) not null default 0,
  margem numeric(14,2) not null default 0,
  itens numeric(14,2) not null default 0,
  custo_un numeric(14,4),
  primary key (mes, filial, cdprod)
);
create index if not exists click_produtos_mes_venda_idx on public.click_produtos_mes (mes, filial, venda desc);
create index if not exists click_produtos_mes_branch_idx on public.click_produtos_mes (branch_id);

create table if not exists public.click_produtos_status (
  filial integer primary key,
  branch_id uuid references public.branches (id) on delete set null,
  data_foto date,
  linhas integer not null default 0,
  mes date,
  linhas_mes integer not null default 0,
  atualizado_em timestamptz not null default now()
);

alter table public.click_produtos enable row level security;
alter table public.click_produtos_mes enable row level security;
alter table public.click_produtos_status enable row level security;
revoke all on public.click_produtos, public.click_produtos_mes, public.click_produtos_status from anon;

-- quem vê: como as outras tabelas do Click (administrador, financeiro, coordenador e contador tudo; gerente só a loja
-- dele) + compras (a Agenda de compras lê a foto; o diretor de compras entra pelas telas marcadas, só leitura)
create policy clickp_sel on public.click_produtos for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador', 'contador', 'compras'))
         or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[])));
create policy clickpm_sel on public.click_produtos_mes for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador', 'contador', 'compras'))
         or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[])));
create policy clickps_sel on public.click_produtos_status for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador', 'contador', 'compras', 'gerente')));

-- grava um pedaço da foto de uma loja (o robô manda em blocos): atualiza o que veio e guarda desde quando está zerado
create or replace function public.click_gravar_produtos(p_filial integer, p_data date, p_linhas jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_branch uuid := (select b.id from public.branches b where b.codigo = 'F' || lpad(p_filial::text, 3, '0') limit 1);
  v_qtd integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Só o robô do Click grava os produtos.' using errcode = 'P0001';
  end if;
  insert into public.click_produtos as cp (filial, cdprod, branch_id, ean, descricao, fabricante, linha, curva, comprador, qtd, estoque,
                                           demanda_un, demanda, perda, excesso, qtd_excesso, pendente, qtd_seguranca, qtd_maxima,
                                           dias_parado, ult_venda, ult_entrada, zerado_visto_em, data_foto, atualizado_em)
  select p_filial, trim(l.cdprod), v_branch, nullif(trim(l.ean), ''), coalesce(trim(l.descricao), ''), coalesce(trim(l.fabricante), ''),
         coalesce(trim(l.linha), ''), coalesce(trim(l.curva), ''), coalesce(trim(l.comprador), ''), coalesce(l.qtd, 0), coalesce(l.estoque, 0),
         coalesce(l.demanda_un, 0), coalesce(l.demanda, 0), coalesce(l.perda, 0), coalesce(l.excesso, 0), coalesce(l.qtd_excesso, 0),
         coalesce(l.pendente, 0), l.qtd_seguranca, l.qtd_maxima, l.dias_parado, l.ult_venda, l.ult_entrada,
         case when coalesce(l.qtd, 0) <= 0 then p_data end, p_data, now()
    from jsonb_to_recordset(p_linhas) as l(cdprod text, ean text, descricao text, fabricante text, linha text, curva text, comprador text,
                                           qtd numeric, estoque numeric, demanda_un numeric, demanda numeric, perda numeric, excesso numeric,
                                           qtd_excesso numeric, pendente numeric, qtd_seguranca numeric, qtd_maxima numeric, dias_parado integer,
                                           ult_venda date, ult_entrada date)
   where nullif(trim(l.cdprod), '') is not null
  on conflict (filial, cdprod) do update
     set branch_id = excluded.branch_id, ean = excluded.ean, descricao = excluded.descricao, fabricante = excluded.fabricante,
         linha = excluded.linha, curva = excluded.curva, comprador = excluded.comprador, qtd = excluded.qtd, estoque = excluded.estoque,
         demanda_un = excluded.demanda_un, demanda = excluded.demanda, perda = excluded.perda, excesso = excluded.excesso,
         qtd_excesso = excluded.qtd_excesso, pendente = excluded.pendente, qtd_seguranca = excluded.qtd_seguranca,
         qtd_maxima = excluded.qtd_maxima, dias_parado = excluded.dias_parado, ult_venda = excluded.ult_venda,
         ult_entrada = excluded.ult_entrada,
         -- com estoque: limpa; já estava zerado: mantém a data; acabou de zerar: a data desta foto
         zerado_visto_em = case when excluded.qtd > 0 then null
                                when cp.qtd <= 0 and cp.zerado_visto_em is not null then least(cp.zerado_visto_em, excluded.data_foto)
                                else excluded.data_foto end,
         data_foto = excluded.data_foto, atualizado_em = now();
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;
revoke all on function public.click_gravar_produtos(integer, date, jsonb) from public, anon, authenticated;
grant execute on function public.click_gravar_produtos(integer, date, jsonb) to service_role;

-- fecha a foto de uma loja: tira o que não veio nesta foto e anota a loja como pronta
create or replace function public.click_fechar_produtos(p_filial integer, p_data date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_apagados integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Só o robô do Click grava os produtos.' using errcode = 'P0001';
  end if;
  delete from public.click_produtos where filial = p_filial and data_foto < p_data;
  get diagnostics v_apagados = row_count;
  insert into public.click_produtos_status (filial, branch_id, data_foto, linhas, atualizado_em)
  values (p_filial, (select b.id from public.branches b where b.codigo = 'F' || lpad(p_filial::text, 3, '0') limit 1), p_data,
          (select count(*) from public.click_produtos where filial = p_filial), now())
  on conflict (filial) do update set branch_id = excluded.branch_id, data_foto = excluded.data_foto, linhas = excluded.linhas, atualizado_em = now();
  return v_apagados;
end;
$$;
revoke all on function public.click_fechar_produtos(integer, date) from public, anon, authenticated;
grant execute on function public.click_fechar_produtos(integer, date) to service_role;

-- grava a venda do mês por produto de uma loja (ou da rede, filial 0): troca o mês da loja inteiro; guarda 3 meses
create or replace function public.click_gravar_produtos_mes(p_mes date, p_filial integer, p_linhas jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mes date := date_trunc('month', p_mes)::date;
  v_branch uuid := case when p_filial = 0 then null else (select b.id from public.branches b where b.codigo = 'F' || lpad(p_filial::text, 3, '0') limit 1) end;
  v_qtd integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Só o robô do Click grava os produtos.' using errcode = 'P0001';
  end if;
  delete from public.click_produtos_mes where mes = v_mes and filial = p_filial;
  insert into public.click_produtos_mes (mes, filial, cdprod, branch_id, descricao, fabricante, linha, venda, margem, itens, custo_un)
  select v_mes, p_filial, trim(l.cdprod), v_branch, coalesce(trim(max(l.descricao)), ''), coalesce(trim(max(l.fabricante)), ''), coalesce(trim(max(l.linha)), ''),
         sum(coalesce(l.venda, 0)), sum(coalesce(l.margem, 0)), sum(coalesce(l.itens, 0)), max(l.custo_un)
    from jsonb_to_recordset(p_linhas) as l(cdprod text, descricao text, fabricante text, linha text, venda numeric, margem numeric, itens numeric, custo_un numeric)
   where nullif(trim(l.cdprod), '') is not null
   group by trim(l.cdprod);
  get diagnostics v_qtd = row_count;
  delete from public.click_produtos_mes where mes < (v_mes - interval '2 months')::date;
  if p_filial <> 0 then
    insert into public.click_produtos_status (filial, branch_id, mes, linhas_mes, atualizado_em)
    values (p_filial, v_branch, v_mes, v_qtd, now())
    on conflict (filial) do update set mes = excluded.mes, linhas_mes = excluded.linhas_mes, atualizado_em = now();
  end if;
  return v_qtd;
end;
$$;
revoke all on function public.click_gravar_produtos_mes(date, integer, jsonb) from public, anon, authenticated;
grant execute on function public.click_gravar_produtos_mes(date, integer, jsonb) to service_role;

-- quantos produtos em cada lista (o resumo da tela de Indicadores e as abas da tela de produtos), de uma loja ou de todas
create or replace function public.click_produtos_contagem(p_filial integer default null, p_mes date default null, p_dias_parado integer default 180)
returns table (falta bigint, parados bigint, excesso bigint, margem bigint, vendidos bigint, perda numeric, estoque_parado numeric, valor_excesso numeric, data_foto date)
language sql
stable
security invoker
set search_path = public
as $$
  select
    (select count(*) from public.click_produtos p where (p_filial is null or p.filial = p_filial) and p.qtd <= 0 and p.demanda_un > 0),
    (select count(*) from public.click_produtos p where (p_filial is null or p.filial = p_filial) and p.qtd > 0 and p.dias_parado > p_dias_parado),
    (select count(*) from public.click_produtos p where (p_filial is null or p.filial = p_filial) and p.excesso > 0),
    (select count(*) from public.click_produtos_mes m where m.mes = p_mes and m.filial = coalesce(p_filial, 0)
       and (m.margem < 0 or (m.venda > 0 and m.margem > m.venda * 0.9))),
    (select count(*) from public.click_produtos_mes m where m.mes = p_mes and m.filial = coalesce(p_filial, 0) and m.venda > 0),
    (select coalesce(sum(p.perda), 0) from public.click_produtos p where (p_filial is null or p.filial = p_filial) and p.qtd <= 0 and p.demanda_un > 0),
    (select coalesce(sum(p.estoque), 0) from public.click_produtos p where (p_filial is null or p.filial = p_filial) and p.qtd > 0 and p.dias_parado > p_dias_parado),
    (select coalesce(sum(p.excesso), 0) from public.click_produtos p where (p_filial is null or p.filial = p_filial) and p.excesso > 0),
    (select max(p.data_foto) from public.click_produtos p where (p_filial is null or p.filial = p_filial));
$$;
grant execute on function public.click_produtos_contagem(integer, date, integer) to authenticated;
