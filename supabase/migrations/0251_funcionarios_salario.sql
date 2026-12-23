-- 0251 — Mudar o salário numa gravação só. A tela fazia três passos soltos (ler o de hoje, encerrar, incluir o novo): se o último
-- falhasse, a pessoa ficava sem salário a partir do dia seguinte e saía da folha. A função encerra e abre na mesma transação, uma
-- mudança por vez em cada pessoa. E dois ajustes no mesmo dia deixam de empatar em employee_current_salary: vale o que está em aberto.
-- Funciona com o código antigo, que não usa a função. Nenhum dado é alterado.
-- Desfazer: drop function public.rh_definir_salario(uuid, numeric, date); (a visão pode ficar).

create or replace view public.employee_current_salary with (security_invoker = true) as
select distinct on (employee_id) employee_id, salario, vigencia_inicio, origem
  from public.employee_salaries
 where vigencia_fim is null or vigencia_fim >= current_date
 order by employee_id, (vigencia_fim is null) desc, vigencia_inicio desc, vigencia_fim desc, created_at desc;

/* Devolve o que mudou, ou nulo se o salário já era esse. O primeiro salário vale desde a admissão; os outros, desde hoje, ou desde a
   admissão se ela ainda não chegou. */
create or replace function public.rh_definir_salario(p_employee uuid, p_salario numeric, p_admissao date default null) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_novo     constant numeric := round(p_salario, 2);
  v_hoje     constant date := (now() at time zone 'America/Sao_Paulo')::date;
  v_primeiro boolean;
  v_anterior numeric;
  v_inicio   date;
begin
  if not ((select private.sou_admin()) or (select private.tem_papel('rh'))) then
    raise exception 'Você não tem permissão para mudar salário.' using errcode = '42501';
  end if;
  if v_novo is null or v_novo < 0 then raise exception 'Salário inválido.'; end if;
  perform 1 from public.employees where id = p_employee for update;
  if not found then raise exception 'Funcionário não encontrado.'; end if;

  select s.salario into v_anterior from public.employee_current_salary s where s.employee_id = p_employee;
  if v_anterior = v_novo then return null; end if;

  v_primeiro := not exists (select 1 from public.employee_salaries s where s.employee_id = p_employee);
  v_inicio := case when v_primeiro then coalesce(p_admissao, v_hoje)
                   else greatest(v_hoje, (select max(s.vigencia_inicio) from public.employee_salaries s where s.employee_id = p_employee and s.vigencia_fim is null)) end;
  update public.employee_salaries set vigencia_fim = v_inicio where employee_id = p_employee and vigencia_fim is null;
  insert into public.employee_salaries (employee_id, salario, vigencia_inicio, origem)
  values (p_employee, v_novo, v_inicio, case when v_primeiro then 'Cadastro' else 'Alteração manual no cadastro' end);
  return jsonb_build_object('anterior', v_anterior, 'salario', v_novo, 'vigencia_inicio', v_inicio);
end $$;
revoke all on function public.rh_definir_salario(uuid, numeric, date) from public, anon;
grant execute on function public.rh_definir_salario(uuid, numeric, date) to authenticated;
