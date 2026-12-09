-- Links de criar/redefinir senha que não expiram (pedido do Luiz, 09/12/2026): o e-mail leva para /auth/acesso/<token>
-- do próprio portal, e o link do Supabase (que vence em horas) só é gerado na hora em que a pessoa clica em
-- "Criar minha senha". O link vale até a senha ser criada; depois disso, todos os links da pessoa param de funcionar.
-- O banco guarda só o hash do token.
create table if not exists public.acesso_links (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique,
  motivo text not null check (motivo in ('convite', 'recuperacao')),
  criado_por uuid references public.profiles (id) on delete set null,
  criado_em timestamptz not null default now(),
  aberto_em timestamptz,
  usado_em timestamptz
);
create index if not exists acesso_links_abertos on public.acesso_links (profile_id) where usado_em is null;

alter table public.acesso_links enable row level security;
drop policy if exists acl_sel on public.acesso_links;
create policy acl_sel on public.acesso_links for select to authenticated using ((select private.sou_admin()));
-- gravação só pelo servidor (chave de serviço)
revoke insert, update, delete on public.acesso_links from anon, authenticated;
