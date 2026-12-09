-- Teste de leitura por papel (manual técnico, 09/12/2026): para cada usuário informado, conta o que o RLS deixa ele ler
-- nas tabelas principais (linhas e, onde há filial, quantas filiais). Só lê: não grava nada. Complementa a
-- private.teste_permissoes (0013), que é de antes dos papéis novos. Roda só pelo banco (schema private, sem acesso pela
-- API). Uso: select private.teste_leitura(array['<uuid>', …]::uuid[]);

create or replace function private.teste_leitura(uids uuid[])
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  uid uuid;
  r jsonb := '{}'::jsonb;
  linha jsonb;
  t record;
  n bigint;
  f bigint;
begin
  perform set_config('role', 'authenticated', true);
  foreach uid in array uids loop
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    linha := '{}'::jsonb;
    for t in select * from (values
      ('employees', 'branch_id'), ('employee_salaries', null), ('payroll_records', null), ('employee_documents', null),
      ('tickets', null), ('ponto_marcacoes', null), ('caixa_diferencas', 'branch_id'), ('caixa_sangrias', 'branch_id'),
      ('fin_lancamentos', null), ('dre_contabil', null), ('conc_pendencias', null), ('vendas_filial_dia', 'branch_id'),
      ('crm_fidelizacao_dia', 'branch_id'), ('click_vendas_dia', 'branch_id'), ('click_produtos_mes', 'branch_id'),
      ('cmp_notas', null), ('it_assets', 'branch_id'), ('audit_logs', null)) as x(tabela, col_filial)
    loop
      if to_regclass('public.' || t.tabela) is null then
        continue;
      end if;
      if t.col_filial is null then
        execute format('select count(*) from public.%I', t.tabela) into n;
        linha := linha || jsonb_build_object(t.tabela, n);
      else
        execute format('select count(*), count(distinct %I) from public.%I', t.col_filial, t.tabela) into n, f;
        linha := linha || jsonb_build_object(t.tabela, n, t.tabela || '_filiais', f);
      end if;
    end loop;
    r := r || jsonb_build_object(uid::text, linha);
  end loop;
  return r;
end $$;

revoke all on function private.teste_leitura(uuid[]) from public, anon, authenticated;
