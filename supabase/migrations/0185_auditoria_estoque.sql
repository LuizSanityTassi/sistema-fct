-- Auditoria de estoque (pedido do Luiz, 01/12/2026): a contagem com o código de barras pela câmera do celular que rodava
-- em testes.farmaciafct.com.br (PHP + arquivos) passa a morar no portal, em Auditoria de lojas. Só cria coisas novas.
--
-- Como funciona (o mesmo modelo do app original):
--   * a base de produtos exportada da Trier fica guardada na auditoria (aud_estoque_bases); o estoque do sistema fica
--     separado, porque na auditoria cega só quem audita a loja vê o estoque antes de finalizar;
--   * cada leitura, correção, desfazer ou ação do gestor vira um EVENTO que só é acrescentado, nunca reescrito
--     (aud_estoque_eventos). Cada aparelho soma os eventos (+/−) e todos chegam ao mesmo resultado, em qualquer ordem;
--     desfazer é outro evento, então nada some do histórico;
--   * a equipe entra com o código de 6 letras (ou o link/QR Code) e precisa estar logada no portal.
-- Quem audita a loja (admin, financeiro, coordenador da regional) cria, pede recontagem, finaliza, reabre e cancela.
-- O gerente da loja vê as auditorias da loja dele e pode contar; o estoque ele só vê na assistida ou depois de finalizada.
-- Tudo passa pelas funções abaixo (as tabelas não têm política de escrita).

create table if not exists public.aud_estoques (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[A-HJKMNP-Z2-9]{6}$'),
  branch_id uuid not null references public.branches(id),
  setor text check (char_length(setor) <= 80),
  modo text not null default 'cega' check (modo in ('cega', 'assistida')),
  situacao text not null default 'em_andamento' check (situacao in ('em_andamento', 'finalizada', 'cancelada')),
  criado_por uuid not null default auth.uid(),
  criado_por_nome text,
  criado_em timestamptz not null default now(),
  finalizada_em timestamptz,
  cancelada_em timestamptz,
  cancelada_por uuid,
  cancelada_motivo text,
  arquivo text,
  arquivo_hash text,
  tem_estoque boolean not null default false,
  tem_setor boolean not null default false,
  validacao jsonb,
  total_produtos integer not null default 0
);
create index if not exists aud_estoques_filial on public.aud_estoques (branch_id, criado_em desc);

-- base importada da Trier: produtos (sem o estoque) e o estoque por produto, separados
create table if not exists public.aud_estoque_bases (
  auditoria_id uuid primary key references public.aud_estoques(id) on delete cascade,
  produtos jsonb not null,
  estoque jsonb
);

-- cada lançamento de cada aparelho (só acrescenta)
create table if not exists public.aud_estoque_eventos (
  id bigint generated always as identity primary key,
  auditoria_id uuid not null references public.aud_estoques(id) on delete cascade,
  uid text not null,
  dev text not null,
  n integer not null,
  tipo text not null,
  evento jsonb not null,
  user_id uuid default auth.uid(),
  criado_em timestamptz not null default now(),
  unique (auditoria_id, uid)
);
create index if not exists aud_estoque_eventos_aud on public.aud_estoque_eventos (auditoria_id, id);

-- aparelhos conectados (último lançamento recebido de cada um e quando foi visto)
create table if not exists public.aud_estoque_aparelhos (
  auditoria_id uuid not null references public.aud_estoques(id) on delete cascade,
  dev text not null,
  user_id uuid,
  nome text,
  ultimo_n integer not null default 0,
  visto timestamptz not null default now(),
  primary key (auditoria_id, dev)
);

-- quem entrou com o código
create table if not exists public.aud_estoque_participantes (
  auditoria_id uuid not null references public.aud_estoques(id) on delete cascade,
  user_id uuid not null,
  entrou_em timestamptz not null default now(),
  primary key (auditoria_id, user_id)
);
create index if not exists aud_estoque_participantes_user on public.aud_estoque_participantes (user_id);

alter table public.aud_estoques enable row level security;
alter table public.aud_estoque_bases enable row level security;
alter table public.aud_estoque_eventos enable row level security;
alter table public.aud_estoque_aparelhos enable row level security;
alter table public.aud_estoque_participantes enable row level security;

