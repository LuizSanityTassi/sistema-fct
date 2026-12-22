-- Cargos "Diretor Geral" e "Diretor Comercial" (pedido de 22/12/2026): os mesmos poderes do Administrador, com o nome
-- do cargo. Os poderes vêm da marcação admin_sistema (que as regras do banco já respeitam), ligada sozinha nesses
-- cargos. ADITIVA: ninguém muda de cargo nem perde acesso.
alter type public.app_role add value if not exists 'diretor_geral' after 'admin';
alter type public.app_role add value if not exists 'diretor_comercial' after 'diretor_geral';

create or replace function private.diretor_eh_admin()
returns trigger
language plpgsql
set search_path = private, public
as $$
begin
  -- comparação como texto: valor novo de enum não pode ser usado na mesma transação em que é criado
  if new.papel::text in ('diretor_geral', 'diretor_comercial') then
    new.admin_sistema := true;
  end if;
  return new;
end;
$$;

-- nome com "z_": roda depois da proteção dos campos do perfil (gatilhos vão em ordem alfabética)
drop trigger if exists z_diretor_eh_admin on public.profiles;
create trigger z_diretor_eh_admin
  before insert or update on public.profiles
  for each row execute function private.diretor_eh_admin();
