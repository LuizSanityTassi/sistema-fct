-- 0195 — Item 6 de "faz os 6 em ordem" (04/12/2026): as duas ações críticas de RH do plano de ação da NGV.
--   • "Implantar banco de horas": regras do banco (prazo de compensação, limites, adicional) e o acordo assinado de
--     cada funcionário. O vencimento das horas (a mais antiga compensa primeiro) é calculado no portal
--     (lib/ponto/banco-regras.ts) a partir dos movimentos que já existem (0069).
--   • "Validar organograma": organograma da empresa montado no portal, ligado aos funcionários do RH, salvo em
--     versões (cada "Salvar" cria uma versão nova; nada é sobrescrito nem apagado).

-- ============================================================================================ banco de horas
-- Uma linha só: as regras valem para a empresa toda.
create table public.ponto_banco_regras (
  id                 boolean primary key default true check (id),
  tipo_acordo        text not null default 'individual' check (tipo_acordo in ('individual', 'coletivo')),
  prazo_meses        smallint not null default 6 check (prazo_meses between 1 and 12),
  limite_positivo_min integer not null default 2400 check (limite_positivo_min between 0 and 60000),
  limite_negativo_min integer not null default 1200 check (limite_negativo_min between 0 and 60000),
  adicional_pct      numeric(5,2) not null default 50 check (adicional_pct between 50 and 200),
  vigente_desde      date,
  observacao         text check (observacao is null or length(observacao) <= 500),
  atualizado_por     uuid references public.profiles(id) on delete set null,
  atualizado_em      timestamptz not null default now()
);
create index ponto_banco_regras_atualizado_por_idx on public.ponto_banco_regras (atualizado_por);
insert into public.ponto_banco_regras (id) values (true);

-- Acordo de banco de horas assinado pelo funcionário (CLT art. 59 §5: acordo individual escrito, compensação em até
-- 6 meses; §2: por acordo ou convenção coletiva, até 1 ano).
create table public.ponto_banco_acordos (
  employee_id    uuid primary key references public.employees(id) on delete cascade,
  tipo           text not null default 'individual' check (tipo in ('individual', 'coletivo')),
  assinado_em    date not null,
  observacao     text check (observacao is null or length(observacao) <= 300),
  registrado_por uuid references public.profiles(id) on delete set null,
  registrado_em  timestamptz not null default now()
);
create index ponto_banco_acordos_registrado_por_idx on public.ponto_banco_acordos (registrado_por);

alter table public.ponto_banco_regras enable row level security;
alter table public.ponto_banco_acordos enable row level security;

create policy pbr_sel on public.ponto_banco_regras for select to authenticated using (true);
create policy pbr_upd on public.ponto_banco_regras for update to authenticated
  using ((select private.admin_ou_rh())) with check ((select private.admin_ou_rh()));

create policy pba_sel on public.ponto_banco_acordos for select to authenticated using ((select private.pode_ver_ponto_func(employee_id)));
create policy pba_ins on public.ponto_banco_acordos for insert to authenticated with check ((select private.admin_ou_rh()));
create policy pba_upd on public.ponto_banco_acordos for update to authenticated
  using ((select private.admin_ou_rh())) with check ((select private.admin_ou_rh()));
create policy pba_del on public.ponto_banco_acordos for delete to authenticated using ((select private.admin_ou_rh()));

-- mudanças nas regras e nos acordos vão para a auditoria (audit_logs). As regras têm chave booleana, por isso uma
-- trigger própria; os acordos usam a mesma dos outros registros do ponto (registro = o funcionário).
create function private.ponto_banco_regras_auditar() returns trigger
language plpgsql security definer set search_path = private, public as $$
begin
  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_anterior, valor_novo)
  values (auth.uid(), 'editar', tg_table_name, null, to_jsonb(old), to_jsonb(new));
  return new;
end $$;
create trigger t_ponto_banco_regras_audit after update on public.ponto_banco_regras
  for each row execute function private.ponto_banco_regras_auditar();
