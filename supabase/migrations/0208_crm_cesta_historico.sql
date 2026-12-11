-- Histórico da cesta/CRM pela API do Bunker (pedido do Luiz, 11/12/2026): o banco chama /api/cron/crm-bunker-historico
-- a cada 5 minutos; cada chamada busca 2 dias, de trás para frente, enquanto sistema_config 'crm_cesta_historico'
-- estiver ligado. Começa desligado; a rota desliga sozinha ao chegar no dia "ate". Para ir mais para trás (ex.: o verão
-- de 2025/26), basta pôr "ate" mais cedo, "proximo" no dia anterior ao mais antigo já buscado e ligar de novo.
-- Usa a mesma senha do robô de vendas de hoje (Vault 'vendas_hoje_token', migração 0105).

insert into public.sistema_config (chave, valor)
values ('crm_cesta_historico', '{"ligado": false, "proximo": "2026-12-02", "ate": "2026-10-01", "feitos": 0, "erros": []}'::jsonb)
on conflict (chave) do nothing;

select cron.schedule(
  'crm-bunker-historico',
  '*/5 * * * *',
  $$select net.http_get(
      url := 'https://portal.farmaciafct.com.br/api/cron/crm-bunker-historico',
      headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'vendas_hoje_token')),
      timeout_milliseconds := 30000
    )
    where coalesce((select (valor ->> 'ligado')::boolean from public.sistema_config where chave = 'crm_cesta_historico'), false)$$
);
