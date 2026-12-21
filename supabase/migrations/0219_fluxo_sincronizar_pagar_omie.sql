-- 0219 — Sincronização do a pagar do fluxo de caixa direto do Omie (pedido do Luiz em 21/12/2026): o robô lê no Omie as
-- contas a pagar em aberto por data de previsão e grava aqui, no lugar de exportar o relatório e importar à mão.
-- A função troca o que estava gravado na janela (de..ate) pelas linhas lidas, num bloco só, e mantém uma linha única
-- de "importação" por empresa ("Omie (sincronização automática)") para a tela de Ajustes mostrar a última rodada.
-- Só a chave de serviço (robô do servidor) executa; nenhuma tabela existente muda.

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

-- Agendador (UTC; Brasília = UTC−3). "proximos": 06:15 e 12:15 (hoje + 45 dias). "completo": de madrugada, de 2 em 2
-- horas, percorrendo o resto até 24 meses de onde parou. Mesma senha do robô de vendas de hoje (Vault).
select cron.schedule(
  'fluxo-pagar-omie-proximos',
  '15 9,15 * * *',
  $$select net.http_get(
      url := 'https://portal.farmaciafct.com.br/api/cron/pagar-omie?modo=proximos',
      headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'vendas_hoje_token')),
      timeout_milliseconds := 30000
    )$$
);
select cron.schedule(
  'fluxo-pagar-omie-completo',
  '30 23,1,3,5 * * *',
  $$select net.http_get(
      url := 'https://portal.farmaciafct.com.br/api/cron/pagar-omie?modo=completo',
      headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'vendas_hoje_token')),
      timeout_milliseconds := 30000
    )$$
);
