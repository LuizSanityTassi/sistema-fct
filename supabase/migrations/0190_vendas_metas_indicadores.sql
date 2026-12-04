-- Metas dos indicadores comerciais (pedido do Luiz em 04/12/2026: "coloca metas também de CRM, unidades por sacola,
-- ticket médio, alta rentabilidade — cadastrar para a rede e por filial também"). Uma linha por mês, escopo e indicador:
--   escopo 'rede'           → meta da rede (vale também para a filial que não tem meta própria)
--   escopo '<branch_id>'    → meta da filial
--   indicador 'crm'         → índice de fidelização do Bunker (%)
--             'sacola'      → unidades por atendimento
--             'ticket'      → ticket médio (R$)
--             'alta_rent'   → % da venda em alta rentabilidade (G113)
-- Só cria coisas novas.
create table if not exists public.vendas_metas_indicadores (
  id uuid primary key default gen_random_uuid(),
  mes date not null check (extract(day from mes) = 1),
  escopo text not null,
  branch_id uuid references public.branches (id) on delete cascade,
  indicador text not null check (indicador in ('crm', 'sacola', 'ticket', 'alta_rent')),
  valor numeric not null check (valor >= 0),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users (id) on delete set null,
  unique (mes, escopo, indicador),
  check ((escopo = 'rede' and branch_id is null) or (branch_id is not null and escopo = branch_id::text)),
  check (indicador not in ('crm', 'alta_rent') or valor <= 100)
);
create index if not exists vendas_metas_ind_branch_idx on public.vendas_metas_indicadores (branch_id);

alter table public.vendas_metas_indicadores enable row level security;
revoke all on public.vendas_metas_indicadores from anon;

-- vê: como as metas de venda (admin, financeiro e coordenador tudo; gerente a meta da rede e a das lojas dele)
create policy vmetai_sel on public.vendas_metas_indicadores for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro', 'coordenador'))
    or ((select private.tem_papel('gerente')) and (branch_id is null or private.pode_ver_filial(branch_id))));
-- cadastra: admin e financeiro
create policy vmetai_ins on public.vendas_metas_indicadores for insert to authenticated
  with check ((select private.sou_admin()) or (select private.tem_papel('financeiro')));
create policy vmetai_upd on public.vendas_metas_indicadores for update to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro')))
  with check ((select private.sou_admin()) or (select private.tem_papel('financeiro')));
create policy vmetai_del on public.vendas_metas_indicadores for delete to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('financeiro')));
