-- Envio automático dos "Bateu exato" (/api/cron/omie-exatos, 18/12/2026): o robô do servidor usa a service_role, sem
-- usuário logado, e a reserva (0131) só aceitava Administrador e Financeiro. Toda rodada parava aqui, antes do Omie.
-- Agora a reserva aceita também a service_role. Para quem está logado nada muda, e o acesso anônimo segue sem permissão.
-- conc_liberar_envio não muda: a reserva do robô fica com criado_por nulo, e ela já solta essas.
create or replace function public.conc_reservar_envio(p_ids text[])
returns text[] language plpgsql security invoker set search_path = public as $$
declare
  v text[];
begin
  -- "is not distinct from": sem papel no token (nulo) a conta daria nulo, e o "if not" deixaria passar
  if not ((select auth.role()) is not distinct from 'service_role' or (select private.sou_admin()) or (select private.tem_papel('financeiro'))) then
    raise exception 'Só Administrador e Financeiro enviam ao Omie.' using errcode = 'P0001';
  end if;
  delete from public.conc_envio_reservas where criado_em < now() - interval '15 minutes';
  with novos as (
    insert into public.conc_envio_reservas (id, criado_por)
    select distinct unnest(p_ids), auth.uid()
    on conflict (id) do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v from novos;
  return v;
end;
$$;
revoke all on function public.conc_reservar_envio(text[]) from public, anon;
grant execute on function public.conc_reservar_envio(text[]) to authenticated, service_role;