-- acesso da pessoa logada à auditoria: 'gestor' (quem audita a loja), 'equipe' (entrou com o código ou é gerente da
-- loja) ou null (nenhum)
create or replace function private.aud_estoque_acesso(a uuid)
returns text
language sql
stable
security definer
set search_path = private, public
as $$
  select case
    when e.id is null then null
    when private.pode_auditar_loja(e.branch_id) then 'gestor'
    when e.criado_por = auth.uid() and private.tem_papel('admin', 'financeiro', 'coordenador') then 'gestor'
    when exists (select 1 from public.aud_estoque_participantes p
                  join public.profiles pr on pr.id = p.user_id and pr.ativo
                 where p.auditoria_id = e.id and p.user_id = auth.uid()) then 'equipe'
    when private.tem_papel('gerente') and private.pode_ver_filial(e.branch_id) then 'equipe'
  end
  from (select 1) x
  left join public.aud_estoques e on e.id = a;
$$;
revoke all on function private.aud_estoque_acesso(uuid) from public, anon;
grant execute on function private.aud_estoque_acesso(uuid) to authenticated;

-- a lista: cada um vê as auditorias a que tem acesso
create policy audest_sel on public.aud_estoques for select to authenticated
  using ((select private.aud_estoque_acesso(id)) is not null);

