-- 0340 — Fluxo de caixa: o a pagar não dobra, a anotação não muda depois de escrita e a tela liberada vale só para conta ativa
--
-- Por quê:
--   1. As duas funções que gravam o a pagar apagam os dias e gravam de novo. Rodando ao mesmo tempo (duas pessoas, ou uma pessoa e o
--      robô), a segunda não enxergava o que a primeira tinha acabado de gravar, e o a pagar daqueles dias ficava somado duas vezes.
--      Agora a segunda espera a primeira terminar. A espera é por empresa: Varela e Nazário não esperam uma pela outra.
--   2. Quem edita o fluxo marca a anotação como resolvida, e só. O texto, o autor e a data ficam como foram escritos, e quem marca
--      assina com o próprio nome.
--   3. A tela liberada para uma pessoa vale enquanto a conta dela está ativa, como já era com os papéis.
--
-- Funciona com o código antigo e com o novo: assinaturas, permissões e retornos são os mesmos. Pode rodar de novo. Não mexe em dado.
-- Para desfazer: recriar fin_fluxo_importar_pagar como na 0076, fin_fluxo_sincronizar_pagar como na 0219 (só a função, sem os
-- agendamentos) e as duas funções private.fluxo_pode_* como na 0074; grant update on public.fin_fluxo_notas to authenticated; e
-- voltar a regra ffnot_upd da 0074.

-- ============================================================================================ 1. a pagar: uma gravação por vez
-- igual à 0076, mais a espera
create or replace function public.fin_fluxo_importar_pagar(p_empresa text, p_arquivo text, p_gerado text, p_linhas jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid;
  v_de date;
  v_ate date;
  v_n int;
  v_total numeric;
begin
  if not (select private.fluxo_pode_editar()) then
    raise exception 'Sem permissão para importar o a pagar.';
  end if;
  select min((l->>'data')::date), max((l->>'data')::date), count(*), coalesce(sum((l->>'valor')::numeric), 0)
    into v_de, v_ate, v_n, v_total
    from jsonb_array_elements(p_linhas) l;
  if v_n = 0 then
    raise exception 'O relatório não tem contas a pagar dessa empresa.';
  end if;
  perform pg_advisory_xact_lock(hashtext('fin_fluxo_pagar:' || p_empresa));
  insert into public.fin_fluxo_pagar_importacoes (empresa, arquivo, gerado, de, ate, linhas, total, criado_por)
    values (p_empresa, left(p_arquivo, 200), left(p_gerado, 200), v_de, v_ate, v_n, v_total, auth.uid())
    returning id into v_id;
  delete from public.fin_fluxo_pagar where empresa = p_empresa and data between v_de and v_ate;
  insert into public.fin_fluxo_pagar (importacao_id, empresa, data, grupo, categoria, valor)
    select v_id, p_empresa, (l->>'data')::date, left(coalesce(l->>'grupo', ''), 120), left(coalesce(l->>'categoria', ''), 120), (l->>'valor')::numeric
      from jsonb_array_elements(p_linhas) l;
  return v_id;
end;
$$;
revoke all on function public.fin_fluxo_importar_pagar(text, text, text, jsonb) from public, anon;
grant execute on function public.fin_fluxo_importar_pagar(text, text, text, jsonb) to authenticated;

-- igual à 0219, mais a espera
create or replace function public.fin_fluxo_sincronizar_pagar(p_empresa text, p_de date, p_ate date, p_linhas jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_n int;
begin
  if p_empresa not in ('VARELA', 'NAZÁRIO') then
    raise exception 'Empresa inválida: %', p_empresa;
  end if;
  if p_de is null or p_ate is null or p_ate < p_de then
    raise exception 'Período inválido.';
  end if;
  if p_de < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A sincronização não mexe em dias anteriores a hoje.';
  end if;

  perform pg_advisory_xact_lock(hashtext('fin_fluxo_pagar:' || p_empresa));

  select id into v_id from public.fin_fluxo_pagar_importacoes
   where empresa = p_empresa and arquivo = 'Omie (sincronização automática)'
   order by criado_em desc limit 1;
  if v_id is null then
    insert into public.fin_fluxo_pagar_importacoes (empresa, arquivo, gerado, de, ate, linhas, total)
      values (p_empresa, 'Omie (sincronização automática)', 'Contas a pagar em aberto por data de previsão', p_de, p_ate, 0, 0)
      returning id into v_id;
  end if;

  delete from public.fin_fluxo_pagar where empresa = p_empresa and data between p_de and p_ate;
  insert into public.fin_fluxo_pagar (importacao_id, empresa, data, grupo, categoria, valor)
    select v_id, p_empresa, (l->>'data')::date, left(coalesce(l->>'grupo', ''), 120), left(coalesce(l->>'categoria', ''), 120), (l->>'valor')::numeric
      from jsonb_array_elements(p_linhas) l
     where (l->>'data')::date between p_de and p_ate
       and coalesce((l->>'valor')::numeric, 0) > 0;
  get diagnostics v_n = row_count;

  update public.fin_fluxo_pagar_importacoes i
     set de = s.de, ate = s.ate, linhas = s.n, total = s.total, criado_em = now()
    from (select min(data) as de, max(data) as ate, count(*) as n, coalesce(sum(valor), 0) as total
            from public.fin_fluxo_pagar where importacao_id = v_id) s
   where i.id = v_id and s.n > 0;
  if v_n = 0 then
    update public.fin_fluxo_pagar_importacoes set criado_em = now() where id = v_id;
  end if;
  return v_n;
end;
$$;
revoke all on function public.fin_fluxo_sincronizar_pagar(text, date, date, jsonb) from public, anon, authenticated;
grant execute on function public.fin_fluxo_sincronizar_pagar(text, date, date, jsonb) to service_role;

-- ============================================================================================ 2. anotações: só "resolvida" muda
revoke update on public.fin_fluxo_notas from anon, authenticated;
grant update (resolvida_em, resolvida_por) on public.fin_fluxo_notas to authenticated;
alter policy ffnot_upd on public.fin_fluxo_notas
  using ((select private.fluxo_pode_editar()) or autor = (select auth.uid()))
  with check (((select private.fluxo_pode_editar()) or autor = (select auth.uid()))
              and (resolvida_por is null or resolvida_por = (select auth.uid())));

-- ============================================================================================ 3. tela liberada: só conta ativa
create or replace function private.fluxo_pode_ver() returns boolean
language sql stable security definer set search_path = private, public as $$
  select private.sou_admin() or private.tem_papel('financeiro')
      or exists (select 1 from public.acesso_telas t join public.profiles p on p.id = t.user_id
                  where t.user_id = auth.uid() and p.ativo and t.rota = '/financeiro/fluxo-caixa');
$$;
create or replace function private.fluxo_pode_editar() returns boolean
language sql stable security definer set search_path = private, public as $$
  select private.sou_admin() or private.tem_papel('financeiro')
      or exists (select 1 from public.acesso_telas t join public.profiles p on p.id = t.user_id
                  where t.user_id = auth.uid() and p.ativo and t.rota = '/financeiro/fluxo-caixa' and t.pode_editar);
$$;
