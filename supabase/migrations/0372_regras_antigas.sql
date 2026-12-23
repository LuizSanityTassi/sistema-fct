-- 0372 — O banco refeito a partir das migrações fica com as mesmas regras de acesso da produção
--
-- Por quê: a migração 0003 diz que as regras da 0002 passaram a usar as funções do esquema `private` e que as sete funções antigas de
-- `public` saíram, mas esse SQL não está no arquivo: foi aplicado só em produção. Um banco montado pelas migrações (homologação,
-- recuperação) ficava com 32 regras presas às funções antigas, que não conferem conta ativa nem os cargos novos.
--
-- Em produção não deve ter o que mudar: as regras já usam `private.*` e as funções antigas já não existem. Se alguma regra ainda
-- estiver na versão antiga, passa a valer a de hoje. Se outro objeto depender de uma função antiga, a migração para sem mudar nada.
-- Funciona com o código antigo e com o novo. Pode rodar de novo.
-- Para desfazer: não se aplica (as funções antigas estão na migração 0002).

-- A função antiga vira a de `private`. A que não depende da linha ganha o (select …) da migração 0051: roda uma vez por consulta.
create or replace function pg_temp.regra_de_hoje(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(t,
    'SELECT public\.(sou_admin|tem_papel)\(', 'SELECT private.\1(', 'g'),
    '\mpublic\.(sou_admin\(\)|tem_papel\(VARIADIC ARRAY\[[^]]*\]\))', '(select private.\1)', 'g'),
    '\mpublic\.(tem_papel|pode_ver_filial|pode_rh_filial|pode_ver_employee|pode_ver_ticket)\(', 'private.\1(', 'g')
$$;

do $$
declare
  caminho constant text := current_setting('search_path');
  p record;
begin
  -- sem caminho de busca, o texto da regra sai sempre com o esquema na frente: dá para saber qual função ela usa
  perform set_config('search_path', '', true);
  for p in
    select pol.polname as nome, n.nspname as esquema, c.relname as tabela,
           pg_get_expr(pol.polqual, pol.polrelid) as usar, pg_get_expr(pol.polwithcheck, pol.polrelid) as conferir
      from pg_policy pol
      join pg_class c on c.oid = pol.polrelid
      join pg_namespace n on n.oid = c.relnamespace
     where concat(pg_get_expr(pol.polqual, pol.polrelid), pg_get_expr(pol.polwithcheck, pol.polrelid))
           ~ '\mpublic\.(sou_admin|tem_papel|pode_ver_filial|pode_rh_filial|pode_ver_employee|pode_ver_ticket)\('
  loop
    execute format('alter policy %I on %I.%I', p.nome, p.esquema, p.tabela)
      || coalesce(' using (' || pg_temp.regra_de_hoje(p.usar) || ')', '')
      || coalesce(' with check (' || pg_temp.regra_de_hoje(p.conferir) || ')', '');
  end loop;
  perform set_config('search_path', caminho, true);
end $$;

drop function if exists
  public.pode_ver_ticket(uuid), public.pode_ver_employee(uuid), public.pode_rh_filial(uuid), public.pode_ver_filial(uuid),
  public.tem_papel(public.app_role[]), public.sou_admin(), public.meu_papel();