create trigger t_ponto_banco_acordos_audit after insert or update or delete on public.ponto_banco_acordos
  for each row execute function private.ponto_auditar();

-- ============================================================================================ organograma
-- Cada versão guarda a árvore inteira: [{id, pai, titulo, pessoas: [{id, nome, cargo}]}] na ordem de exibição.
-- O nome das pessoas vai junto (foto do momento) para a versão continuar legível depois que alguém sai.
create table public.rh_organograma_versoes (
  id          uuid primary key default gen_random_uuid(),
  versao      integer not null unique check (versao > 0),
  nos         jsonb not null check (jsonb_typeof(nos) = 'array' and jsonb_array_length(nos) between 1 and 1000),
  total_nos   integer not null,
  total_pessoas integer not null,
  observacao  text check (observacao is null or length(observacao) <= 300),
  restaurada_de integer,
  criado_por  uuid references public.profiles(id) on delete set null,
  criado_em   timestamptz not null default now()
);
create index rh_organograma_versoes_criado_por_idx on public.rh_organograma_versoes (criado_por);

alter table public.rh_organograma_versoes enable row level security;
-- lê: admin, RH, gerente e coordenador; grava só pela função (versão nova, nunca altera nem apaga)
create policy rov_sel on public.rh_organograma_versoes for select to authenticated
  using ((select private.sou_admin()) or (select private.tem_papel('rh', 'gerente', 'coordenador')));

create function public.rh_organograma_salvar(p_nos jsonb, p_observacao text, p_restaurada_de integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  nova integer;
  ids text[];
  n jsonb;
  qtd_pessoas integer := 0;
begin
  if not (select private.admin_ou_rh()) then
    raise exception 'Só o administrador e o RH salvam o organograma.' using errcode = '42501';
  end if;
  if p_nos is null or jsonb_typeof(p_nos) <> 'array' or jsonb_array_length(p_nos) = 0 then
    raise exception 'O organograma está vazio.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_nos) > 1000 then
    raise exception 'O organograma passa de 1000 caixas.' using errcode = '22023';
  end if;
  select array_agg(x ->> 'id') into ids from jsonb_array_elements(p_nos) x;
  if (select count(distinct i) from unnest(ids) i) <> array_length(ids, 1) or array_position(ids, null) is not null then
    raise exception 'Caixas com identificação repetida ou vazia.' using errcode = '22023';
  end if;
  for n in select * from jsonb_array_elements(p_nos) loop
    if coalesce(length(trim(n ->> 'titulo')), 0) = 0 or length(n ->> 'titulo') > 120 then
      raise exception 'Toda caixa precisa de um título (até 120 letras).' using errcode = '22023';
    end if;
    if (n ->> 'pai') is not null and not ((n ->> 'pai') = any(ids)) then
      raise exception 'Caixa ligada a uma caixa que não existe.' using errcode = '22023';
    end if;
    if jsonb_typeof(coalesce(n -> 'pessoas', '[]'::jsonb)) <> 'array' then
      raise exception 'Pessoas inválidas.' using errcode = '22023';
    end if;
    qtd_pessoas := qtd_pessoas + jsonb_array_length(coalesce(n -> 'pessoas', '[]'::jsonb));
  end loop;
  perform pg_advisory_xact_lock(hashtext('rh_organograma_versoes'));
  select coalesce(max(versao), 0) + 1 into nova from public.rh_organograma_versoes;
  insert into public.rh_organograma_versoes (versao, nos, total_nos, total_pessoas, observacao, restaurada_de, criado_por)
  values (nova, p_nos, jsonb_array_length(p_nos), qtd_pessoas, nullif(trim(p_observacao), ''), p_restaurada_de, auth.uid());
  return nova;
end;
$$;
revoke execute on function public.rh_organograma_salvar(jsonb, text, integer) from public, anon;
grant execute on function public.rh_organograma_salvar(jsonb, text, integer) to authenticated;
