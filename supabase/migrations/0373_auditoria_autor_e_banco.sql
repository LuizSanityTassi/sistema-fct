-- 0373 — A auditoria guarda o nome de quem fez, e o banco registra sozinho as mudanças de acesso, salário e folha
--
-- O que passa a valer:
--   1. Cada linha da trilha guarda também o código, o nome e o e-mail de quem fez, na hora. Excluir um usuário continua soltando o
--      vínculo (user_id fica vazio), mas o nome fica: nas linhas novas e nas antigas, que são preenchidas no momento da exclusão.
--   2. Papel, unidades, telas liberadas, comitê de denúncias, salário e folha: o próprio banco registra quem mudou, com o valor antes
--      e depois, venha a mudança de onde vier. Essas linhas têm origem = 'banco'; as que a tela escreve continuam com origem vazia.
--   3. Só o servidor do portal (chave de serviço) e as funções do banco escrevem na trilha. A leitura não muda.
--
-- ORDEM: publicar o código antes. O código antigo grava a trilha com o login da pessoa, e aqui isso deixa de ser aceito: a operação
-- dele continua funcionando, mas sem o registro da tela. Pode rodar de novo.
-- Para desfazer: grant insert on public.audit_logs to authenticated; create policy audit_ins on public.audit_logs for insert to
-- authenticated with check (user_id = (select auth.uid())); drop trigger t_auditar nas seis tabelas da lista. As colunas podem ficar.

alter table public.audit_logs
  add column if not exists origem text,
  add column if not exists autor_id uuid,
  add column if not exists autor_nome text,
  add column if not exists autor_email text;

comment on column public.audit_logs.origem is 'Vazio: a tela ou a função que fez a mudança. banco: registro automático de private.auditar_linha().';
comment on column public.audit_logs.autor_id is 'Quem fez, guardado na hora. Fica aqui depois que o usuário é excluído e o user_id esvazia.';

create index if not exists audit_logs_autor_excluido_idx on public.audit_logs (autor_id, created_at desc) where user_id is null and autor_id is not null;

-- ---------- quem fez ----------

create or replace function private.auditoria_carimbar_autor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- quem já vem com o autor é linha antiga voltando de um backup: fica como estava
  if new.autor_id is null and new.user_id is not null then
    select p.id, p.nome, p.email into new.autor_id, new.autor_nome, new.autor_email from public.profiles p where p.id = new.user_id;
  end if;
  return new;
end $$;

create or replace trigger t_audit_autor before insert on public.audit_logs
  for each row execute function private.auditoria_carimbar_autor();

create or replace function private.auditoria_guardar_autor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.audit_logs set autor_id = old.id, autor_nome = old.nome, autor_email = old.email where user_id = old.id and autor_id is null;
  return old;
end $$;

create or replace trigger t_profiles_guardar_autor before delete on public.profiles
  for each row execute function private.auditoria_guardar_autor();

-- ---------- o banco registra sozinho ----------

-- Argumentos do gatilho: 1) coluna que vira registro_id; 2) colunas que dizem de quem ou do que é a linha: aparecem mesmo quando não
-- mudam; 3) colunas que não contam como mudança. Se o registro falhar, a mudança também não acontece (é a mesma transação).
create or replace function private.auditar_linha()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  sempre constant text[] := string_to_array(tg_argv[1], ',');
  fora constant text[] := string_to_array(tg_argv[2], ',');
  antes jsonb;
  depois jsonb;
  linha jsonb;
begin
  if tg_op <> 'INSERT' then antes := to_jsonb(old) - fora; end if;
  if tg_op <> 'DELETE' then depois := to_jsonb(new) - fora; end if;
  linha := coalesce(depois, antes);
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, a.value), jsonb_object_agg(n.key, n.value) into antes, depois
      from jsonb_each(depois) n join jsonb_each(antes) a using (key)
     where a.value is distinct from n.value;
    if depois is null then return null; end if;
    select depois || coalesce(jsonb_object_agg(l.key, l.value), '{}') into depois from jsonb_each(linha) l where l.key = any (sempre);
  end if;
  insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_anterior, valor_novo, origem)
  values ((select auth.uid()), case tg_op when 'INSERT' then 'criar' when 'UPDATE' then 'editar' else 'excluir' end,
          tg_table_name, (linha ->> tg_argv[0])::uuid, antes, depois, 'banco');
  return null;
end $$;

do $$
declare t record;
begin
  for t in select * from (values
      ('profiles',              'id',      '',                        'ultimo_acesso,created_at,updated_at'),
      ('user_branch_access',    'user_id', 'branch_id',               ''),
      ('acesso_telas',          'user_id', 'rota',                    'criado_em'),
      ('denuncia_responsaveis', 'user_id', '',                        'liberado_em'),
      ('payroll_records',       'id',      'employee_id,competencia', 'created_at,updated_at'),
      ('employee_salaries',     'id',      'employee_id',             'created_at')) x (tabela, registro, sempre, fora)
  loop
    execute format('create or replace trigger t_auditar after insert or update or delete on public.%I for each row execute function private.auditar_linha(%L, %L, %L)',
      t.tabela, t.registro, t.sempre, t.fora);
  end loop;
end $$;

revoke all on function private.auditoria_carimbar_autor(), private.auditoria_guardar_autor(), private.auditar_linha() from public, anon, authenticated;

-- ---------- quem escreve ----------

drop policy if exists audit_ins on public.audit_logs;
revoke all on public.audit_logs from public, anon, authenticated;
grant select on public.audit_logs to authenticated; -- a regra audit_sel mostra só ao administrador

-- ---------- os históricos do RH e do ponto usam o nome guardado ----------

-- Troca só o trecho do nome: o resto das funções é das áreas de RH e ponto e fica como estiver.
do $$
declare
  t record;
  def text;
begin
  for t in select * from (values
      ('public.rh_historico_funcionario(uuid)', $a$coalesce(nullif(trim(p.nome), ''), 'Sistema')$a$, $d$coalesce(nullif(trim(p.nome), ''), a.autor_nome, 'Sistema')$d$),
      -- a mudança feita pela tela já está lá: o registro automático do banco apareceria em dobro
      ('public.rh_historico_funcionario(uuid)', $a$where (private.sou_admin() or private.tem_papel('rh'))$a$, $d$where a.origem is null and (private.sou_admin() or private.tem_papel('rh'))$d$),
      ('public.ponto_auditoria(uuid, date, date, text, integer, integer)', 'select a.id, a.created_at, a.user_id, a.acao', 'select a.id, a.created_at, a.user_id, a.autor_nome, a.acao'),
      ('public.ponto_auditoria(uuid, date, date, text, integer, integer)', $a$coalesce(p.nome, 'Sistema')$a$, $d$coalesce(p.nome, v.autor_nome, 'Sistema')$d$)) x (funcao, antes, depois)
  loop
    def := pg_get_functiondef(t.funcao::regprocedure);
    if position(t.depois in def) > 0 then continue; end if;
    if position(t.antes in def) = 0 then
      raise warning '% mudou e não tem mais o trecho esperado: ela continua como está, sem o nome guardado', t.funcao;
      continue;
    end if;
    execute replace(def, t.antes, t.depois);
  end loop;
end $$;
