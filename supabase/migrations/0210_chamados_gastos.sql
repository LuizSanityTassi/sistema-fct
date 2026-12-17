-- 0210 — Gastos do reparo nos chamados de manutenção (pedido do Luiz em 17/12/2026).
-- Cada chamado de manutenção pode ter vários gastos, cada um com a seção (compra de material, terceirizado ou troca de
-- equipamento), o valor, uma descrição e a data. O total do chamado e o total do mês por regional/filial são somados na tela.
-- Só ACRESCENTA: tabela nova, nada existente muda.
-- Quem vê e lança: SÓ administrador, papel Manutenção e subcargo Equipe de manutenção (a 0209 faz o subcargo valer como
-- tem_papel('manutencao')). Nem TI, nem o responsável do chamado, nem a loja enxergam os valores.

create table if not exists public.ticket_gastos (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.tickets(id) on delete cascade,
  secao       text not null check (secao in ('compra_material', 'terceirizado', 'troca_equipamento')),
  descricao   text check (descricao is null or char_length(descricao) <= 300),
  valor       numeric(12,2) not null check (valor > 0),
  data_gasto  date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
comment on table public.ticket_gastos is 'Gastos de um chamado de manutenção, por seção (material, terceirizado, troca de equipamento).';

create index if not exists ticket_gastos_ticket_idx on public.ticket_gastos (ticket_id);
create index if not exists ticket_gastos_data_idx on public.ticket_gastos (data_gasto);

create or replace function private.pode_gerir_gasto(t uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public
as $$
  select exists (
    select 1 from public.tickets k
    where k.id = t
      and k.categoria = 'manutencao'
      and (sou_admin() or tem_papel('manutencao'))
  );
$$;

alter table public.ticket_gastos enable row level security;

create policy tg_sel on public.ticket_gastos for select to authenticated
  using (private.pode_gerir_gasto(ticket_id));
create policy tg_ins on public.ticket_gastos for insert to authenticated
  with check (private.pode_gerir_gasto(ticket_id) and created_by = auth.uid());
create policy tg_del on public.ticket_gastos for delete to authenticated
  using (private.pode_gerir_gasto(ticket_id));
