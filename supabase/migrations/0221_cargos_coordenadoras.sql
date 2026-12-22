-- Cargos "Coordenadora Financeira", "Coordenadora RH/DP", "Consultoria" e "Coordenadora Marketing" (pedido de
-- 22/12/2026): os mesmos poderes do Administrador, como os diretores (0220). ADITIVA: ninguém muda de cargo.
alter type public.app_role add value if not exists 'coordenadora_financeira' after 'diretor_comercial';
alter type public.app_role add value if not exists 'coordenadora_rh_dp' after 'coordenadora_financeira';
alter type public.app_role add value if not exists 'consultoria' after 'coordenadora_rh_dp';
alter type public.app_role add value if not exists 'coordenadora_marketing' after 'consultoria';

create or replace function private.diretor_eh_admin()
returns trigger
language plpgsql
set search_path = private, public
as $$
begin
  -- cargos com poderes de administrador (a mesma lista de CARGOS_ADMIN no app)
  if new.papel::text in ('diretor_geral', 'diretor_comercial', 'coordenadora_financeira', 'coordenadora_rh_dp', 'consultoria', 'coordenadora_marketing') then
    new.admin_sistema := true;
  end if;
  return new;
end;
$$;
