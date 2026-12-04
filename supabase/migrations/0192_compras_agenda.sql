-- Agenda de compras (pedido do Luiz em 04/12/2026, item 2 de "faz os 6 em ordem", ideia da NGV): quando comprar de cada
-- fabricante e quanto. Cada agenda junta um ou mais fabricantes do Click (o nome como vem no Click) e diz os dias da
-- semana de compra, de quantas em quantas semanas, o prazo de entrega, os dias de segurança, o pedido mínimo e o
-- comprador. O pedido sugerido sai da foto do Click (click_produtos), loja × produto:
--   venda média do dia (demanda de 30 dias ÷ 30) × (dias até a compra seguinte + entrega + segurança) − estoque − pendente
-- O histórico (comprei / pulei / adiei) diz a última compra e daí a próxima (atrasada, hoje, próximos dias).
-- Quem vê e quem mexe: como as outras tabelas de Compras (administrador, compras e o diretor de compras com "pode
-- editar" em Compras → Importar; o diretor sem isso só consulta). Só cria coisas novas.

create table if not exists public.cmp_agenda (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) between 1 and 120),
  fabricantes text[] not null check (cardinality(fabricantes) between 1 and 30),
  dias_semana smallint[] not null check (cardinality(dias_semana) between 1 and 7 and dias_semana <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  a_cada_semanas smallint not null default 1 check (a_cada_semanas between 1 and 8),
  entrega_dias smallint not null default 2 check (entrega_dias between 0 and 60),
  seguranca_dias smallint not null default 3 check (seguranca_dias between 0 and 60),
  pedido_minimo numeric(14,2) not null default 0 check (pedido_minimo >= 0),
  comprador text not null default '',
  observacao text not null default '',
  ativo boolean not null default true,
  inicio date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  criado_por uuid references public.profiles (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists cmp_agenda_nome_uq on public.cmp_agenda (upper(trim(nome)));
create index if not exists cmp_agenda_fabricantes_idx on public.cmp_agenda using gin (fabricantes);

create table if not exists public.cmp_agenda_registros (
  id uuid primary key default gen_random_uuid(),
  agenda_id uuid not null references public.cmp_agenda (id) on delete cascade,
  data date not null,                 -- o dia da compra (comprei/pulei) ou o dia que estava previsto (adiei)
  acao text not null check (acao in ('comprei', 'pulei', 'adiei')),
  nova_data date,                     -- adiei: para quando
  valor numeric(14,2) check (valor is null or valor >= 0),   -- comprei: quanto (opcional)
  observacao text not null default '',
  user_id uuid references public.profiles (id) on delete set null,
  criado_em timestamptz not null default now(),
  check ((acao = 'adiei') = (nova_data is not null)),
  check (nova_data is null or nova_data > data)
);
create index if not exists cmp_agenda_registros_agenda_idx on public.cmp_agenda_registros (agenda_id, criado_em desc);
create index if not exists cmp_agenda_registros_user_idx on public.cmp_agenda_registros (user_id);
create index if not exists cmp_agenda_criado_por_idx on public.cmp_agenda (criado_por);

alter table public.cmp_agenda enable row level security;
alter table public.cmp_agenda_registros enable row level security;
revoke all on public.cmp_agenda, public.cmp_agenda_registros from anon;

create policy cmp_agenda_sel on public.cmp_agenda for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('compras')) or (select private.pode_escrever_compras()));
create policy cmp_agenda_ins on public.cmp_agenda for insert to authenticated with check ((select private.pode_escrever_compras()));
create policy cmp_agenda_upd on public.cmp_agenda for update to authenticated
  using ((select private.pode_escrever_compras())) with check ((select private.pode_escrever_compras()));
create policy cmp_agenda_del on public.cmp_agenda for delete to authenticated using ((select private.pode_escrever_compras()));

create policy cmp_agenda_registros_sel on public.cmp_agenda_registros for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('compras')) or (select private.pode_escrever_compras()));
create policy cmp_agenda_registros_ins on public.cmp_agenda_registros for insert to authenticated
  with check ((select private.pode_escrever_compras()) and user_id = (select auth.uid()));
-- o histórico não se edita: errou, apaga o registro (quem escreve em compras) e lança de novo
create policy cmp_agenda_registros_del on public.cmp_agenda_registros for delete to authenticated using ((select private.pode_escrever_compras()));

