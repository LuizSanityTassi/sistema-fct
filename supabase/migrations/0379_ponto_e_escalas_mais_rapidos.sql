-- 0379 — Ponto e escalas mais rápidos: a mesma pessoa lê as MESMAS linhas, com menos trabalho do banco.
--
-- Antes, para cada marcação, ajuste, justificativa, folga ou linha de escala o banco perguntava de novo "esta pessoa pode ver esta
-- filial?" (até 7 consultas por linha). Contar as marcações chegava a passar de 2 segundos para um gerente, e isso roda no aviso de
-- pendências de toda tela. Agora pergunta uma vez só "quais são as filiais (ou os funcionários) dela" e compara.
--
-- 1. private.filiais_visiveis(): mesma resposta de pode_ver_filial() filial por filial, lida de uma vez. Já era usada por 22 regras.
-- 2. private.funcionarios_do_ponto(): os funcionários que pode_ver_ponto_func() aceitaria.
-- 3. As regras de LEITURA do ponto e das escalas passam a usar as duas. As de gravação não mudam.
--
-- Funciona com o código antigo. Pode rodar de novo. Nenhum dado muda. pode_ver_filial, pode_ponto_filial, pode_ver_ponto_func e
-- escala_acessa continuam existindo: outras regras usam.
-- Desfazer: o bloco em comentário no fim deste arquivo.

create or replace function private.filiais_visiveis()
returns uuid[]
language sql
stable
security definer
set search_path = private, public
as $$
  -- quem não está logado, a conta desativada e o relógio não veem nenhuma
  select coalesce(array_agg(b.id), '{}'::uuid[])
    from public.profiles p
    join public.branches b
      on p.papel::text in ('admin', 'rh', 'ti', 'financeiro')
      or p.admin_sistema
      or (p.papel::text = 'diretor_compras' and current_setting('transaction_read_only') = 'on')
      or b.id = p.branch_id
      or exists (select 1 from public.user_branch_access u where u.user_id = p.id and u.branch_id = b.id)
      or (p.papel::text = 'coordenador' and b.regional = p.regional)
   where p.id = (select auth.uid()) and p.ativo and p.papel::text <> 'relogio';
$$;

create or replace function private.funcionarios_do_ponto()
returns uuid[]
language sql
stable
security definer
set search_path = private, public
as $$
  with eu as (
    select private.sou_admin() or private.tem_papel('rh') as todos,
           private.tem_papel('gerente') as gerente,
           private.filiais_visiveis() as lojas,
           private.filiais_da_coordenacao() as regional,
           private.meu_employee() as sou,
           private.equipe_do_gerente() as equipe
  )
  select coalesce(array_agg(e.id), '{}'::uuid[])
    from public.employees e, eu
   where eu.todos
      -- funcionário sem filial do ponto: o gerente vê, como antes
      or (eu.gerente and (e.ponto_filial_id is null or e.ponto_filial_id = any (eu.lojas)))
      or e.ponto_filial_id = any (eu.regional)
      or e.id = eu.sou
      or e.id = any (eu.equipe);
$$;
revoke all on function private.funcionarios_do_ponto() from public, anon;
grant execute on function private.funcionarios_do_ponto() to authenticated, service_role;

-- ---------- ponto: por filial ----------
alter policy pmar_sel on public.ponto_marcacoes using (
  employee_id = (select private.meu_employee())
  or (select private.sou_admin()) or (select private.tem_papel('rh'))
  or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
  or branch_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or employee_id = any ((select private.equipe_do_gerente())::uuid[])
);
alter policy paj_sel on public.ponto_ajustes using (
  employee_id = (select private.meu_employee())
  or solicitado_por = (select auth.uid())
  or (select private.sou_admin()) or (select private.tem_papel('rh'))
  or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
  or branch_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or employee_id = any ((select private.equipe_do_gerente())::uuid[])
);
alter policy pjus_sel on public.ponto_justificativas using (
  employee_id = (select private.meu_employee())
  or solicitado_por = (select auth.uid())
  or (select private.sou_admin()) or (select private.tem_papel('rh'))
  or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
  or branch_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or employee_id = any ((select private.equipe_do_gerente())::uuid[])
);
alter policy pfec_sel on public.ponto_fechamentos using (
  (select private.sou_admin()) or (select private.tem_papel('rh'))
  or ((select private.tem_papel('gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
  or branch_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or branch_id = (select private.filial_do_func(private.meu_employee()))
);

-- ---------- ponto: por funcionário ----------
alter policy pvin_sel on public.ponto_vinculos using (employee_id = any ((select private.funcionarios_do_ponto())::uuid[]));
alter policy pprg_sel on public.ponto_programacao using (employee_id = any ((select private.funcionarios_do_ponto())::uuid[]));
alter policy paus_sel on public.ponto_ausencias using (employee_id = any ((select private.funcionarios_do_ponto())::uuid[]));
alter policy pban_sel on public.ponto_banco_movimentos using (employee_id = any ((select private.funcionarios_do_ponto())::uuid[]));
alter policy pba_sel on public.ponto_banco_acordos using (employee_id = any ((select private.funcionarios_do_ponto())::uuid[]));
alter policy pesp_sel on public.ponto_fechamento_espelhos using (employee_id = any ((select private.funcionarios_do_ponto())::uuid[]));

-- ---------- escalas ----------
alter policy escfil_sel on public.esc_filiais using (
  (select private.sou_admin()) or (select private.tem_papel('rh'))
  or ((select private.tem_papel('coordenador', 'gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
);
alter policy esccol_sel on public.esc_colaboradores using (
  (select private.sou_admin()) or (select private.tem_papel('rh'))
  or ((select private.tem_papel('coordenador', 'gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
);
alter policy escsim_sel on public.esc_simulacoes using (
  (select private.sou_admin()) or (select private.tem_papel('rh'))
  or ((select private.tem_papel('coordenador', 'gerente')) and branch_id = any ((select private.filiais_visiveis())::uuid[]))
);

-- Como estava:
-- create or replace function private.filiais_visiveis() returns uuid[] language sql stable security definer set search_path = private, public
--   as 'select coalesce(array_agg(b.id), ''{}''::uuid[]) from public.branches b where private.pode_ver_filial(b.id)';
-- alter policy pmar_sel on public.ponto_marcacoes using (employee_id = (select private.meu_employee()) or (select private.pode_ponto_filial(branch_id)) or employee_id = any ((select private.equipe_do_gerente())::uuid[]));
-- alter policy paj_sel on public.ponto_ajustes using (employee_id = (select private.meu_employee()) or solicitado_por = (select auth.uid()) or (select private.pode_ponto_filial(branch_id)) or employee_id = any ((select private.equipe_do_gerente())::uuid[]));
-- alter policy pjus_sel on public.ponto_justificativas using (employee_id = (select private.meu_employee()) or solicitado_por = (select auth.uid()) or (select private.pode_ponto_filial(branch_id)) or employee_id = any ((select private.equipe_do_gerente())::uuid[]));
-- alter policy pfec_sel on public.ponto_fechamentos using ((select private.pode_ponto_filial(branch_id)) or branch_id = (select private.filial_do_func(private.meu_employee())));
-- pvin_sel, pprg_sel, paus_sel, pban_sel, pba_sel, pesp_sel: using ((select private.pode_ver_ponto_func(employee_id)));
-- escfil_sel, esccol_sel, escsim_sel: using (private.escala_acessa(branch_id));
-- drop function private.funcionarios_do_ponto();
