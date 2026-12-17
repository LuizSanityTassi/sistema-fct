-- 0212 — Aprovar gasto de chamado de manutenção (pedido do Luiz em 17/12/2026).
-- Só quem tem o subcargo Equipe de manutenção (profiles.equipe_manutencao) aprova ou desfaz a aprovação; nem admin nem o
-- papel Manutenção sem o subcargo. A regra fica no banco (trigger), então vale também para chamada direta à API.
-- Só ACRESCENTA colunas e troca a função do trigger criada na 0211: o código já publicado continua funcionando.
-- aprovado_por fica sem FK de propósito (mesma razão do updated_by da 0211: não tornar ambíguo o embed autor:profiles).

alter table public.ticket_gastos add column if not exists aprovado_em timestamptz;
alter table public.ticket_gastos add column if not exists aprovado_por uuid;

create or replace function private.sou_equipe_manutencao()
returns boolean
language sql
stable security definer
set search_path = private, public
as $$
  select coalesce((select ativo and equipe_manutencao from public.profiles where id = auth.uid()), false);
$$;

-- UPDATE: igual à 0211 (pina ticket_id/created_by/created_at) e agora também cuida da aprovação:
--  * mudou valor, seção, descrição ou data: a aprovação cai (o que foi aprovado já não é o que está lançado);
--  * mudou só a aprovação: exige o subcargo; quem aprova fica registrado, com a hora do servidor;
--  * qualquer outra coisa: a aprovação não muda.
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

  if (new.valor, new.secao, new.descricao, new.data_gasto) is distinct from (old.valor, old.secao, old.descricao, old.data_gasto) then
    new.aprovado_em := null;
    new.aprovado_por := null;
    new.updated_at := now();
    new.updated_by := auth.uid();
  else
    new.updated_at := old.updated_at;
    new.updated_by := old.updated_by;
    if new.aprovado_em is distinct from old.aprovado_em then
      if not private.sou_equipe_manutencao() then
        raise exception 'Só a equipe de manutenção aprova gastos.' using errcode = '42501';
      end if;
      if new.aprovado_em is not null then
        new.aprovado_em := now();
        new.aprovado_por := auth.uid();
      else
        new.aprovado_por := null;
      end if;
    else
      new.aprovado_em := old.aprovado_em;
      new.aprovado_por := old.aprovado_por;
    end if;
  end if;
  return new;
end;
$$;

-- INSERT: um gasto novo nunca nasce aprovado
create or replace function private.gasto_nasce_pendente()
returns trigger
language plpgsql
security definer
set search_path = private, public
as $$
begin
  new.aprovado_em := null;
  new.aprovado_por := null;
  return new;
end;
$$;

drop trigger if exists ticket_gastos_nasce_pendente on public.ticket_gastos;
create trigger ticket_gastos_nasce_pendente before insert on public.ticket_gastos
  for each row execute function private.gasto_nasce_pendente();
