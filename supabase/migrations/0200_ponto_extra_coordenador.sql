-- 0200 — "Liberar extra" na ficha do funcionário (pedido do Luiz, 09/12/2026).
-- A pessoa bate a saída normal no fim do turno e, para fazer a extra, bate a ENTRADA EXTRA e a SAÍDA EXTRA no relógio.
-- Quem libera é o coordenador da regional (só funcionários das filiais da regional dele), o administrador e o diretor de
-- compras (todas as filiais); o RH/DP continua liberando. Basta escolher o dia (ou um período): não precisa mais de chamado.
-- Cada dia liberado vale uma entrada extra (com a saída dela), como antes.

-- 1) a liberação pode vir sem chamado, com uma observação
alter table public.ponto_extras_liberadas alter column ticket_id drop not null;
alter table public.ponto_extras_liberadas add column observacao text check (char_length(observacao) <= 300);
-- sem chamado: uma liberação por pessoa e dia
create unique index ponto_extras_uma_por_dia_sem_chamado on public.ponto_extras_liberadas (employee_id, dia)
  where cancelado_em is null and ticket_id is null;
create index ponto_extras_employee_dia_idx on public.ponto_extras_liberadas (employee_id, dia);

-- 2) quem pode liberar a extra deste funcionário
create or replace function private.pode_liberar_extra(emp uuid) returns boolean
language sql stable security definer set search_path = private, public as $$
  select private.sou_admin()
      or private.tem_papel('rh', 'diretor_compras')
      or exists (select 1 from public.employees e
                  where e.id = emp
                    and (e.branch_id = any (private.filiais_da_coordenacao()) or e.ponto_filial_id = any (private.filiais_da_coordenacao())));
$$;
revoke all on function private.pode_liberar_extra(uuid) from public, anon;
grant execute on function private.pode_liberar_extra(uuid) to authenticated;

-- 3) o coordenador vê os funcionários das filiais da regional dele; o diretor de compras vê todos (para abrir a ficha e liberar)
drop policy emp_sel on public.employees;
create policy emp_sel on public.employees for select to authenticated using (
  (select private.sou_admin())
  or (select private.tem_papel('rh', 'diretor_compras'))
  or ((select private.tem_papel('gerente'))
      and (branch_id = any ((select private.filiais_visiveis())::uuid[]) or ponto_filial_id = any ((select private.filiais_visiveis())::uuid[])))
  or id = any ((select private.equipe_do_gerente())::uuid[])
  or branch_id = any ((select private.filiais_da_coordenacao())::uuid[])
  or ponto_filial_id = any ((select private.filiais_da_coordenacao())::uuid[])
);

drop policy pext_sel on public.ponto_extras_liberadas;
create policy pext_sel on public.ponto_extras_liberadas for select to authenticated using (
  (select private.sou_admin()) or (select private.tem_papel('rh', 'diretor_compras')) or private.pode_ver_ponto_func(employee_id)
);

-- 4) liberar por dia ou período (até 31 dias), sem chamado. Devolve quantos dias foram liberados (os já liberados ficam como estão).
create or replace function public.ponto_extra_liberar_dias(p_employee uuid, p_de date, p_ate date, p_observacao text)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  eu uuid := auth.uid();
  e record;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  ate date := coalesce(p_ate, p_de);
  dia date;
  v_id uuid;
  qtd int := 0;
begin
  if eu is null or not private.pode_liberar_extra(p_employee) then
    raise exception 'Só o coordenador da regional, o administrador, o diretor de compras e o RH/DP liberam a extra.' using errcode = 'P0001';
  end if;
  select id, nome, status into e from public.employees where id = p_employee;
  if e.id is null or e.status = 'desligado' then raise exception 'Funcionário não encontrado ou desligado.' using errcode = 'P0001'; end if;
  if p_de is null or p_de < hoje then raise exception 'Escolha hoje ou um dia à frente.' using errcode = 'P0001'; end if;
  if ate < p_de then raise exception 'O fim do período não pode ser antes do início.' using errcode = 'P0001'; end if;
  if ate - p_de > 30 then raise exception 'Libere no máximo 31 dias de uma vez.' using errcode = 'P0001'; end if;

  dia := p_de;
  while dia <= ate loop
    v_id := null;
    insert into public.ponto_extras_liberadas (employee_id, dia, ticket_id, liberado_por, observacao)
    values (e.id, dia, null, eu, nullif(left(btrim(coalesce(p_observacao, '')), 300), ''))
    on conflict do nothing
    returning id into v_id;
    if v_id is not null then
      qtd := qtd + 1;
      insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo)
      values (eu, 'criar', 'ponto_extras_liberadas', v_id, jsonb_build_object('employee_id', e.id, 'dia', dia, 'observacao', p_observacao));
    end if;
    dia := dia + 1;
  end loop;
  return qtd;
