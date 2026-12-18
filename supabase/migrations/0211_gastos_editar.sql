-- 0211 — Editar gasto de chamado de manutenção (pedido do Luiz em 17/12/2026).
-- A 0210 deixava só lançar e excluir. Aqui entra a policy de UPDATE (mesma regra: admin e papel Manutenção, que inclui a
-- Equipe de manutenção) e duas colunas para saber quem mexeu por último e quando. Só ACRESCENTA: nada existente muda.

alter table public.ticket_gastos add column if not exists updated_at timestamptz;
-- updated_by fica sem FK de propósito: uma segunda ligação com profiles tornaria ambíguo o embed autor:profiles(...)
-- que o código já publicado usa (created_by). Assim a migração não quebra nada em produção.
alter table public.ticket_gastos add column if not exists updated_by uuid;

create policy tg_upd on public.ticket_gastos for update to authenticated
  using (private.pode_gerir_gasto(ticket_id))
  with check (private.pode_gerir_gasto(ticket_id));

-- o gasto não muda de chamado nem de autor, nem por chamada direta à API
create or replace function private.travar_campos_gasto()
returns trigger
language plpgsql
security definer
set search_path = private, public
as $$
begin
  new.ticket_id := old.ticket_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists ticket_gastos_travar on public.ticket_gastos;
create trigger ticket_gastos_travar before update on public.ticket_gastos
  for each row execute function private.travar_campos_gasto();
