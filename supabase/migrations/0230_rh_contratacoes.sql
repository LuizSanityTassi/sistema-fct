-- Link de contratação (RH → Contratações): a pessoa preenche os dados e manda os documentos por um endereço com chave.
-- Esta migração JÁ ESTÁ em produção desde 18/12/2026 (versão 20261218152200), mas o arquivo não tinha entrado no repositório:
-- sem ele, um banco montado do zero fica sem a tabela. Tudo aqui é "se não existir": rodar de novo em produção não muda nada.
create table if not exists public.rh_contratacoes (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  nome_previsto text,
  branch_id uuid references public.branches(id),
  criado_por uuid references auth.users(id),
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  enviada_em timestamptz,
  status text not null default 'aberta' check (status in ('aberta', 'enviada', 'cancelada')),
  dados jsonb not null default '{}'::jsonb,
  arquivos jsonb not null default '[]'::jsonb
);
alter table public.rh_contratacoes enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rh_contratacoes' and policyname = 'rh_contratacoes_gestao') then
    create policy rh_contratacoes_gestao on public.rh_contratacoes for all to authenticated
      using (private.sou_admin() or private.tem_papel('rh'))
      with check (private.sou_admin() or private.tem_papel('rh'));
  end if;
end $$;
insert into storage.buckets (id, name, public) values ('contratacoes', 'contratacoes', false) on conflict (id) do nothing;
