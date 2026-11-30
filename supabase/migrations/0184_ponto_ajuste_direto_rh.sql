-- Ajuste direto do RH/DP (pedido do Luiz, 30/11/2026): o RH entra e corrige o ponto de outro colaborador sem pedido do
-- funcionário e sem segunda aprovação. Fica tudo registrado do mesmo jeito: o ajuste nasce "aprovado", com quem fez,
-- quando, o motivo e o horário antes e depois; a marcação original não é apagada, só anulada.
-- Travas: só RH e admin; o próprio ponto continua passando por pedido e aprovação de outra pessoa (menos o admin);
-- mês fechado só o admin, com o motivo da exceção.
create or replace function public.ponto_ajuste_direto(
  p_employee uuid,
  p_data date,
  p_acao text,
  p_tipo text,
  p_marcacao uuid,
  p_horario timestamptz,
  p_motivo_tipo text,
  p_motivo text,
  p_motivo_fechado text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  admin boolean := private.sou_admin();
  v_branch uuid;
  v_tipo text;
  v_id uuid;
  original public.ponto_marcacoes;
begin
  if not private.admin_ou_rh() then
    raise exception 'Só o RH e o administrador corrigem o ponto direto.' using errcode = 'P0001';
  end if;
  if p_employee is null or p_data is null then raise exception 'Informe o funcionário e o dia.' using errcode = 'P0001'; end if;
  if not admin and p_employee = private.meu_employee() then
    raise exception 'O seu próprio ponto passa por pedido e aprovação de outra pessoa.' using errcode = 'P0001';
  end if;
  if p_acao is null or p_acao not in ('incluir', 'alterar', 'anular') then raise exception 'Escolha o que fazer.' using errcode = 'P0001'; end if;
  if coalesce(length(btrim(p_motivo)), 0) < 3 then raise exception 'Explique o motivo do ajuste.' using errcode = 'P0001'; end if;

  select ponto_filial_id into v_branch from public.employees where id = p_employee;
  if v_branch is null then raise exception 'Funcionário não encontrado ou sem filial do ponto.' using errcode = 'P0001'; end if;

  if p_acao in ('alterar', 'anular') then
    select * into original from public.ponto_marcacoes where id = p_marcacao for update;
    if original.id is null or original.anulada or original.employee_id <> p_employee then
      raise exception 'A marcação não existe mais, já foi anulada ou é de outro funcionário.' using errcode = 'P0001';
    end if;
  end if;
  if p_acao in ('incluir', 'alterar') then
    if p_horario is null then raise exception 'Informe o horário certo.' using errcode = 'P0001'; end if;
    if p_horario > now() then raise exception 'O horário não pode estar no futuro.' using errcode = 'P0001'; end if;
    if (p_horario at time zone 'America/Sao_Paulo')::date not in (p_data, p_data + 1) then
      raise exception 'O horário precisa ser do dia escolhido (ou da madrugada seguinte).' using errcode = 'P0001';
    end if;
  end if;
  v_tipo := case when p_acao = 'incluir' then p_tipo else original.tipo end;
  if v_tipo is null then raise exception 'Escolha o tipo da marcação.' using errcode = 'P0001'; end if;

  if private.ponto_mes_fechado(v_branch, p_data)
     or (original.id is not null and private.ponto_mes_fechado(original.branch_id, (original.momento at time zone 'America/Sao_Paulo')::date)) then
    if not admin or coalesce(btrim(p_motivo_fechado), '') = '' then
      raise exception 'O ponto deste mês está fechado: só o administrador corrige, informando o motivo.' using errcode = 'P0001';
    end if;
    perform set_config('ponto.liberar', 'on', true);
  end if;
  perform set_config('ponto.motivo', left(coalesce(nullif(btrim(p_motivo_fechado), ''), 'Ajuste direto do RH: ' || btrim(p_motivo)), 300), true);

  insert into public.ponto_ajustes (employee_id, branch_id, data, acao, tipo_marcacao, marcacao_id, horario_original, horario_solicitado,
                                    motivo_tipo, motivo, status, solicitado_por, decidido_por, decidido_em, resposta)
  values (p_employee, v_branch, p_data, p_acao, v_tipo, original.id, original.momento, case when p_acao = 'anular' then null else p_horario end,
          p_motivo_tipo, btrim(p_motivo), 'aprovado', auth.uid(), auth.uid(), now(), 'Correção direta do RH/DP, sem pedido do funcionário.')
  returning id into v_id;

  if original.id is not null then
    update public.ponto_marcacoes
       set anulada = true, anulada_por = auth.uid(), anulada_em = now(), anulada_motivo = left('Ajuste direto do RH: ' || btrim(p_motivo), 300)
     where id = original.id;
  end if;
  if p_acao in ('incluir', 'alterar') then
    insert into public.ponto_marcacoes (employee_id, branch_id, momento, tipo, metodo, origem, registrado_por, ajuste_id)
    values (p_employee, v_branch, p_horario, v_tipo, 'ajuste', 'ajuste', auth.uid(), v_id);
  end if;

  perform set_config('ponto.liberar', '', true);
  perform set_config('ponto.motivo', '', true);
  return v_id;
end $$;

revoke all on function public.ponto_ajuste_direto(uuid, date, text, text, uuid, timestamptz, text, text, text) from public, anon;
grant execute on function public.ponto_ajuste_direto(uuid, date, text, text, uuid, timestamptz, text, text, text) to authenticated;
