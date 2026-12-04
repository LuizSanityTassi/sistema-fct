-- Indicadores do Click (Click Solutions BI / MySeer), pedido do Luiz em 04/12/2026: a mesma tela "Indicadores" que a
-- NGV montou (venda, margem, clientes, mix por linha e estoque, mês a mês, direto do Click). O robô entra no Click com o
-- usuário cadastrado em Configurações → Integrações, consulta a API de análise do Click e grava aqui só SOMAS (nada de
-- cliente, nada de produto); as razões (ticket, margem %, desconto %, cobertura…) a tela calcula sempre soma ÷ soma.
-- Conferido em 04/12/2026: venda e clientes do Click = venda e atendimentos do Trier no portal (ex.: F019 nov/2026
-- R$ 654.387,72 e 10.162 nos dois).
-- Só cria coisas novas. As tabelas são um espelho do Click: cada busca substitui o mesmo dia / mês / foto.

-- venda por loja e dia (painel "CMV e MB" do Click; o aproveitamento vem do "Painel de Bordo")
create table if not exists public.click_vendas_dia (
  data date not null,
  filial integer not null,                      -- número da filial no Click (= Trier): 19 = F019
  branch_id uuid references public.branches(id),
  venda numeric(14,2) not null default 0,       -- venda líquida
  margem numeric(14,2) not null default 0,      -- margem bruta R$ (venda − CMV)
  desconto numeric(14,2) not null default 0,    -- desconto sobre o PMC (PMC − venda líquida)
  clientes integer not null default 0,          -- cupons
  itens numeric(14,2) not null default 0,
  aprov_num numeric(14,4),                      -- % aproveitamento do Click × clientes (para somar e dividir)
  coletado_em timestamptz not null default now(),
  primary key (data, filial)
);
create index if not exists click_vendas_dia_branch on public.click_vendas_dia (branch_id, data);

-- mix por linha (genéricos, referências, perfumaria…), por loja e mês
create table if not exists public.click_linhas_mes (
  mes date not null,                            -- 1º dia do mês
  filial integer not null,
  branch_id uuid references public.branches(id),
  linha text not null,
  venda numeric(14,2) not null default 0,
  margem numeric(14,2) not null default 0,
  desconto numeric(14,2) not null default 0,
  itens numeric(14,2) not null default 0,
  coletado_em timestamptz not null default now(),
  primary key (mes, filial, linha)
);

-- a foto mais recente do estoque (painel "Excesso" do Click), por loja × linha × curva × tempo parado
create table if not exists public.click_estoque (
  filial integer not null,
  branch_id uuid references public.branches(id),
  linha text not null default '',
  curva text not null default '',
  faixa_parado text not null default '',
  estoque numeric(16,2) not null default 0,     -- estoque R$ (custo)
  demanda numeric(16,2) not null default 0,     -- MediaF R$: a venda média de 30 dias, a custo
  perda numeric(16,2) not null default 0,       -- falta em R$ (o que deixa de vender por não ter)
  excesso numeric(16,2) not null default 0,     -- excesso R$
  qtd numeric(16,2) not null default 0,         -- unidades em estoque
  data_foto date not null,
  coletado_em timestamptz not null default now(),
  primary key (filial, linha, curva, faixa_parado)
);

-- resumo da última foto de cada mês, por loja (para ver o estoque mês a mês daqui para frente)
create table if not exists public.click_estoque_mes (
  mes date not null,
  filial integer not null,
  branch_id uuid references public.branches(id),
  estoque numeric(16,2) not null default 0,
  demanda numeric(16,2) not null default 0,
  perda numeric(16,2) not null default 0,
  excesso numeric(16,2) not null default 0,
  data_foto date not null,
  primary key (mes, filial)
);

-- cada rodada do robô (quando, o que trouxe, o erro)
create table if not exists public.click_coletas (
  id uuid primary key default gen_random_uuid(),
  iniciado_em timestamptz not null default now(),
  terminado_em timestamptz,
  ok boolean,
  mensagem text,
  resumo jsonb not null default '{}'::jsonb,
  carga_click timestamptz                        -- "última carga" que o Click informa
);

alter table public.click_vendas_dia enable row level security;
alter table public.click_linhas_mes enable row level security;
alter table public.click_estoque enable row level security;
alter table public.click_estoque_mes enable row level security;
alter table public.click_coletas enable row level security;
revoke all on public.click_vendas_dia, public.click_linhas_mes, public.click_estoque, public.click_estoque_mes, public.click_coletas from anon;

-- quem vê: como as vendas do Trier (administrador, financeiro e coordenador tudo; gerente só a loja dele) e o contador.
-- Só o robô grava (service_role).
create policy clickv_sel on public.click_vendas_dia for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador', 'contador'))
         or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[])));
create policy clickl_sel on public.click_linhas_mes for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador', 'contador'))
         or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[])));
