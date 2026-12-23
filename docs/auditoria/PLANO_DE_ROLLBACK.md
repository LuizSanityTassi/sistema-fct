# Plano de rollback

Nenhuma migração desta entrega apaga dado, então voltar atrás não exige restaurar backup. Até 23/12/2026 nada precisou ser desfeito.

## Se uma tela quebrar

1. Na Vercel, promova a implantação anterior (Instant Rollback).
2. **Se as migrações já entraram, desfaça antes as cinco que o código antigo não aceita**, nesta ordem: 0373, 0370, 0291, 0250 e 0235. As outras 22 podem ficar.
3. Se o problema for só num módulo, prefira reverter o commit dele: cada correção está num commit próprio.

## Como desfazer cada migração

O comando exato está no cabeçalho do arquivo em `supabase/migrations`.

| Nº | Desfazer |
|---|---|
| 0373 | Devolver `insert` em `audit_logs` a `authenticated`, recriar a regra `audit_ins` e tirar `t_auditar` das seis tabelas |
| 0372 | Não se aplica: só alinha os arquivos ao que já valia |
| 0371 | Tirar a regra `login_ativo` das tabelas da lista e recriar `private.proteger_campos_perfil()` como na 0209 |
| 0370 | Recriar `public.handle_new_user()` como na 0001 |
| 0351 | Recriar as duas funções de gatilho como na 0117; tirar `conc_pendencias_dos_codigos` e a coluna `outras_chaves` |
| 0350 | Tirar `conc_fornecedor_habitos` e `conc_avisos_liberados` |
| 0340 | Recriar as funções como na 0076, 0219 e 0074; devolver a regra `ffnot_upd` |
| 0330 | Tirar a função nova e o índice; recriar as duas funções do robô como na 0140 |
| 0310 | Tirar `vendas_trocar` e `vendas_trocar_horas` |
| 0291 | Voltar as duas regras de leitura que estão no cabeçalho |
| 0290 | Tirar os dois gatilhos, as quatro funções e a coluna `asset_id` |
| 0271 | Tirar a regra `anexo_registrado_fica` e os dois gatilhos; recriar `sanx_del` (0048) e `vcpa_del` (0164) |
| 0270 | Tirar `sangrias_totais` |
| 0262 | Tirar `esc_publicar` |
| 0261 | Recriar as funções como na 0070, 0156, 0184 e 0196 |
| 0260 | Recriar as funções como na 0142, 0149, 0156 e 0200 |
| 0251 | Tirar `rh_definir_salario` |
| 0250 | Devolver `select` em `employees` a `authenticated` |
| 0241 | Tirar `ponto_filiais_a_fechar` |
| 0240 | Rodar de novo a função da 0108 e o bloco de `dashboard_filiais` da 0121 |
| 0238 | Tirar as duas funções e a tabela `robo_execucoes` |
| 0237 | Esvaziar e apagar o bucket `entrada` no painel do Storage |
| 0236 | Rodar de novo `ponto_leitor_garantir` da 0120 com a troca da 0160, e `ponto_leitores_lista` da 0120 |
| 0235 | Devolver `select` em `organizations` a `authenticated`; tirar `rh_socio_da_empresa` |
| 0233 | Recriar `dre_filial_bloqueada_ignorar` e o gatilho como na 0141, e a função de lançar à mão como na 0140 |
| 0232 | Tirar as duas funções. Só depois da 0236, 0271 e 0330 |
| 0231 | Ver abaixo |

### 0375 a 0384

As instruções estão no começo ou no fim de cada arquivo, e as migrações funcionam com o código anterior: em geral basta voltar a publicação. Para a 0384: tirar `conferencia_dados_rodar` e a tabela `conferencia_dados`.

### 0231

Desfaça a 0351 antes. Depois recrie `conc_fornecedores_lista` como na 0022, tire `conc_boletos_da_raiz`, os quatro gatilhos `conc_itens_atuais_*`, as funções `private.conc_boletos_atuais_*`, a visão `private.conc_itens_boleto` e, por último, a tabela `conc_boletos_atuais`. Ela é só uma cópia do que está em `conc_itens`: nada se perde.

## Recursos

O que depende de decisão da empresa entrou desligado em **Administração → Recursos**. Desligar ali basta, sem publicar de novo.
