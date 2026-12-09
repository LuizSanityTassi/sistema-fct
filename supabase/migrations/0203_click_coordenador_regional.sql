-- Indicadores do Click por coordenador (manual técnico, 09/12/2026): o coordenador passa a ver só as filiais da regional
-- dele, como já acontece nas vendas e no CRM desde a 0180. As tabelas do Click (0188 e 0191) tinham nascido com o
-- coordenador lendo todas as filiais. Administrador, financeiro e contador (e compras, nos produtos) continuam vendo
-- tudo; gerente segue só a(s) loja(s) dele. Só troca regras de leitura; nenhum dado muda.

do $$
declare
  t record;
begin
  for t in select * from (values
    ('click_vendas_dia', 'clickv_sel', '''financeiro'', ''contador'''),
    ('click_linhas_mes', 'clickl_sel', '''financeiro'', ''contador'''),
    ('click_estoque', 'clicke_sel', '''financeiro'', ''contador'''),
    ('click_estoque_mes', 'clickem_sel', '''financeiro'', ''contador'''),
    ('click_produtos', 'clickp_sel', '''financeiro'', ''contador'', ''compras'''),
    ('click_produtos_mes', 'clickpm_sel', '''financeiro'', ''contador'', ''compras''')) as x(tabela, politica, papeis)
  loop
    execute format(
      'alter policy %I on public.%I using ((select private.sou_admin()) or (select private.tem_papel(%s))'
      ' or branch_id = any ((select private.filiais_da_coordenacao())::uuid[])'
      ' or ((select private.tem_papel(''gerente'')) and branch_id = any ((select private.filiais_visiveis())::uuid[])))',
      t.politica, t.tabela, t.papeis);
  end loop;
end $$;
