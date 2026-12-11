-- 0209 — Subcargo "Equipe de manutenção" (pedido do Luiz em 11/12/2026): uma marcação no perfil, separada do cargo, que
-- coloca a pessoa na equipe de manutenção sem trocar o cargo dela (ex.: um gerente que também cuida dos reparos).
-- Quem tem a marcação vale como o papel Manutenção nas regras do banco (private.tem_papel('manutencao') responde sim):
-- vê e atende os chamados de manutenção de todas as lojas e abre o painel /manutencao. Não ganha nada além disso.
-- Só ACRESCENTA: a marcação começa desligada para todos e só o administrador muda (ninguém se coloca sozinho).

alter table public.profiles add column if not exists equipe_manutencao boolean not null default false;
comment on column public.profiles.equipe_manutencao is 'Subcargo Equipe de manutenção: vale como o papel manutencao, qualquer que seja o cargo. Só administrador altera.';

-- igual à 0148, mais a linha da equipe de manutenção
create or replace function private.tem_papel(variadic papeis app_role[])
 returns boolean
 language sql
 stable security definer
 set search_path to 'private', 'public'
as $function$
  select coalesce((
    select ativo and (
      papel = any (papeis)
      or (papel::text = 'lider_loja' and 'gerente'::app_role = any (papeis))
      or (admin_sistema and 'admin'::app_role = any (papeis))
      or (equipe_manutencao and 'manutencao'::app_role = any (papeis))
      or (papel::text = 'diretor_compras' and papeis_leitura && papeis::text[] and current_setting('transaction_read_only') = 'on')
    )
    from public.profiles where id = auth.uid()), false);
$function$;

-- igual à 0144, mais a proteção da marcação nova
create or replace function private.proteger_campos_perfil()
returns trigger
language plpgsql
security definer
set search_path to 'private', 'public'
as $$
begin
  -- ninguém tira o próprio bloqueio, nem administrador
  if auth.uid() is not null and new.id = auth.uid() then
    new.modulos_bloqueados := old.modulos_bloqueados;
  end if;
  if auth.uid() is null or private.sou_admin() then
    return new;
  end if;
  new.id := old.id;
  new.papel := old.papel;
  new.branch_id := old.branch_id;
  new.ativo := old.ativo;
  new.email := old.email;
  new.employee_id := old.employee_id;
  new.regional := old.regional;
  new.admin_sistema := old.admin_sistema;
  new.equipe_manutencao := old.equipe_manutencao;
  new.convite_enviado_em := old.convite_enviado_em;
  new.modulos_bloqueados := old.modulos_bloqueados;
  new.papeis_leitura := old.papeis_leitura;
  return new;
end;
$$;