create policy clicke_sel on public.click_estoque for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador', 'contador'))
         or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[])));
create policy clickem_sel on public.click_estoque_mes for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador', 'contador'))
         or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[])));
create policy clickc_sel on public.click_coletas for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'contador', 'coordenador', 'gerente')));

-- grava um mês de uma vez (o robô): troca os dias do mês e as linhas do mês pelo que veio agora
create or replace function public.click_gravar_mes(p_mes date, p_dias jsonb, p_linhas jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ini date := date_trunc('month', p_mes)::date;
  v_fim date := (date_trunc('month', p_mes) + interval '1 month')::date;
  v_qtd integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Só o robô do Click grava os indicadores.' using errcode = 'P0001';
  end if;
  if p_dias is not null then
    delete from public.click_vendas_dia where data >= v_ini and data < v_fim;
    insert into public.click_vendas_dia (data, filial, branch_id, venda, margem, desconto, clientes, itens, aprov_num)
    select d.data, d.filial, (select b.id from public.branches b where b.codigo = 'F' || lpad(d.filial::text, 3, '0') limit 1),
           coalesce(d.venda, 0), coalesce(d.margem, 0), coalesce(d.desconto, 0), coalesce(d.clientes, 0), coalesce(d.itens, 0), d.aprov_num
      from jsonb_to_recordset(p_dias) as d(data date, filial integer, venda numeric, margem numeric, desconto numeric, clientes integer, itens numeric, aprov_num numeric)
     where d.data >= v_ini and d.data < v_fim;
    get diagnostics v_qtd = row_count;
  end if;
  if p_linhas is not null then
    delete from public.click_linhas_mes where mes = v_ini;
    insert into public.click_linhas_mes (mes, filial, branch_id, linha, venda, margem, desconto, itens)
    select v_ini, l.filial, (select b.id from public.branches b where b.codigo = 'F' || lpad(l.filial::text, 3, '0') limit 1),
           coalesce(nullif(trim(l.linha), ''), '(sem linha)'), sum(coalesce(l.venda, 0)), sum(coalesce(l.margem, 0)), sum(coalesce(l.desconto, 0)), sum(coalesce(l.itens, 0))
      from jsonb_to_recordset(p_linhas) as l(filial integer, linha text, venda numeric, margem numeric, desconto numeric, itens numeric)
     group by l.filial, coalesce(nullif(trim(l.linha), ''), '(sem linha)');
  end if;
  return v_qtd;
end;
$$;
revoke all on function public.click_gravar_mes(date, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.click_gravar_mes(date, jsonb, jsonb) to service_role;

-- grava a foto do estoque: troca a foto inteira e guarda o resumo do mês da foto
create or replace function public.click_gravar_estoque(p_data date, p_linhas jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qtd integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Só o robô do Click grava o estoque.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) = 0 then
    raise exception 'Foto do estoque vazia.';
  end if;
  delete from public.click_estoque where true;
  insert into public.click_estoque (filial, branch_id, linha, curva, faixa_parado, estoque, demanda, perda, excesso, qtd, data_foto)
  select e.filial, (select b.id from public.branches b where b.codigo = 'F' || lpad(e.filial::text, 3, '0') limit 1),
         coalesce(trim(e.linha), ''), coalesce(trim(e.curva), ''), coalesce(trim(e.faixa_parado), ''),
         sum(coalesce(e.estoque, 0)), sum(coalesce(e.demanda, 0)), sum(coalesce(e.perda, 0)), sum(coalesce(e.excesso, 0)), sum(coalesce(e.qtd, 0)), p_data
    from jsonb_to_recordset(p_linhas) as e(filial integer, linha text, curva text, faixa_parado text, estoque numeric, demanda numeric, perda numeric, excesso numeric, qtd numeric)
   group by e.filial, coalesce(trim(e.linha), ''), coalesce(trim(e.curva), ''), coalesce(trim(e.faixa_parado), '');
  get diagnostics v_qtd = row_count;
  insert into public.click_estoque_mes (mes, filial, branch_id, estoque, demanda, perda, excesso, data_foto)
  select date_trunc('month', p_data)::date, filial, max(branch_id::text)::uuid, sum(estoque), sum(demanda), sum(perda), sum(excesso), p_data
    from public.click_estoque group by filial
  on conflict (mes, filial) do update
    set estoque = excluded.estoque, demanda = excluded.demanda, perda = excluded.perda, excesso = excluded.excesso, data_foto = excluded.data_foto, branch_id = excluded.branch_id
    where public.click_estoque_mes.data_foto <= excluded.data_foto;
  return v_qtd;
end;
$$;
revoke all on function public.click_gravar_estoque(date, jsonb) from public, anon, authenticated;
grant execute on function public.click_gravar_estoque(date, jsonb) to service_role;
