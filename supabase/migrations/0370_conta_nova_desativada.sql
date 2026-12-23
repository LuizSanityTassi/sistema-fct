-- 0370 — Conta nova nasce desativada
--
-- Por quê: todo login criado no serviço de contas virava na hora um usuário ativo do portal. Agora o perfil nasce desativado e só o
-- convite (Administração → Usuários), a tela do relógio de ponto ou um administrador ativam a conta.
--
-- Quem já existe fica como está. ORDEM: publique o código primeiro. O convite antigo não grava `ativo`, e a pessoa convidada por ele
-- não conseguiria entrar até um administrador marcar "Usuário ativo". O código novo funciona com e sem esta migração.
--
-- O cadastro aberto do Supabase continua sendo desligado no painel (veja "Configuração no painel do Supabase", no README).
-- Para desfazer: recriar a função sem a coluna `ativo`, como na migração 0001.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, nome, ativo)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)), false)
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from anon, authenticated, public;
