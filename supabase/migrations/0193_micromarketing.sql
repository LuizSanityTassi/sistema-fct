-- Micromarketing (pedido do Luiz em 04/12/2026, item 4 de "faz os 6 em ordem", ideia da NGV): as empresas perto de
-- cada loja (até 1 km), as visitas do gerente (foto, contato e GPS), o funil até virar convênio e a meta × feito por
-- loja no mês.
--   mkt_lojas     a posição da loja (GPS de quem está nela ou o endereço achado no Google) e o raio da busca
--   mkt_empresas  as empresas de cada loja (à mão ou do Google Places), com a etapa do funil
--   mkt_visitas   cada visita: resultado, com quem falou, foto (bucket micromarketing) e o GPS na hora
--   mkt_metas     meta de visitas e de convênios por loja e mês
-- Quem vê e mexe: administrador e marketing (todas as lojas); coordenador e gerente/líder (as lojas que já vêem).
-- A meta: administrador, marketing e coordenador. Só cria coisas novas.

create or replace function private.pode_micromarketing(b uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public
as $$
  select b is not null and (
    private.sou_admin() or private.tem_papel('marketing')
    or (private.tem_papel('coordenador', 'gerente') and private.pode_ver_filial(b))
  );
$$;
revoke all on function private.pode_micromarketing(uuid) from public, anon;
grant execute on function private.pode_micromarketing(uuid) to authenticated;

-- a pasta da foto é o id da loja: confere sem quebrar quando o nome não é um uuid
create or replace function private.pode_micromarketing_pasta(pasta text)
returns boolean
language sql
stable
security definer
set search_path = private, public
as $$
  select case when pasta ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then private.pode_micromarketing(pasta::uuid) else false end;
$$;
revoke all on function private.pode_micromarketing_pasta(text) from public, anon;
grant execute on function private.pode_micromarketing_pasta(text) to authenticated;

create or replace function private.pode_meta_micromarketing(b uuid)
returns boolean
language sql
stable
security definer
set search_path = private, public
as $$
  select b is not null and (private.sou_admin() or private.tem_papel('marketing') or (private.tem_papel('coordenador') and private.pode_ver_filial(b)));
$$;
revoke all on function private.pode_meta_micromarketing(uuid) from public, anon;
grant execute on function private.pode_meta_micromarketing(uuid) to authenticated;

create table if not exists public.mkt_lojas (
  branch_id uuid primary key references public.branches (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  raio_m integer not null default 1000 check (raio_m between 200 and 5000),
  origem text not null default 'gps' check (origem in ('gps', 'endereco')),
  atualizado_por uuid references public.profiles (id) on delete set null,
  atualizado_em timestamptz not null default now()
);
create index if not exists mkt_lojas_atualizado_por_idx on public.mkt_lojas (atualizado_por);

create table if not exists public.mkt_empresas (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 200),
  cnpj text check (cnpj is null or cnpj ~ '^\d{14}$'),
  segmento text not null default '',
  endereco text not null default '',
  telefone text not null default '',
  site text not null default '',
  funcionarios integer check (funcionarios is null or funcionarios between 0 and 1000000),
  contato_nome text not null default '',
  contato_cargo text not null default '',
  contato_telefone text not null default '',
  contato_email text not null default '',
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  distancia_m integer,
  origem text not null default 'manual' check (origem in ('manual', 'google')),
  google_place_id text,
  etapa text not null default 'prospectar' check (etapa in ('prospectar', 'visitada', 'negociando', 'convenio', 'sem_interesse')),
  etapa_em timestamptz not null default now(),
  convenio_em date,
  observacao text not null default '',
  criado_por uuid references public.profiles (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
-- nada de empresa em dobro na mesma loja: nem o mesmo lugar do Google, nem o mesmo CNPJ
create unique index if not exists mkt_empresas_google_uq on public.mkt_empresas (branch_id, google_place_id) where google_place_id is not null;
create unique index if not exists mkt_empresas_cnpj_uq on public.mkt_empresas (branch_id, cnpj) where cnpj is not null;
create index if not exists mkt_empresas_etapa_idx on public.mkt_empresas (branch_id, etapa);
create index if not exists mkt_empresas_criado_por_idx on public.mkt_empresas (criado_por);

create table if not exists public.mkt_visitas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.mkt_empresas (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  data date not null,
  resultado text not null check (resultado in ('apresentou', 'interessada', 'retornar', 'sem_interesse', 'fechou')),
  falou_com text not null default '',
  telefone text not null default '',
  observacao text not null default '',
  proximo_contato date,
  foto_path text,
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  precisao_m integer,
  distancia_m integer,              -- do GPS da visita até a empresa
  user_id uuid references public.profiles (id) on delete set null,
  user_nome text not null default '',
  criado_em timestamptz not null default now()
);
create index if not exists mkt_visitas_empresa_idx on public.mkt_visitas (empresa_id, data desc);
create index if not exists mkt_visitas_loja_idx on public.mkt_visitas (branch_id, data);
create index if not exists mkt_visitas_user_idx on public.mkt_visitas (user_id);

create table if not exists public.mkt_metas (
  mes date not null check (extract(day from mes) = 1),
  branch_id uuid not null references public.branches (id) on delete cascade,
  visitas integer not null default 0 check (visitas between 0 and 10000),
  convenios integer not null default 0 check (convenios between 0 and 1000),
  atualizado_por uuid references public.profiles (id) on delete set null,
  atualizado_em timestamptz not null default now(),
  primary key (mes, branch_id)
);
create index if not exists mkt_metas_branch_idx on public.mkt_metas (branch_id);
create index if not exists mkt_metas_atualizado_por_idx on public.mkt_metas (atualizado_por);

alter table public.mkt_lojas enable row level security;
alter table public.mkt_empresas enable row level security;
alter table public.mkt_visitas enable row level security;
alter table public.mkt_metas enable row level security;
revoke all on public.mkt_lojas, public.mkt_empresas, public.mkt_visitas, public.mkt_metas from anon;

create policy mkt_lojas_sel on public.mkt_lojas for select to authenticated using ((select private.pode_micromarketing(branch_id)));
create policy mkt_lojas_ins on public.mkt_lojas for insert to authenticated with check ((select private.pode_micromarketing(branch_id)));
create policy mkt_lojas_upd on public.mkt_lojas for update to authenticated using ((select private.pode_micromarketing(branch_id))) with check ((select private.pode_micromarketing(branch_id)));

create policy mkt_empresas_sel on public.mkt_empresas for select to authenticated using ((select private.pode_micromarketing(branch_id)));
create policy mkt_empresas_ins on public.mkt_empresas for insert to authenticated with check ((select private.pode_micromarketing(branch_id)));
create policy mkt_empresas_upd on public.mkt_empresas for update to authenticated using ((select private.pode_micromarketing(branch_id))) with check ((select private.pode_micromarketing(branch_id)));
create policy mkt_empresas_del on public.mkt_empresas for delete to authenticated using ((select private.pode_micromarketing(branch_id)));

create policy mkt_visitas_sel on public.mkt_visitas for select to authenticated using ((select private.pode_micromarketing(branch_id)));
create policy mkt_visitas_ins on public.mkt_visitas for insert to authenticated
  with check ((select private.pode_micromarketing(branch_id)) and user_id = (select auth.uid()));
create policy mkt_visitas_del on public.mkt_visitas for delete to authenticated using ((select private.pode_micromarketing(branch_id)));

create policy mkt_metas_sel on public.mkt_metas for select to authenticated using ((select private.pode_micromarketing(branch_id)));
create policy mkt_metas_ins on public.mkt_metas for insert to authenticated with check ((select private.pode_meta_micromarketing(branch_id)));
create policy mkt_metas_upd on public.mkt_metas for update to authenticated using ((select private.pode_meta_micromarketing(branch_id))) with check ((select private.pode_meta_micromarketing(branch_id)));

-- fotos das visitas: pasta = id da loja
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('micromarketing', 'micromarketing', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy micromarketing_foto_select on storage.objects for select to authenticated
  using (bucket_id = 'micromarketing' and (select private.pode_micromarketing_pasta((storage.foldername(name))[1])));
create policy micromarketing_foto_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'micromarketing' and (select private.pode_micromarketing_pasta((storage.foldername(name))[1])));
create policy micromarketing_foto_delete on storage.objects for delete to authenticated
  using (bucket_id = 'micromarketing' and (select private.pode_micromarketing_pasta((storage.foldername(name))[1])));

-- o resumo por loja (tela inicial): empresas por etapa, visitas e convênios do mês e a meta
create or replace function public.mkt_resumo_lojas(p_mes date)
returns table (branch_id uuid, empresas integer, prospectar integer, visitada integer, negociando integer, convenio integer,
               sem_interesse integer, visitas_mes integer, convenios_mes integer, meta_visitas integer, meta_convenios integer,
               tem_local boolean, ultima_visita date)
language sql
stable
security invoker
set search_path = public
as $$
  with e as (
    select branch_id, count(*)::integer as empresas,
           count(*) filter (where etapa = 'prospectar')::integer as prospectar,
           count(*) filter (where etapa = 'visitada')::integer as visitada,
           count(*) filter (where etapa = 'negociando')::integer as negociando,
           count(*) filter (where etapa = 'convenio')::integer as convenio,
           count(*) filter (where etapa = 'sem_interesse')::integer as sem_interesse,
           count(*) filter (where etapa = 'convenio' and convenio_em >= p_mes and convenio_em < (p_mes + interval '1 month'))::integer as convenios_mes
      from public.mkt_empresas group by branch_id
  ), v as (
    select branch_id, count(*) filter (where data >= p_mes and data < (p_mes + interval '1 month'))::integer as visitas_mes, max(data) as ultima
      from public.mkt_visitas group by branch_id
  ), ids as (
    select branch_id from e union select branch_id from v union select branch_id from public.mkt_metas where mes = p_mes
    union select branch_id from public.mkt_lojas
  )
  select i.branch_id, coalesce(e.empresas, 0), coalesce(e.prospectar, 0), coalesce(e.visitada, 0), coalesce(e.negociando, 0),
         coalesce(e.convenio, 0), coalesce(e.sem_interesse, 0), coalesce(v.visitas_mes, 0), coalesce(e.convenios_mes, 0),
         m.visitas, m.convenios, l.branch_id is not null, v.ultima
    from ids i
    left join e on e.branch_id = i.branch_id
    left join v on v.branch_id = i.branch_id
    left join public.mkt_metas m on m.branch_id = i.branch_id and m.mes = p_mes
    left join public.mkt_lojas l on l.branch_id = i.branch_id
$$;
revoke all on function public.mkt_resumo_lojas(date) from public, anon;
grant execute on function public.mkt_resumo_lojas(date) to authenticated;

-- as lojas que a pessoa pode trabalhar no micromarketing (sem as centrais de televendas)
create or replace function public.mkt_lojas_permitidas()
returns table (id uuid, codigo text, nome text, regional text, endereco text, cidade text, estado text)
language sql
stable
security invoker
set search_path = public
as $$
  select b.id, b.codigo, b.nome, b.regional, b.endereco, b.cidade, b.estado
    from public.branches b
   where b.ativo and b.codigo !~* '^TLV-' and private.pode_micromarketing(b.id)
   order by b.codigo
$$;
revoke all on function public.mkt_lojas_permitidas() from public, anon;
grant execute on function public.mkt_lojas_permitidas() to authenticated;
