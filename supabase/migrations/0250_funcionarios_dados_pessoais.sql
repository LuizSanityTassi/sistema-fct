-- 0250 — Dados pessoais do funcionário fora da leitura direta de employees. A regra da tabela libera a linha inteira para quem precisa
-- ver a pessoa (gerente, coordenador, diretor de compras); CPF, PIS, RG, endereço, filiação, raça/cor, título, CNH e observações
-- deixam de ir junto e passam a sair só pelas funções abaixo, que conferem quem pede:
--   rh_dados_pessoais       administrador e RH leem tudo; os outros que abrem a ficha, o CPF mascarado e as observações (o que a
--                           ficha já mostrava a eles)
--   ponto_folha_documentos  CPF e PIS impressos na folha para assinatura: administrador, RH e o gerente da equipe
-- As outras colunas e a gravação continuam como estavam (a RLS decide). Nenhum dado é alterado nem movido.
-- PUBLICAR O CÓDIGO ANTES: "select *" em employees deixa de funcionar para quem está logado (o portal já pede as colunas pelo nome).
-- Daqui em diante: coluna nova em employees precisa de "grant select (coluna)" para authenticated, e função sem security definer não
-- pode citar as colunas fechadas. busca_global citava o CPF e é ajustada aqui: quem a redefinir parte desta versão.
-- Desfazer: grant select on public.employees to anon, authenticated; (as funções podem ficar).

revoke select on public.employees from anon, authenticated;
do $$
declare
  v_pessoais constant text[] := array[
    'cpf', 'observacoes', 'pis', 'nome_mae', 'nome_pai', 'endereco', 'endereco_numero', 'bairro', 'cidade', 'uf', 'cep', 'celular',
    'escolaridade', 'estado_civil', 'rg', 'rg_emissao', 'rg_emissor', 'rg_uf', 'raca_cor', 'titulo_eleitor', 'titulo_zona',
    'titulo_secao', 'cnh', 'cnh_emissao', 'cnh_vencimento', 'cnh_categoria', 'reservista', 'reservista_categoria',
    'horario_trabalho', 'periodo_experiencia', 'adicionais'];
  v_abertas text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_abertas
    from information_schema.columns
   where table_schema = 'public' and table_name = 'employees' and column_name <> all (v_pessoais);
  execute format('grant select (%s) on public.employees to anon, authenticated', v_abertas);
end $$;
comment on table public.employees is 'Os dados pessoais (CPF, RG, endereço, observações…) não são lidos direto: só por rh_dados_pessoais (0250). Coluna nova precisa de grant select para authenticated.';

-- lê passando por cima do fechamento das colunas; quem pode ver a pessoa é conferido pela função pública, que respeita a RLS
create or replace function private.rh_ler_dados_pessoais(p_employee uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.sou_admin()) or (select private.tem_papel('rh'))
              then to_jsonb(e)
              else jsonb_build_object('observacoes', e.observacoes) end
         || jsonb_build_object('cpf_mascarado',
              case when d.cpf = '' then null
                   when char_length(d.cpf) = 11 then '***.***.**' || substr(d.cpf, 9, 1) || '-' || substr(d.cpf, 10)
                   else '***' end)
    from public.employees e
   cross join lateral (select regexp_replace(coalesce(e.cpf, ''), '\D', '', 'g') as cpf) d
   where e.id = p_employee
$$;
revoke all on function private.rh_ler_dados_pessoais(uuid) from public, anon;
grant execute on function private.rh_ler_dados_pessoais(uuid) to authenticated, service_role;

create or replace function public.rh_dados_pessoais(p_employee uuid) returns jsonb
language sql stable set search_path = '' as $$
  select private.rh_ler_dados_pessoais(e.id) from public.employees e where e.id = p_employee
$$;
revoke all on function public.rh_dados_pessoais(uuid) from public, anon;
grant execute on function public.rh_dados_pessoais(uuid) to authenticated;

create or replace function public.ponto_folha_documentos(p_employees uuid[]) returns table (employee_id uuid, cpf text, pis text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.cpf, e.pis from public.employees e where e.id = any (p_employees) and private.gere_ponto_func(e.id)
$$;
revoke all on function public.ponto_folha_documentos(uuid[]) from public, anon;
grant execute on function public.ponto_folha_documentos(uuid[]) to authenticated;

-- busca do portal: quem tem este CPF, só para administrador e RH
create or replace function private.rh_funcionario_do_cpf(p_digitos text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select e.id from public.employees e
   where ((select private.sou_admin()) or (select private.tem_papel('rh')))
     and char_length(p_digitos) = 11 and regexp_replace(coalesce(e.cpf, ''), '\D', '', 'g') = p_digitos
$$;
revoke all on function private.rh_funcionario_do_cpf(text) from public, anon;
grant execute on function private.rh_funcionario_do_cpf(text) to authenticated, service_role;

-- troca só o trecho que lia a coluna fechada e mantém o resto da versão que estiver no banco
do $$
declare
  t record;
  v_def text;
begin
  for t in select * from (values
      ('public.busca_global(text, integer)', $t$regexp_replace(coalesce(e.cpf, ''), '\D', '', 'g') = v_dig$t$, 'e.id in (select private.rh_funcionario_do_cpf(v_dig))'),
      ('private.teste_permissoes(uuid[])', 'set observacoes = observacoes', 'set matricula = matricula')) x (funcao, antes, depois)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    if position(t.depois in v_def) > 0 then continue; end if;
    if position(t.antes in v_def) = 0 then raise exception '% não tem o trecho esperado: ela não pode mais ler as colunas fechadas de employees; ajuste a troca', t.funcao; end if;
    execute replace(v_def, t.antes, t.depois);
  end loop;
end $$;