end $$;
revoke all on function public.ponto_extra_liberar_dias(uuid, date, date, text) from public, anon;
grant execute on function public.ponto_extra_liberar_dias(uuid, date, date, text) to authenticated;

-- 5) cancelar: quem pode liberar a extra desta pessoa
create or replace function public.ponto_extra_cancelar(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  eu uuid := auth.uid();
  emp uuid;
begin
  select employee_id into emp from public.ponto_extras_liberadas where id = p_id;
  if eu is null or emp is null or not private.pode_liberar_extra(emp) then
    raise exception 'Sem permissão para cancelar esta liberação de extra.' using errcode = 'P0001';
  end if;
  update public.ponto_extras_liberadas set cancelado_em = now(), cancelado_por = eu where id = p_id and cancelado_em is null;
  if found then
    insert into public.audit_logs (user_id, acao, entidade, registro_id, valor_novo)
    values (eu, 'editar', 'ponto_extras_liberadas', p_id, jsonb_build_object('liberacao', 'cancelada'));
  end if;
end $$;

-- 6) histórico da aba: liberações (60 dias para trás e as futuras) com as batidas extra de cada dia
create or replace function public.ponto_extras_da_pessoa(p_employee uuid)
returns table (id uuid, dia date, observacao text, chamado bigint, liberado_por text, liberado_em timestamptz, entrada_extra timestamptz, saida_extra timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, l.dia, l.observacao, t.numero, p.nome, l.liberado_em, ent.momento, sai.momento
    from public.ponto_extras_liberadas l
    left join public.tickets t on t.id = l.ticket_id
    left join public.profiles p on p.id = l.liberado_por
    left join lateral (select min(m.momento) as momento from public.ponto_marcacoes m
                        where m.employee_id = l.employee_id and not m.anulada and m.tipo = 'entrada_extra'
                          and (m.momento at time zone 'America/Sao_Paulo')::date = l.dia) ent on true
    -- a saída é a primeira saída extra depois da entrada (pode passar da meia-noite)
    left join lateral (select min(m.momento) as momento from public.ponto_marcacoes m
                        where m.employee_id = l.employee_id and not m.anulada and m.tipo = 'saida_extra'
                          and m.momento > ent.momento and m.momento < ent.momento + interval '16 hours') sai on true
   where l.employee_id = p_employee and l.cancelado_em is null
     and l.dia >= (now() at time zone 'America/Sao_Paulo')::date - 60
     and (private.pode_liberar_extra(p_employee) or private.pode_ver_ponto_func(p_employee))
   order by l.dia desc;
$$;
revoke all on function public.ponto_extras_da_pessoa(uuid) from public, anon;
grant execute on function public.ponto_extras_da_pessoa(uuid) to authenticated;

-- 7) o aviso do relógio deixa de mandar abrir chamado
create or replace function private.ponto_tipo_valido(p_employee uuid, p_tipo text)
 returns text
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  seq constant text[] := array['entrada', 'intervalo_inicio', 'intervalo_fim', 'saida'];
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  qtd int;
  ultima text;
begin
  if coalesce(p_tipo, '') = '' then
    select count(*) into qtd from public.ponto_marcacoes m
     where m.employee_id = p_employee and not m.anulada and m.tipo = any (seq) and (m.momento at time zone 'America/Sao_Paulo')::date = hoje;
    return seq[(qtd % 4) + 1];
  end if;
  if p_tipo = any (seq) then return p_tipo; end if;
  if p_tipo = 'saida_extra' then
    if not private.ponto_em_extra(p_employee) then
      raise exception 'A saída extra só vale depois de uma entrada extra.' using errcode = 'P0001';
    end if;
    return p_tipo;
  end if;
  if p_tipo = 'entrada_extra' then
    if private.ponto_extras_disponiveis(p_employee) = 0 then
      raise exception 'Entrada extra não liberada para hoje. Peça ao coordenador da sua regional.' using errcode = 'P0001';
    end if;
    select m.tipo into ultima from public.ponto_marcacoes m
     where m.employee_id = p_employee and not m.anulada and (m.momento at time zone 'America/Sao_Paulo')::date = hoje
     order by m.momento desc limit 1;
    if ultima in ('entrada', 'intervalo_fim', 'entrada_extra') then
      raise exception 'Registre a saída antes da entrada extra.' using errcode = 'P0001';
    end if;
    return p_tipo;
  end if;
  raise exception 'Tipo de marcação inválido.' using errcode = 'P0001';
end $function$;