-- O pedido sugerido de uma agenda: loja × produto dos fabricantes, para cobrir p_dias. Roda com a permissão de quem
-- chama (a foto do Click já filtra por papel). Custo da unidade = demanda R$ ÷ demanda em unidades (as duas a custo).
create or replace function public.cmp_pedido_sugerido(p_fabricantes text[], p_dias integer, p_filial integer default null)
returns table (filial integer, cdprod text, ean text, descricao text, fabricante text, curva text, qtd numeric, pendente numeric,
               demanda_un numeric, necessidade numeric, sugerido numeric, custo_un numeric, valor numeric, perda numeric,
               qtd_maxima numeric, ult_entrada date, data_foto date)
language sql
stable
security invoker
set search_path = public
as $$
  select c.filial, c.cdprod, c.ean, c.descricao, c.fabricante, c.curva, c.qtd, c.pendente, c.demanda_un,
         round(n.necessidade, 2), s.sugerido, round(u.custo_un, 4), round(s.sugerido * coalesce(u.custo_un, 0), 2),
         c.perda, c.qtd_maxima, c.ult_entrada, c.data_foto
    from public.click_produtos c
    cross join lateral (select c.demanda_un / 30.0 * greatest(p_dias, 0) as necessidade) n
    cross join lateral (select greatest(ceil(n.necessidade - greatest(c.qtd, 0) - greatest(c.pendente, 0)), 0) as sugerido) s
    cross join lateral (select case when c.demanda_un > 0 and c.demanda > 0 then c.demanda / c.demanda_un
                                    when c.qtd > 0 and c.estoque > 0 then c.estoque / c.qtd end as custo_un) u
   where c.fabricante = any (p_fabricantes)
     and (p_filial is null or c.filial = p_filial)
     and c.demanda_un > 0
     and s.sugerido > 0
$$;
revoke all on function public.cmp_pedido_sugerido(text[], integer, integer) from public, anon;
grant execute on function public.cmp_pedido_sugerido(text[], integer, integer) to authenticated;

-- O resumo do pedido sugerido de várias agendas de uma vez (tela da agenda): [{id, fabricantes: [...], dias}]
create or replace function public.cmp_agenda_resumo(p_pedidos jsonb)
returns table (agenda_id uuid, itens integer, unidades numeric, valor numeric, lojas integer, perda numeric, data_foto date)
language sql
stable
security invoker
set search_path = public
as $$
  with p as (
    select (x ->> 'id')::uuid as id, greatest(coalesce((x ->> 'dias')::integer, 0), 0) as dias,
           array(select jsonb_array_elements_text(x -> 'fabricantes')) as fabs
      from jsonb_array_elements(coalesce(p_pedidos, '[]'::jsonb)) as x
  )
  select p.id, count(*)::integer, sum(s.sugerido), round(sum(s.sugerido * coalesce(u.custo_un, 0)), 2),
         count(distinct c.filial)::integer, round(sum(c.perda), 2), max(c.data_foto)
    from p
    join public.click_produtos c on c.fabricante = any (p.fabs) and c.demanda_un > 0
    cross join lateral (select greatest(ceil(c.demanda_un / 30.0 * p.dias - greatest(c.qtd, 0) - greatest(c.pendente, 0)), 0) as sugerido) s
    cross join lateral (select case when c.demanda > 0 then c.demanda / c.demanda_un
                                    when c.qtd > 0 and c.estoque > 0 then c.estoque / c.qtd end as custo_un) u
   where s.sugerido > 0
   group by p.id
$$;
revoke all on function public.cmp_agenda_resumo(jsonb) from public, anon;
grant execute on function public.cmp_agenda_resumo(jsonb) to authenticated;

-- Os fabricantes da foto do Click (para montar a agenda): produtos, lojas, demanda de 30 dias a custo, perda por falta
-- e o comprador que mais aparece nos produtos dele.
create or replace function public.cmp_fabricantes_click()
returns table (fabricante text, produtos integer, lojas integer, demanda numeric, perda numeric, comprador text)
language sql
stable
security invoker
set search_path = public
as $$
  select c.fabricante, count(distinct c.cdprod)::integer, count(distinct c.filial)::integer, round(sum(c.demanda), 2),
         round(sum(c.perda), 2), mode() within group (order by nullif(c.comprador, ''))
    from public.click_produtos c
   where c.fabricante <> ''
   group by c.fabricante
   order by sum(c.demanda) desc
$$;
revoke all on function public.cmp_fabricantes_click() from public, anon;
grant execute on function public.cmp_fabricantes_click() to authenticated;

-- quem lançou (o nome fica gravado: quem é de compras não lê o perfil dos outros)
alter table public.cmp_agenda_registros add column if not exists user_nome text not null default '';
