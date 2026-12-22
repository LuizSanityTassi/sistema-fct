-- 0261 — Mês fechado do ponto: a trava olha o que muda de verdade, e o fechamento guarda o espelho
--
-- O que muda:
--   1. A trava confere todos os meses que a mudança alcança, antes e depois dela. Mudar a data de uma ausência ou de uma escala não
--      tira mais nada de um mês fechado, e ausência que termina num mês fechado é recusada. Encurtar férias que começaram num mês
--      fechado passa, quando só mudam dias de meses abertos (o RH precisa registrar o retorno antecipado).
--   2. Quem trocou de filial continua travado pelo fechamento que contou a pessoa (saldo lançado ou espelho guardado), além do
--      fechamento da filial de hoje.
--   3. No turno que vira o mês, a saída da madrugada do dia 1º conta no dia em que o turno começou, como no espelho. Corrigir essa
--      marcação com o mês anterior fechado passa a ser do administrador, com motivo. A batida no relógio nunca é travada.
--   4. O fechamento guarda o espelho de cada pessoa como estava (ponto_fechamento_espelhos); reabrir o mês apaga a cópia. A tela só
--      usa essa cópia com o recurso ponto_espelho_congelado ligado; desligado, o espelho continua sendo calculado na hora.
--
-- Funciona com o código antigo: ponto_fechar_mes continua aceitando os quatro valores de antes (fecha sem guardar o espelho). As
-- outras funções mantêm a assinatura. Pode rodar de novo.
-- Para desfazer: recriar as funções como estavam nas migrações 0070, 0156, 0184 e 0196 (ponto_fechar_mes com quatro valores, depois
-- de apagar a de cinco). A tabela pode ficar. private.ponto_mes_fechado continua como estava; só deixou de ser usada aqui.