-- ---------------------------------------------------------------------------------------------------------------
-- Criar (quem audita a loja): gera o código de 6 letras e guarda a base da Trier
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.aud_estoque_criar(
  p_branch uuid,
  p_setor text,
  p_modo text,
  p_arquivo text,
  p_hash text,
  p_tem_estoque boolean,
  p_tem_setor boolean,
  p_validacao jsonb,
  p_produtos jsonb,
  p_estoque jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_alfa constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- sem 0/O e 1/I/L, para não confundir
  v_codigo text;
  v_bytes bytea;
  v_id uuid;
  i int;
begin
  if p_branch is null or not private.pode_auditar_loja(p_branch) then
    raise exception 'Você não pode criar auditoria de estoque nesta filial.' using errcode = 'P0001';
  end if;
  if p_produtos is null or jsonb_typeof(p_produtos) <> 'array' or jsonb_array_length(p_produtos) = 0 then
    raise exception 'A base de produtos veio vazia.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_produtos) > 150000 then
    raise exception 'A base tem produtos demais (máximo 150.000).' using errcode = 'P0001';
  end if;
  loop
    v_bytes := extensions.gen_random_bytes(6);
    v_codigo := '';
    for i in 0..5 loop
      v_codigo := v_codigo || substr(v_alfa, 1 + get_byte(v_bytes, i) % length(v_alfa), 1);
    end loop;
    exit when not exists (select 1 from public.aud_estoques e where e.codigo = v_codigo);
  end loop;

  insert into public.aud_estoques (codigo, branch_id, setor, modo, criado_por_nome, arquivo, arquivo_hash, tem_estoque,
                                   tem_setor, validacao, total_produtos)
  values (v_codigo, p_branch, nullif(left(btrim(coalesce(p_setor, '')), 80), ''),
          case when p_modo = 'assistida' then 'assistida' else 'cega' end,
          (select pr.nome from public.profiles pr where pr.id = auth.uid()),
          left(p_arquivo, 200), left(regexp_replace(coalesce(p_hash, ''), '[^a-f0-9]', '', 'g'), 64),
          coalesce(p_tem_estoque, false), coalesce(p_tem_setor, false), p_validacao, jsonb_array_length(p_produtos))
  returning id into v_id;

  insert into public.aud_estoque_bases (auditoria_id, produtos, estoque)
  values (v_id, p_produtos, case when coalesce(p_tem_estoque, false) then p_estoque end);
  insert into public.aud_estoque_participantes (auditoria_id, user_id) values (v_id, auth.uid()) on conflict do nothing;
  return jsonb_build_object('id', v_id, 'codigo', v_codigo);
end;
$$;
revoke all on function public.aud_estoque_criar(uuid, text, text, text, text, boolean, boolean, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.aud_estoque_criar(uuid, text, text, text, text, boolean, boolean, jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Entrar com o código (qualquer pessoa logada e ativa)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.aud_estoque_entrar(p_codigo text)
returns uuid
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_id uuid;
  v_sit text;
begin
  if not exists (select 1 from public.profiles pr where pr.id = auth.uid() and pr.ativo) then
    raise exception 'Seu acesso ao portal não está ativo.' using errcode = 'P0001';
  end if;
  select e.id, e.situacao into v_id, v_sit from public.aud_estoques e where e.codigo = upper(btrim(coalesce(p_codigo, '')));
  if v_id is null then
    perform pg_sleep(0.7);
    raise exception 'Auditoria não encontrada. Confira o código.' using errcode = 'P0001';
  end if;
  if v_sit = 'cancelada' then
    raise exception 'Esta auditoria foi cancelada.' using errcode = 'P0001';
  end if;
  insert into public.aud_estoque_participantes (auditoria_id, user_id) values (v_id, auth.uid()) on conflict do nothing;
  return v_id;
end;
$$;
revoke all on function public.aud_estoque_entrar(text) from public, anon;
grant execute on function public.aud_estoque_entrar(text) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Abrir: dados da auditoria, a base de produtos e o estoque (só para quem pode ver)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.aud_estoque_abrir(p_id uuid, p_com_produtos boolean default true)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private
as $$
declare
  v_acesso text := private.aud_estoque_acesso(p_id);
  e public.aud_estoques;
  v_ve boolean;
begin
  if v_acesso is null then
    raise exception 'Você não tem acesso a esta auditoria de estoque.' using errcode = 'P0001';
  end if;
  select * into e from public.aud_estoques where id = p_id;
  v_ve := e.tem_estoque and (v_acesso = 'gestor' or e.modo = 'assistida' or e.situacao = 'finalizada');
  return jsonb_build_object(
    'meta', jsonb_build_object(
      'id', e.id, 'codigo', e.codigo, 'branchId', e.branch_id,
      'filial', (select b.codigo || ' – ' || b.nome from public.branches b where b.id = e.branch_id),
      'setor', e.setor, 'modo', e.modo, 'situacao', e.situacao, 'criadoPor', e.criado_por_nome,
      'criadoEm', (extract(epoch from e.criado_em) * 1000)::bigint,
      'canceladaMotivo', e.cancelada_motivo,
      'arquivo', e.arquivo, 'hash', e.arquivo_hash, 'temEstoque', e.tem_estoque, 'temSetor', e.tem_setor,
      'validacao', e.validacao, 'totalProdutos', e.total_produtos),
    'acesso', v_acesso,
    'veEstoque', v_ve,
    'estoque', case when v_ve then (select b.estoque from public.aud_estoque_bases b where b.auditoria_id = p_id) end,
    'produtos', case when p_com_produtos then (select b.produtos from public.aud_estoque_bases b where b.auditoria_id = p_id) end
  );
end;
$$;
revoke all on function public.aud_estoque_abrir(uuid, boolean) from public, anon;
grant execute on function public.aud_estoque_abrir(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Enviar os lançamentos de um aparelho. Reenvio é ignorado (cada aparelho numera os seus: n). Ação de gestor de quem
-- não é gestor e lançamento em auditoria finalizada (menos "reabrir") são recusados.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.aud_estoque_enviar(p_id uuid, p_dev text, p_nome text, p_eventos jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_acesso text := private.aud_estoque_acesso(p_id);
  v_sit text;
  v_ultimo int;
  ev jsonb;
  v_uid text;
  v_tipo text;
  v_n int;
  v_motivo text;
  v_aceitos jsonb := '[]'::jsonb;
  v_recusados jsonb := '[]'::jsonb;
begin
  if v_acesso is null then
    raise exception 'Você não tem acesso a esta auditoria de estoque.' using errcode = 'P0001';
  end if;
  if p_dev is null or p_dev !~ '^[a-z0-9]{6,32}$' then
    raise exception 'Aparelho inválido.' using errcode = 'P0001';
  end if;
  if p_eventos is null or jsonb_typeof(p_eventos) <> 'array' or jsonb_array_length(p_eventos) > 1000 then
    raise exception 'Lote inválido.' using errcode = 'P0001';
  end if;

  -- um lote por vez em cada auditoria: os eventos entram em ordem e ninguém lê um buraco na sequência
  select situacao into v_sit from public.aud_estoques where id = p_id for update;
  select ultimo_n into v_ultimo from public.aud_estoque_aparelhos where auditoria_id = p_id and dev = p_dev;
  v_ultimo := coalesce(v_ultimo, 0);

  for ev in select value from jsonb_array_elements(p_eventos) loop
    if jsonb_typeof(ev) <> 'object' then continue; end if;
    v_uid := ev ->> 'uid';
    v_tipo := ev ->> 'type';
    if v_uid is null or v_tipo is null or (ev ->> 'dev') is distinct from p_dev or coalesce(ev ->> 'n', '') !~ '^\d{1,9}$' then
      continue;
    end if;
    v_n := (ev ->> 'n')::int;
    if v_n <= v_ultimo then                       -- já recebido antes (reenvio)
      v_aceitos := v_aceitos || to_jsonb(v_uid);
      continue;
    end if;
    v_ultimo := v_n;
    v_motivo := case
      when v_tipo not in ('q', 'undo', 'recStart', 'recEnd', 'finalizar', 'reabrir') then 'Ação desconhecida.'
      when v_tipo in ('recStart', 'recEnd', 'finalizar', 'reabrir') and v_acesso <> 'gestor' then 'Ação só permitida a quem audita a loja.'
      when v_sit = 'cancelada' then 'A auditoria foi cancelada.'
      when v_sit = 'finalizada' and v_tipo <> 'reabrir' then 'A auditoria já foi finalizada.'
      when length(ev::text) > 2000000 then 'Lançamento grande demais.'
    end;
    if v_motivo is not null then
      v_recusados := v_recusados || jsonb_build_object('uid', v_uid, 'motivo', v_motivo);
      continue;
    end if;
    if v_tipo = 'finalizar' then
      v_sit := 'finalizada';
      update public.aud_estoques set situacao = 'finalizada', finalizada_em = now() where id = p_id;
    elsif v_tipo = 'reabrir' then
      v_sit := 'em_andamento';
      update public.aud_estoques set situacao = 'em_andamento', finalizada_em = null where id = p_id;
    end if;
    insert into public.aud_estoque_eventos (auditoria_id, uid, dev, n, tipo, evento)
    values (p_id, v_uid, p_dev, v_n, v_tipo, ev || jsonb_build_object('st', (extract(epoch from clock_timestamp()) * 1000)::bigint))
    on conflict (auditoria_id, uid) do nothing;
    v_aceitos := v_aceitos || to_jsonb(v_uid);
  end loop;

  insert into public.aud_estoque_aparelhos (auditoria_id, dev, user_id, nome, ultimo_n, visto)
  values (p_id, p_dev, auth.uid(), left(btrim(coalesce(p_nome, '')), 60), v_ultimo, now())
  on conflict (auditoria_id, dev) do update
    set user_id = excluded.user_id, nome = excluded.nome,
        ultimo_n = greatest(public.aud_estoque_aparelhos.ultimo_n, excluded.ultimo_n), visto = now();
  return jsonb_build_object('aceitos', v_aceitos, 'recusados', v_recusados);
end;
$$;
revoke all on function public.aud_estoque_enviar(uuid, text, text, jsonb) from public, anon;
grant execute on function public.aud_estoque_enviar(uuid, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Receber os lançamentos de todos a partir do último lido (p_desde = id do último evento que o aparelho já tem)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.aud_estoque_receber(p_id uuid, p_desde bigint, p_dev text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_lim constant int := 2000;
  v_eventos jsonb;
  v_ultimo bigint;
  v_qtd int;
begin
  if private.aud_estoque_acesso(p_id) is null then
    raise exception 'Você não tem acesso a esta auditoria de estoque.' using errcode = 'P0001';
  end if;
  if p_dev is not null then
    update public.aud_estoque_aparelhos set visto = now()
     where auditoria_id = p_id and dev = p_dev and visto < now() - interval '8 seconds';
  end if;
  select coalesce(jsonb_agg(x.evento || jsonb_build_object('_id', x.id) order by x.id), '[]'::jsonb), max(x.id), count(*)
    into v_eventos, v_ultimo, v_qtd
    from (select ev.id, ev.evento from public.aud_estoque_eventos ev
           where ev.auditoria_id = p_id and ev.id > coalesce(p_desde, 0)
           order by ev.id limit v_lim) x;
  return jsonb_build_object(
    'eventos', v_eventos,
    'ultimo', coalesce(v_ultimo, p_desde, 0),
    'fim', v_qtd < v_lim,
    'situacao', (select e.situacao from public.aud_estoques e where e.id = p_id),
    'equipe', (select coalesce(jsonb_agg(jsonb_build_object('dev', a.dev, 'user', a.nome,
                                                            'visto', (extract(epoch from a.visto) * 1000)::bigint)), '[]'::jsonb)
                 from public.aud_estoque_aparelhos a where a.auditoria_id = p_id),
    'agora', (extract(epoch from now()) * 1000)::bigint);
end;
$$;
revoke all on function public.aud_estoque_receber(uuid, bigint, text) from public, anon;
grant execute on function public.aud_estoque_receber(uuid, bigint, text) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Cancelar (quem audita a loja, com motivo). Nada é apagado: a auditoria e o histórico ficam guardados.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.aud_estoque_cancelar(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if private.aud_estoque_acesso(p_id) is distinct from 'gestor' then
    raise exception 'Só quem audita a loja cancela a auditoria de estoque.' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Explique o motivo do cancelamento (mínimo 5 letras).' using errcode = 'P0001';
  end if;
  update public.aud_estoques
     set situacao = 'cancelada', cancelada_em = now(), cancelada_por = auth.uid(), cancelada_motivo = left(btrim(p_motivo), 300)
   where id = p_id and situacao <> 'cancelada';
end;
$$;
revoke all on function public.aud_estoque_cancelar(uuid, text) from public, anon;
grant execute on function public.aud_estoque_cancelar(uuid, text) to authenticated;
