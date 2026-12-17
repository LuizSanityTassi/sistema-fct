-- 0215 — Coordenador de vendas lança gasto nos chamados de manutenção da regional dele (pedido do Luiz em 17/12/2026).
-- Ver os chamados dessas filiais ele já vê desde a 0041 (private.coordena_filial → pode_ver_filial → tk_sel); aqui só entram
-- os gastos: ele LÊ e LANÇA gasto nos chamados de manutenção das filiais da regional (profiles.regional = branches.regional).
-- Editar, aprovar e excluir continuam fora do alcance dele (tg_upd segue só admin/Manutenção; aprovar e excluir, só Equipe).
-- Só AMPLIA duas policies: quem já tinha acesso continua com o mesmo.

create or replace function private.coordena_chamado_manutencao(t uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public
as $$
  select exists (
    select 1 from public.tickets k
    where k.id = t and k.categoria = 'manutencao' and private.coordena_filial(k.branch_id)
  );
$$;
revoke all on function private.coordena_chamado_manutencao(uuid) from public, anon;
grant execute on function private.coordena_chamado_manutencao(uuid) to authenticated;

drop policy if exists tg_sel on public.ticket_gastos;
create policy tg_sel on public.ticket_gastos for select to authenticated
  using (private.pode_gerir_gasto(ticket_id) or private.coordena_chamado_manutencao(ticket_id));

-- Quem insere (agora também o coordenador) não escolhe nem a aprovação, nem "editado por/em", nem a data de criação:
-- o servidor preenche. Troca só a função do trigger de INSERT criado na 0212.
create or replace function private.gasto_nasce_pendente()
returns trigger
language plpgsql
security definer
set search_path = private, public
as $$
begin
  new.aprovado_em := null;
  new.aprovado_por := null;
  new.updated_at := null;
  new.updated_by := null;
  new.created_at := now();
  return new;
end;
$$;

drop policy if exists tg_ins on public.ticket_gastos;
create policy tg_ins on public.ticket_gastos for insert to authenticated
  with check ((private.pode_gerir_gasto(ticket_id) or private.coordena_chamado_manutencao(ticket_id)) and created_by = auth.uid());
