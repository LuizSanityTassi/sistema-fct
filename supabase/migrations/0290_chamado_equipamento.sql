-- 0290 — O chamado pode dizer de qual equipamento é
--
-- Por quê: "Abrir chamado" na ficha do equipamento só escrevia o nome dele no título. Não dava para ver os chamados de uma máquina
-- nem saber, na ficha dela, o que já foi consertado.
--
--   tickets.asset_id             o equipamento do chamado (opcional). Se o equipamento for apagado, o chamado continua sem ele.
--   equipamentos_resumo(…)       o que a loja vê de um equipamento, para a abertura do chamado e para as fichas da filial e do
--                                funcionário. Não traz IP, nome na rede, AnyDesk, valor, fornecedor nem observações.
--   chamado_equipamento(chamado) o equipamento de um chamado, para quem vê o chamado.
--   gatilhos                     o equipamento tem de ser da unidade do chamado, e chamado do RH não leva equipamento (o histórico
--                                do equipamento é lido pela TI). Ao resolver, esse histórico ganha "Chamado #12 resolvido: …".
--
-- Desde a 0224 a pessoa só grava no chamado as colunas liberadas uma a uma. Aqui entram mais duas: asset_id, e id, que recebe o
-- código que a tela gera com o formulário (enviar o mesmo formulário de novo não abre outro chamado).
--
-- Funciona com o código antigo, que não usa nada disto. Pode rodar de novo. Nenhum dado é alterado.
-- Para desfazer: revoke insert (id, asset_id) on public.tickets from authenticated; drop trigger t_tickets_equipamento on public.tickets; drop trigger t_tickets_equipamento_resolvido on public.tickets;
-- drop function private.t_ticket_equipamento(), private.t_ticket_equipamento_resolvido(), public.chamado_equipamento(uuid),
-- public.equipamentos_resumo(uuid, uuid, uuid); alter table public.tickets drop column asset_id;

alter table public.tickets add column if not exists asset_id uuid references public.it_assets (id) on delete set null;
comment on column public.tickets.asset_id is 'Equipamento do inventário de TI a que o chamado se refere (opcional).';
create index if not exists tickets_asset_idx on public.tickets (asset_id) where asset_id is not null;
grant insert (id, asset_id) on public.tickets to authenticated;

create or replace function public.equipamentos_resumo(p_filial uuid default null, p_funcionario uuid default null, p_id uuid default null)
returns table (
  id uuid, branch_id uuid, unidade_codigo text, unidade_nome text, tipo text, descricao text, patrimonio text, numero_serie text,
  status public.it_asset_status, garantia_ate date, responsavel_employee_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.branch_id, b.codigo, b.nome, a.tipo, a.descricao, a.patrimonio, a.numero_serie, a.status, a.garantia_ate, a.responsavel_employee_id
    from public.it_assets a
    join public.branches b on b.id = a.branch_id
   where a.ativo
     and (p_filial is null or a.branch_id = p_filial)
     and (p_funcionario is null or a.responsavel_employee_id = p_funcionario)
     and (p_id is null or a.id = p_id)
     -- as lojas de quem chama; administrador, TI, RH e financeiro veem todas
     and a.branch_id = any ((select private.filiais_visiveis())::uuid[])
$$;
comment on function public.equipamentos_resumo(uuid, uuid, uuid) is 'Equipamentos das lojas que a pessoa vê, só com o que a loja pode ver.';
revoke all on function public.equipamentos_resumo(uuid, uuid, uuid) from public, anon;
grant execute on function public.equipamentos_resumo(uuid, uuid, uuid) to authenticated, service_role;

create or replace function public.chamado_equipamento(p_chamado uuid)
returns table (id uuid, tipo text, descricao text, patrimonio text, status public.it_asset_status, garantia_ate date)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.tipo, a.descricao, a.patrimonio, a.status, a.garantia_ate
    from public.tickets t
    join public.it_assets a on a.id = t.asset_id
   where t.id = p_chamado
     and (select p.ativo from public.profiles p where p.id = (select auth.uid()))
     and private.pode_ver_ticket(t.id)
$$;
comment on function public.chamado_equipamento(uuid) is 'O equipamento de um chamado, para quem vê o chamado.';
revoke all on function public.chamado_equipamento(uuid) from public, anon;
grant execute on function public.chamado_equipamento(uuid) to authenticated, service_role;

create or replace function private.t_ticket_equipamento()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.asset_id is null or (tg_op = 'UPDATE' and new.asset_id is not distinct from old.asset_id) then
    return new;
  end if;
  if new.categoria = 'rh' or not exists (select 1 from public.it_assets a where a.id = new.asset_id and a.branch_id = new.branch_id) then
    raise exception 'O equipamento precisa ser da unidade do chamado, e chamado do RH não leva equipamento.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function private.t_ticket_equipamento() from public, anon, authenticated;
drop trigger if exists t_tickets_equipamento on public.tickets;
create trigger t_tickets_equipamento before insert or update of asset_id on public.tickets
  for each row execute function private.t_ticket_equipamento();

create or replace function private.t_ticket_equipamento_resolvido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.it_asset_eventos (asset_id, tipo, descricao, autor_nome)
  values (
    new.asset_id, 'manutencao', left('Chamado #' || new.numero || ' resolvido: ' || new.titulo, 1000),
    (select nullif(trim(p.nome), '') from public.profiles p where p.id = auth.uid())
  );
  return null;
end;
$$;
revoke all on function private.t_ticket_equipamento_resolvido() from public, anon, authenticated;
drop trigger if exists t_tickets_equipamento_resolvido on public.tickets;
create trigger t_tickets_equipamento_resolvido after update of status on public.tickets
  for each row when (new.status = 'resolvido' and old.status is distinct from new.status and new.asset_id is not null and new.categoria <> 'rh')
  execute function private.t_ticket_equipamento_resolvido();