-- ---------------------------------------------------------------------------------------------- espelho guardado
create table if not exists public.ponto_fechamento_espelhos (
  fechamento_id uuid not null references public.ponto_fechamentos (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  competencia date not null,
  dados jsonb not null,
  gravado_em timestamptz not null default now(),
  primary key (fechamento_id, employee_id)
);
comment on table public.ponto_fechamento_espelhos is 'Espelho de cada pessoa como estava quando o mês foi fechado. Existe só para mês fechado: ponto_fechar_mes grava e ponto_reabrir_mes apaga.';
create index if not exists ponto_fechamento_espelhos_employee_idx on public.ponto_fechamento_espelhos (employee_id, competencia);
alter table public.ponto_fechamento_espelhos enable row level security;
drop policy if exists pesp_sel on public.ponto_fechamento_espelhos;
create policy pesp_sel on public.ponto_fechamento_espelhos for select to authenticated using ((select private.pode_ver_ponto_func(employee_id)));
revoke all on public.ponto_fechamento_espelhos from public, anon, authenticated;
grant select on public.ponto_fechamento_espelhos to authenticated;
grant all on public.ponto_fechamento_espelhos to service_role;

-- ---------------------------------------------------------------------------------------------- a trava
-- Primeiro mês fechado em que `p_antes` e `p_depois` são diferentes, ou nulo. Vale o fechamento da filial da linha, da filial de
-- hoje da pessoa e o que já contou a pessoa naquele mês. Com ponto.liberar ligado (exceção do administrador) nada está travado.
create or replace function private.ponto_mes_travado(p_employee uuid, p_filial uuid, p_antes daterange, p_depois daterange)
 returns date language sql stable security definer set search_path = '' as $$
  select min(f.competencia)
    from public.ponto_fechamentos f
    cross join lateral (select daterange(f.competencia, (f.competencia + interval '1 month')::date) as mes) m
   where f.status = 'fechado'
     and coalesce(current_setting('ponto.liberar', true), '') <> 'on'
     and p_antes * m.mes <> p_depois * m.mes
     and (f.branch_id = p_filial
          or f.branch_id = (select e.ponto_filial_id from public.employees e where e.id = p_employee)
          or exists (select 1 from public.ponto_banco_movimentos b where b.fechamento_id = f.id and b.employee_id = p_employee)
          or exists (select 1 from public.ponto_fechamento_espelhos x where x.fechamento_id = f.id and x.employee_id = p_employee));
$$;
revoke all on function private.ponto_mes_travado(uuid, uuid, daterange, daterange) from public, anon, authenticated;

-- Dias que uma linha ocupa no ponto: o dia da marcação (horário de Brasília), o dia da linha ou o período inteiro.
create or replace function private.ponto_dias_da_linha(p_linha jsonb)
 returns daterange language sql stable set search_path = '' as $$
  select case when d.de is null then 'empty' else daterange(d.de, greatest(d.de, d.ate), '[]') end
    from (select coalesce(((p_linha ->> 'momento')::timestamptz at time zone 'America/Sao_Paulo')::date, (p_linha ->> 'data')::date, (p_linha ->> 'inicio')::date) as de,
                 (p_linha ->> 'fim')::date as ate) d;
$$;
revoke all on function private.ponto_dias_da_linha(jsonb) from public, anon, authenticated;

create or replace function private.ponto_travar_fechado()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'private', 'public'
as $function$
declare
  antes jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  depois jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  dias_antes daterange := private.ponto_dias_da_linha(antes);
  dias_depois daterange := private.ponto_dias_da_linha(depois);
  mes date;
begin
  -- o saldo do fechamento é lançado pelo próprio fechamento
  if tg_table_name = 'ponto_banco_movimentos' and coalesce(depois, antes) ->> 'tipo' = 'fechamento' then return coalesce(new, old); end if;
  -- pedido de ajuste: só a decisão mexe no ponto
  if tg_table_name = 'ponto_ajustes' and depois ->> 'status' = antes ->> 'status' then return new; end if;

  if tg_op = 'UPDATE' and depois - 'inicio' - 'fim' = antes - 'inicio' - 'fim' then
    -- mudou só o período: contam os dias que entraram ou saíram
    mes := private.ponto_mes_travado((depois ->> 'employee_id')::uuid, (depois ->> 'branch_id')::uuid, dias_antes, dias_depois);
  else
    mes := coalesce(
      private.ponto_mes_travado((antes ->> 'employee_id')::uuid, (antes ->> 'branch_id')::uuid, dias_antes, 'empty'),
      private.ponto_mes_travado((depois ->> 'employee_id')::uuid, (depois ->> 'branch_id')::uuid, 'empty', dias_depois));
  end if;
  if mes is not null then
    raise exception 'Ponto de % fechado. Peça ao administrador para reabrir o mês (com motivo).', to_char(mes, 'MM/YYYY') using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $function$;

-- ---------------------------------------------------------------------------------------------- correção de marcação
-- Dias de trabalho que mudam quando uma marcação sai (p_sem) e outra entra (p_mais_*). Compara os turnos antes e depois: a saída
-- das 06:00 do dia 1º muda o dia 31, em que o turno começou.
create or replace function private.ponto_dias_da_marcacao(p_employee uuid, p_sem uuid, p_mais_momento timestamptz, p_mais_tipo text)
 returns setof date language sql stable security definer set search_path = '' as $$
  with janela as (
    select min(x.m) - interval '3 days' as de, max(x.m) + interval '2 days' as ate
      from (select p_mais_momento as m union all select m.momento from public.ponto_marcacoes m where m.id = p_sem) x
  ), antes as (
    select t.momento, t.tipo, t.dia from janela j, private.ponto_turnos(p_employee, j.de, j.ate) t
  ), depois as (
    select t.momento, t.tipo, t.dia from janela j, private.ponto_turnos(p_employee, j.de, j.ate, p_sem, p_mais_momento, p_mais_tipo) t
  )
  select distinct u.dia from ((table antes except all table depois) union all (table depois except all table antes)) u order by 1;
$$;
revoke all on function private.ponto_dias_da_marcacao(uuid, uuid, timestamptz, text) from public, anon, authenticated;

-- Antes de corrigir uma marcação: se a correção muda um mês fechado, só o administrador passa, com o motivo da exceção, e a trava
-- fica aberta só até o fim da função que chamou. A dica "motivo_fechado" diz à tela que falta esse motivo.
create or replace function private.ponto_liberar_correcao(
  p_employee uuid, p_filial uuid, p_data date, p_motivo_fechado text,
  p_sem uuid default null, p_mais_momento timestamptz default null, p_mais_tipo text default null)
 returns void language plpgsql security definer set search_path = '' as $$
declare
  v_mes date;
  v_turno date;
begin
  select min(private.ponto_mes_travado(p_employee, x.filial, 'empty', daterange(x.dia, x.dia, '[]'))) into v_mes
    from (select p_filial as filial, p_data as dia
          union all
          select p_filial, (p_mais_momento at time zone 'America/Sao_Paulo')::date where p_mais_momento is not null
          union all
          select m.branch_id, (m.momento at time zone 'America/Sao_Paulo')::date from public.ponto_marcacoes m where m.id = p_sem) x;
  if v_mes is null then
    select d.dia, private.ponto_mes_travado(p_employee, p_filial, 'empty', daterange(d.dia, d.dia, '[]')) into v_turno, v_mes
      from private.ponto_dias_da_marcacao(p_employee, p_sem, p_mais_momento, p_mais_tipo) as d(dia)
     where private.ponto_mes_travado(p_employee, p_filial, 'empty', daterange(d.dia, d.dia, '[]')) is not null
     order by d.dia
     limit 1;
  end if;
  if v_mes is null then return; end if;
  if not private.sou_admin() or coalesce(btrim(p_motivo_fechado), '') = '' then
    raise exception '%', case
        when v_turno is null then format('O ponto de %s está fechado: só o administrador muda, informando o motivo.', to_char(v_mes, 'MM/YYYY'))
        else format('Esta marcação é do turno que começou em %s, e o ponto de %s está fechado: só o administrador muda, informando o motivo.', to_char(v_turno, 'DD/MM/YYYY'), to_char(v_mes, 'MM/YYYY'))
      end using errcode = 'P0001', hint = 'motivo_fechado';
  end if;
  perform set_config('ponto.liberar', 'on', true);
end $$;
revoke all on function private.ponto_liberar_correcao(uuid, uuid, date, text, uuid, timestamptz, text) from public, anon, authenticated;

create or replace function public.ponto_ajuste_direto(p_employee uuid, p_data date, p_acao text, p_tipo text, p_marcacao uuid, p_horario timestamp with time zone, p_motivo_tipo text, p_motivo text, p_motivo_fechado text default null::text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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

  perform private.ponto_liberar_correcao(p_employee, v_branch, p_data, p_motivo_fechado, original.id, case when p_acao <> 'anular' then p_horario end, v_tipo);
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
end $function$;

create or replace function public.ponto_decidir_ajuste(p_id uuid, p_aprovar boolean, p_resposta text, p_motivo_fechado text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  a public.ponto_ajustes;
  original public.ponto_marcacoes;
  admin boolean := private.sou_admin();
begin
  select * into a from public.ponto_ajustes where id = p_id for update;
  if a.id is null then raise exception 'Pedido não encontrado.' using errcode = 'P0001'; end if;
  if a.status <> 'pendente' then raise exception 'Este pedido já foi decidido.' using errcode = 'P0001'; end if;
  if not (private.pode_rh_filial(a.branch_id) or private.gerencio_func(a.employee_id)) then raise exception 'Só o gestor da filial, o RH ou o administrador decidem.' using errcode = 'P0001'; end if;
  if not admin and (a.solicitado_por = auth.uid() or a.employee_id = private.meu_employee()) then
    raise exception 'Você não pode decidir um pedido seu ou do seu próprio ponto.' using errcode = 'P0001';
  end if;
  if not p_aprovar and coalesce(btrim(p_resposta), '') = '' then raise exception 'Diga o motivo da recusa.' using errcode = 'P0001'; end if;

  if p_aprovar and a.marcacao_id is not null then
    select * into original from public.ponto_marcacoes where id = a.marcacao_id for update;
    if original.id is null or original.anulada or original.employee_id <> a.employee_id then
      raise exception 'A marcação original não existe mais, já foi anulada ou é de outro funcionário.' using errcode = 'P0001';
    end if;
  end if;
  -- recusar não muda marcação: aí só conta o dia do pedido
  perform private.ponto_liberar_correcao(a.employee_id, a.branch_id, a.data, p_motivo_fechado, original.id,
                                         case when p_aprovar and a.acao in ('incluir', 'alterar') then a.horario_solicitado end, coalesce(a.tipo_marcacao, original.tipo));
  perform set_config('ponto.motivo', left(coalesce(nullif(btrim(p_motivo_fechado), ''), 'Ajuste: ' || a.motivo), 300), true);

  if p_aprovar then
    if original.id is not null then
      update public.ponto_marcacoes
         set anulada = true, anulada_por = auth.uid(), anulada_em = now(), anulada_motivo = left('Ajuste aprovado: ' || a.motivo, 300)
       where id = original.id;
    end if;
    if a.acao in ('incluir', 'alterar') then
      insert into public.ponto_marcacoes (employee_id, branch_id, momento, tipo, metodo, origem, registrado_por, ajuste_id)
      values (a.employee_id, a.branch_id, a.horario_solicitado, coalesce(a.tipo_marcacao, original.tipo), 'ajuste', 'ajuste', auth.uid(), a.id);
    end if;
  end if;
  update public.ponto_ajustes
     set status = case when p_aprovar then 'aprovado' else 'recusado' end, decidido_por = auth.uid(), decidido_em = now(), resposta = nullif(btrim(p_resposta), '')
   where id = a.id;
  perform set_config('ponto.liberar', '', true);
  perform set_config('ponto.motivo', '', true);
end $function$;

create or replace function public.ponto_decidir_justificativa(p_id uuid, p_decisao text, p_resposta text, p_motivo_fechado text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  j public.ponto_justificativas;
  admin boolean := private.sou_admin();
  aus uuid;
  mes date;
begin
  if p_decisao is null or p_decisao not in ('abonar', 'registrar', 'recusar') then
    raise exception 'Decisão inválida.' using errcode = 'P0001';
  end if;
  select * into j from public.ponto_justificativas where id = p_id for update;
  if j.id is null then raise exception 'Justificativa não encontrada.' using errcode = 'P0001'; end if;
  if j.status <> 'pendente' then raise exception 'Esta justificativa já foi decidida.' using errcode = 'P0001'; end if;
  if not (private.pode_rh_filial(j.branch_id) or private.gerencio_func(j.employee_id)) then
    raise exception 'Só o gestor da filial, o RH ou o administrador decidem.' using errcode = 'P0001';
  end if;
  if not admin and (j.solicitado_por = auth.uid() or j.employee_id = private.meu_employee()) then
    raise exception 'Você não pode decidir uma justificativa sua ou do seu próprio ponto.' using errcode = 'P0001';
  end if;
  if p_decisao = 'recusar' and coalesce(btrim(p_resposta), '') = '' then
    raise exception 'Diga o motivo da recusa.' using errcode = 'P0001';
  end if;

  mes := private.ponto_mes_travado(j.employee_id, j.branch_id, 'empty', daterange(j.inicio, j.fim, '[]'));
  if mes is not null then
    if not admin or coalesce(btrim(p_motivo_fechado), '') = '' then
      raise exception 'O ponto de % está fechado: só o administrador decide, informando o motivo.', to_char(mes, 'MM/YYYY') using errcode = 'P0001', hint = 'motivo_fechado';
    end if;
    perform set_config('ponto.liberar', 'on', true);
  end if;
  perform set_config('ponto.motivo', left(coalesce(nullif(btrim(p_motivo_fechado), ''), 'Justificativa: ' || j.motivo), 300), true);

  if p_decisao = 'abonar' then
    if exists (select 1 from public.ponto_ausencias a where a.employee_id = j.employee_id and a.inicio <= j.fim and a.fim >= j.inicio) then
      raise exception 'Já existe uma ausência lançada nesse período. Remova a outra antes de abonar, ou aceite sem abonar.' using errcode = 'P0001';
    end if;
    insert into public.ponto_ausencias (employee_id, tipo, inicio, fim, observacao, registrado_por)
    values (
      j.employee_id,
      case j.motivo_tipo when 'atestado_medico' then 'atestado' when 'licenca' then 'licenca' else 'abono' end,
      j.inicio,
      j.fim,
      left('Justificativa do colaborador: ' || j.motivo, 300),
      auth.uid()
    )
    returning id into aus;
  end if;

  update public.ponto_justificativas
     set status = case when p_decisao = 'recusar' then 'recusado' else 'aprovado' end,
         efeito = case when p_decisao = 'recusar' then null else p_decisao end,
         ausencia_id = aus,
         decidido_por = auth.uid(),
         decidido_em = now(),
         resposta = nullif(btrim(p_resposta), '')
   where id = j.id;
  perform set_config('ponto.liberar', '', true);
  perform set_config('ponto.motivo', '', true);
end $function$;

-- ---------------------------------------------------------------------------------------------- fechar e reabrir com o espelho
-- A de quatro valores sai na mesma transação em que entra a de cinco: com as duas, a chamada do código antigo ficaria ambígua.
drop function if exists public.ponto_fechar_mes(date, uuid, jsonb, jsonb);
create or replace function public.ponto_fechar_mes(p_competencia date, p_branch uuid, p_resumo jsonb, p_saldos jsonb, p_espelhos jsonb default null)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  f public.ponto_fechamentos;
  s jsonb;
begin
  if not private.admin_ou_rh() then raise exception 'Só Administrador e RH fecham o ponto.' using errcode = 'P0001'; end if;
  if extract(day from p_competencia) <> 1 then raise exception 'Competência inválida.' using errcode = 'P0001'; end if;
  select * into f from public.ponto_fechamentos where competencia = p_competencia and branch_id = p_branch for update;
  if f.id is not null and f.status = 'fechado' then raise exception 'Este mês já está fechado para esta filial.' using errcode = 'P0001'; end if;
  perform set_config('ponto.liberar', 'on', true);
  if f.id is null then
    insert into public.ponto_fechamentos (competencia, branch_id, status, resumo, fechado_por, fechado_em)
    values (p_competencia, p_branch, 'fechado', p_resumo, auth.uid(), now()) returning * into f;
  else
    delete from public.ponto_banco_movimentos where fechamento_id = f.id;
    update public.ponto_fechamentos set status = 'fechado', resumo = p_resumo, fechado_por = auth.uid(), fechado_em = now() where id = f.id returning * into f;
  end if;
  for s in select * from jsonb_array_elements(coalesce(p_saldos, '[]'::jsonb)) loop
    if (s ->> 'minutos')::int <> 0 then
      if not exists (select 1 from public.employees e where e.id = (s ->> 'employee_id')::uuid) then continue; end if;
      insert into public.ponto_banco_movimentos (employee_id, data, minutos, tipo, descricao, fechamento_id, registrado_por)
      values ((s ->> 'employee_id')::uuid, (p_competencia + interval '1 month - 1 day')::date, (s ->> 'minutos')::int, 'fechamento',
              'Saldo do mês ' || to_char(p_competencia, 'MM/YYYY'), f.id, auth.uid());
    end if;
  end loop;
  insert into public.ponto_fechamento_espelhos (fechamento_id, employee_id, competencia, dados)
  select f.id, e.id, f.competencia, x.v -> 'dados'
    from jsonb_array_elements(coalesce(p_espelhos, '[]'::jsonb)) as x (v)
    join public.employees e on e.id = (x.v ->> 'employee_id')::uuid
   where jsonb_typeof(x.v -> 'dados') = 'object'
  on conflict do nothing;
  perform set_config('ponto.liberar', '', true);
  return f.id;
end $function$;
revoke all on function public.ponto_fechar_mes(date, uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.ponto_fechar_mes(date, uuid, jsonb, jsonb, jsonb) to authenticated, service_role;

create or replace function public.ponto_reabrir_mes(p_id uuid, p_motivo text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not private.sou_admin() then raise exception 'Só o administrador reabre um mês fechado.' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'Diga o motivo da reabertura.' using errcode = 'P0001'; end if;
  perform set_config('ponto.liberar', 'on', true);
  perform set_config('ponto.motivo', left(p_motivo, 300), true);
  delete from public.ponto_banco_movimentos where fechamento_id = p_id;
  delete from public.ponto_fechamento_espelhos where fechamento_id = p_id;
  update public.ponto_fechamentos set status = 'reaberto', reaberto_por = auth.uid(), reaberto_em = now(), motivo_reabertura = left(p_motivo, 500)
   where id = p_id and status = 'fechado';
  if not found then raise exception 'Fechamento não encontrado ou já reaberto.' using errcode = 'P0001'; end if;
  perform set_config('ponto.liberar', '', true);
  perform set_config('ponto.motivo', '', true);
end $function$;
