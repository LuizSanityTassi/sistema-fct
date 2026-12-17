-- 0213 — Aprovar um gasto que já está aprovado não troca mais o aprovador nem a hora (achado da revisão da 0212).
-- Só troca a função do trigger criada na 0212: a única mudança é no ramo da aprovação, em que a passagem de
-- "aprovado" para "aprovado" mantém quem aprovou e quando. Desfazer (para nulo) e aprovar um gasto pendente seguem iguais.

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
      if new.aprovado_em is null then
        new.aprovado_por := null;
      elsif old.aprovado_em is not null then
        -- já estava aprovado: vale a primeira aprovação
        new.aprovado_em := old.aprovado_em;
        new.aprovado_por := old.aprovado_por;
      else
        new.aprovado_em := now();
        new.aprovado_por := auth.uid();
      end if;
    else
      new.aprovado_em := old.aprovado_em;
      new.aprovado_por := old.aprovado_por;
    end if;
  end if;
  return new;
end;
$$;
