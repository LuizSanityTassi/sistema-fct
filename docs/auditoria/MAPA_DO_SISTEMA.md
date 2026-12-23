# Mapa do sistema

Retrato de 23/12/2026: 220 telas em 15 módulos e na casca do portal.

Next.js 16.4.5, React 19.3.0, TypeScript 5.9.3, Tailwind 4.3.3, zod 4.6.7, Supabase (Postgres 17, Auth, Storage, Vault, pg_cron, pg_net) e Vercel.

## Como o acesso funciona

1. `src/lib/nav.ts` diz quais papéis abrem cada tela; é dele que saem o menu, a busca (Ctrl+K) e a conferência no servidor.
2. `src/lib/auth/session.ts` lê a sessão: papel, filiais, telas liberadas e módulos bloqueados por pessoa.
3. As regras do banco (RLS e funções `private.*`) decidem o que cada login lê e grava, mesmo fora do portal.
4. `src/lib/auditoria.ts` e os gatilhos do banco registram quem mudou o quê.

## Módulos que dependem uns dos outros

| Módulo | Usa |
|---|---|
| Todos | filiais (`branches`), pessoas (`employees`), usuários (`profiles`), menu, sessão e trilha de auditoria |
| Início e Pendências | contagens de RH, Ponto, Chamados, Caixa, Sangrias, Comprovantes, Conciliação e Financeiro |
| Ponto | funcionários e férias do RH; chamado do tipo hora extra; feriados |
| Folha e RH | saldo do ponto, quebras de caixa e equipamentos da pessoa |
| Ficha da filial | funcionários, chamados, equipamentos, sangrias, alvarás e pendências |
| Fluxo de caixa | contas a pagar da Omie, feriados do ponto e vendas |
| DRE | receita, custo e devoluções das Vendas; despesas da Omie e planilhas do contador |
| DDA × Trier | retornos do banco, contas a pagar do Trier e cadastro da Omie |
| Compras | pedidos e notas do Trier; foto de estoque do Click |
| Cartazes | preços da auditoria de precificação |
| Comercial | vendas do Trier, CRM do Bunker, indicadores do Click e feriados |

## Integrações e robôs (horário de Brasília)

| Integração | Para quê | Quando |
|---|---|---|
| Trier, vendas | vendas do dia anterior e da madrugada | 3h30 e 6h30 |
| Trier, vendas de hoje | venda, receita e hora a hora | a cada 10 min, 7h às 23h50 |
| Trier, caixas e quebras | diferenças de caixa | 3h, 4h, 5h e 6h |
| Trier, retiradas | movimentos de caixa | 6h40 e 8h40 |
| Trier, compras | notas de entrada | 7h |
| Banco, retorno DDA | arquivos .RET por um agente instalado na empresa | a cada 15 min |
| Conciliação automática | cruza DDA e Trier | 9h10 (seg a sáb) e 13h10 (seg a sex) |
| Omie, "Bateu exato" | lança as contas conferidas | 9h40 (seg a sáb) e 13h40 (seg a sex) |
| Omie, caixa e encargos | baixas, juros e multas | 20h às 6h |
| Omie, contas a pagar | fluxo de caixa | 6h15, 12h15 e à noite |
| Bunker (CRM) | vendas identificadas | 7h; histórico a cada 5 min enquanto ligado |
| Click | indicadores e estoque | 6h20 e 6h35 às 6h55 |
| E-mail (SMTP) | convites, senha e avisos | 7h30 e sob demanda |
| WhatsApp | avisos de chamado, por um agente no computador do escritório | a cada 10 s |
| Google Places, ViaCEP, Anthropic | micromarketing, endereço e assistente | sob demanda |
| Conferência dos dados | compara os números entre os módulos; só avisa | 7h15 |
| Situação de férias | muda a situação da pessoa | 0h05 |

Cada rodada de robô fica em `robo_execucoes` e aparece na tela Robôs.

## Rotas de servidor

34 rotas em `src/app/api`: `/api/arquivos/[tipo]/[id]`, `/api/assistente`, `/api/avisos`, `/api/busca`, `/api/comprovantes/planilha`, `/api/conciliacao-gi/arquivo/[id]`, `/api/conciliacao/agente`, `/api/conciliacao/arquivo/[id]`, `/api/conciliacao/omie-aviso`, `/api/conciliacao/omie-existentes`, `/api/conciliacao/omie-lote`, `/api/conciliacao/omie-marcar`, `/api/cron/avisos-caixa`, `/api/cron/avisos-caixa/agora`, `/api/cron/caixa-omie`, `/api/cron/caixa-trier`, `/api/cron/click-indicadores`, `/api/cron/click-produtos`, `/api/cron/compras-trier`, `/api/cron/conciliacao`, `/api/cron/crm-bunker`, `/api/cron/crm-bunker-historico`, `/api/cron/omie-exatos`, `/api/cron/pagar-omie`, `/api/cron/retiradas-trier`, `/api/cron/vendas-hoje`, `/api/cron/vendas-trier`, `/api/escalas/exportar`, `/api/folha-lancamentos/planilha`, `/api/pendencias`, `/api/perguntas/[id]`, `/api/ponto/exportar`, `/api/relatorios/[tipo]`, `/api/whatsapp/agente`.

## Telas

Banco: principais tabelas e funções lidas. A lista completa está no código de cada tela.

### 01 Diretoria Estratégica

| Tela | Quem abre | Banco |
|---|---|---|
| `/dashboard` | todos os logados (nav.ts:114-119 sem papéis); blocos mudam pelo papel | `employees`, `branches`, `tickets`, `employee_aso`, `payroll_records`, `caixa_diferencas` e outras |
| `/dashboard/filiais` | todos os logados | `dashboard_filiais`, `vendas_metas`, `vendas_filiais` |
| `/pendencias` | todos os logados | `caixa_diferencas`, `caixa_coletas`, `conc_pendencias`, `folha_observacoes`, `filial_documentos`, `employee_aso` e outras |
| `/perguntas` | todos os logados; as perguntas mudam pelo papel | — |
| `/perguntas/[id]` | quem abre a tela da área da pergunta | `branches`, `caixa_diferencas`, `conc_pendencias`, `conc_enviados_omie`, `fin_resumo_mensal`, `fin_resumo_categoria` e outras |
| `/assistente` | admin, financeiro, rh, contador, coordenador (nav.ts:132-138) | `ia_gastos`, `ia_conversas`, `ia_mensagens`, `ia_buscar_materiais` |

### 02 Folha

| Tela | Quem abre | Banco |
|---|---|---|
| `/folha-equipe` | gerente e líder de loja; quem é o responsável no cadastro da filial; admin | `folha_equipe`, `employees`, `folha_eventos`, `folha_lancamentos`, `branches` |

### 03 Recursos Humanos

| Tela | Quem abre | Banco |
|---|---|---|
| `/rh/funcionarios` | admin, rh, gerente, coordenador, diretor_compras | `employees`, `branches` |
| `/rh/funcionarios/novo` | admin, rh | `branches`, `rh_gerentes_opcoes`, `rh_contratacoes` |
| `/rh/funcionarios/[id]` | admin, rh, gerente; coordenador e diretor_compras só veem Visão geral e Liberar extra | `employees`, `employee_documents`, `employee_aso`, `caixa_diferencas`, `it_assets`, `profiles` e outras |
| `/rh/funcionarios/[id]/editar` | admin, rh | `employees`, `employee_salaries`, `branches`, `rh_gerentes_opcoes` |
| `/rh/funcionarios/[id]/ficha-registro` | admin, rh | `employees`, `branches`, `organizations`, `employee_salaries` |
| `/rh/funcionarios/[id]/declaracao-banco` | admin, rh | `employees`, `organizations`, `rh_assinatura_socio` |
| `/rh/contratacoes` | admin, rh | `rh_contratacoes` |
| `/contratar/[token]` | público, sem login (link de 72 horas) | `rh_contratacoes`, `service_role` |
| `/rh/organograma` | admin e rh editam; gerente e coordenador veem | `rh_organograma_versoes`, `employees` |
| `/rh/documentos` | admin, rh, gerente | `employee_documents`, `employees`, `branches` |
| `/rh/assinaturas` | admin, rh, gerente | `employee_documents`, `employees`, `branches` |
| `/rh/aso` | admin, rh, gerente | `employee_aso`, `employees`, `branches` |
| `/rh/folha` | admin, rh | `payroll_records`, `employees`, `employee_current_salary`, `branches` |
| `/rh/folha/[id]` | admin, rh | `payroll_records`, `employees` |
| `/rh/lancamentos` | admin, rh | `folha_eventos`, `folha_eventos_filial`, `folha_empresas_dominio`, `branches`, `organizations`, `employees` e outras |
| `/rh/lancamentos/importar` | admin, rh | `folha_eventos`, `employees`, `folha_lancamentos`, `folha_observacoes` |
| `/rh/lancamentos/configuracao` | admin, rh | `folha_eventos`, `folha_empresas_dominio`, `folha_eventos_filial`, `branches`, `employees` |
| `/denuncias` | todos os logados | `denuncia_responsaveis`, `denuncias`, `profiles` |
| `/denuncias/recebidas` | só o comitê (denuncia_responsaveis) | `denuncia_responsaveis`, `denuncias`, `denuncia_mensagens` |
| `/denuncias/recebidas/[id]` | só o comitê (denuncia_responsaveis) | `denuncia_responsaveis`, `denuncias`, `denuncia_mensagens` |

### 04 Ponto Eletrônico

| Tela | Quem abre | Banco |
|---|---|---|
| `/ponto` | admin, rh, gerente, coordenador | `ponto_equipe`, `ponto_marcacoes`, `ponto_vinculos`, `ponto_jornadas`, `ponto_jornada_dias`, `ponto_config_filial` e outras |
| `/ponto/registrar` | todos (o próprio ponto) | `ponto_equipe`, `ponto_ajustes`, `ponto_banco_movimentos`, `ponto_tem_pin` |
| `/ponto/espelho` | todos (o próprio); admin, rh, gerente, coordenador (equipe) | `ponto_fechamentos`, `ponto_justificativas` |
| `/ponto/ajustes` | todos pedem; admin, rh e gerente decidem | `ponto_ajustes`, `ponto_marcacoes`, `ponto_fechamentos`, `ponto_nomes` |
| `/ponto/justificativas` | todos enviam; admin, rh e gerente decidem | `ponto_justificativas`, `ponto_fechamentos`, `ponto_nomes` |
| `/ponto/banco` | todos (o próprio); gestores a equipe; admin e rh lançam | `ponto_banco_movimentos`, `ponto_banco_regras`, `ponto_banco_acordos` |
| `/ponto/filial` | admin, rh, gerente, coordenador | `ponto_fechamentos` |
| `/ponto/relogio` | admin, rh, gerente, coordenador (link, login e leitores só admin) | `branches`, `profiles`, `relogio_links`, `ponto_leitores_lista` |
| `/ponto/equipe` | admin, rh, gerente, coordenador (coordenador só vê) | `ponto_equipe`, `ponto_tem_pin`, `ponto_digitais_cadastradas`, `tickets`, `ponto_extras_liberadas` |
| `/ponto/escalas` | admin, rh, gerente, coordenador (coordenador só vê) | `ponto_programacao` |
| `/ponto/jornadas` | admin, rh, gerente, coordenador (editam admin e rh) | `ponto_jornadas`, `ponto_jornada_dias`, `ponto_vinculos`, `ponto_config_filial` |
| `/ponto/jornadas/nova` | admin, rh | `branches` |
| `/ponto/jornadas/[id]` | admin, rh | `ponto_jornadas`, `ponto_jornada_dias` |
| `/ponto/jornadas/feriados` | admin, rh, gerente, coordenador (editam admin e rh) | `ponto_feriados` |
| `/ponto/ausencias` | admin, rh, gerente, coordenador (coordenador só vê) | `ponto_ausencias`, `ponto_equipe` |
| `/ponto/relatorios` | admin, rh, gerente, coordenador | `ponto_marcacoes`, `ponto_banco_movimentos` |
| `/ponto/folha-assinatura` | admin, rh, gerente, coordenador | `ponto_equipe`, `branches` |
| `/ponto/fechamento` | admin, rh, gerente, coordenador (fecham admin e rh; reabre só admin) | `ponto_fechamentos`, `ponto_ajustes` |
| `/ponto/auditoria` | admin, rh, gerente, coordenador | `ponto_auditoria`, `audit_logs` |
| `/relogio` | login do relógio ou gestor que abriu a tela | `branches`, `ponto_relogio_identificar`, `ponto_digital_iniciar_filial`, `ponto_digital_identificar` |
| `/relogio/entrar/[token]` | pública (quem tem o link) | `relogio_links`, `profiles` |
| `/relogio/entrar/[token]/confirmar` | pública (quem tem o link) | — |
| `/relogio/entrar/[token]/manifest` | pública (quem tem o link) | `relogio_links` |
| `/imprimir/ponto` | qualquer sessão | — |
| `/imprimir/ponto/folha` | admin, rh, gerente, coordenador | `ponto_equipe`, `employees`, `branches`, `organizations` |

### 04 Ponto Eletrônico: Escala 5x2

| Tela | Quem abre | Banco |
|---|---|---|
| `/escalas` | admin, rh, gerente, coordenador (diretor de compras só se a tela for liberada) | `esc_filiais`, `esc_colaboradores`, `branches` |
| `/escalas/filial/[id]` | admin, rh, gerente, coordenador | `esc_filiais`, `esc_colaboradores`, `esc_simulacoes`, `employees` |
| `/escalas/simulador` | admin, rh, gerente, coordenador | `esc_filiais`, `esc_colaboradores`, `esc_simulacoes` |
| `/escalas/simulacao/[lote]` | admin, rh, gerente, coordenador | `esc_simulacoes`, `esc_filiais` |
| `/imprimir/escala/[id]` | admin, rh, gerente, coordenador | `esc_simulacoes`, `esc_filiais` |

### 05 Operações

| Tela | Quem abre | Banco |
|---|---|---|
| `/chamados` | todo mundo logado, menos o login do relógio; diretor de compras só se a tela for marcada | `tickets`, `branches`, `profiles` |
| `/chamados/novo` | os mesmos de /chamados | `branches` |
| `/chamados/[id]` | os mesmos de /chamados, conforme a RLS do chamado | `tickets`, `ticket_comments`, `ticket_history`, `ticket_attachments`, `ticket_gastos`, `profiles` e outras |
| `/chamados/indicadores` | admin, ti, rh, financeiro, coordenador, manutencao, compras, marketing | `tickets`, `branches` |
| `/chamados/whatsapp` | admin | `wpp_agente`, `wpp_grupos`, `wpp_destinos`, `wpp_fila` |

### 05 Operações: Quebras de caixa

| Tela | Quem abre | Banco |
|---|---|---|
| `/caixa` | admin, financeiro, coordenador, gerente (e líder de loja), usuario | `caixa_diferencas`, `caixa_anexos`, `caixa_quebra_folha_ligada`, `branches` |

### 05 Operações: Sangrias

| Tela | Quem abre | Banco |
|---|---|---|
| `/sangrias` | admin, financeiro, coordenador, gerente (e líder de loja), usuario | `caixa_sangrias`, `sangria_anexos`, `branches`, `lojas_para_sangria`, `contas_para_deposito` |
| `/sangrias/nova` | quem abre /sangrias e tem loja em lojas_para_sangria | `lojas_para_sangria`, `contas_para_deposito` |
| `/sangrias/[id]` | admin, financeiro, coordenador, gerente (e líder de loja), usuario | `caixa_sangrias`, `sangria_anexos` |

### 05 Operações: Comprovantes de venda

| Tela | Quem abre | Banco |
|---|---|---|
| `/comprovantes` | admin, financeiro, contador, coordenador, gerente (e líder de loja), usuario | `venda_comprovantes`, `venda_comprovante_anexos`, `comprovantes_totais`, `organizations`, `branches`, `lojas_para_comprovante` |
| `/comprovantes/novo` | quem abre /comprovantes e tem loja em lojas_para_comprovante | `lojas_para_comprovante` |
| `/comprovantes/[id]` | admin, financeiro, contador, coordenador, gerente (e líder de loja), usuario | `venda_comprovantes`, `venda_comprovante_anexos`, `lojas_para_comprovante` |

### 05 Operações: Filiais

| Tela | Quem abre | Banco |
|---|---|---|
| `/filiais` | admin, rh, ti, financeiro, coordenador, gerente (e líder de loja) | `branches`, `organizations`, `branch_employee_counts`, `employees` |
| `/filiais/nova` | admin | `organizations`, `branches`, `employees` |
| `/filiais/[id]` | admin, rh, ti, financeiro, coordenador, gerente (e líder de loja) | `branches`, `organizations`, `filial_documentos`, `employees`, `employee_aso`, `fin_lancamentos` e outras |
| `/filiais/[id]/editar` | admin | `branches`, `organizations`, `employees` |
| `/filiais/[id]/documentos/[tipo]` | admin | `branches`, `filial_documentos` |
| `/filiais/alvaras` | admin, rh, ti, financeiro, coordenador, gerente (e líder de loja) | `branches`, `filial_documentos` |
| `/filiais/empresas/[id]/editar` | admin | `organizations` |

### 05 Operações: Relatórios

| Tela | Quem abre | Banco |
|---|---|---|
| `/relatorios` | admin, rh, financeiro, gerente (e líder de loja); a folha só para admin e rh | `branches`, `organizations`, `employees`, `employee_current_salary`, `employee_aso`, `employee_documents` e outras |

### 06 Coordenação Regional

| Tela | Quem abre | Banco |
|---|---|---|
| `/coordenacao` | admin (e os seis cargos iguais), coordenador, gerente (líder de loja entra como gerente) | `coord_checklists`, `coord_lojas`, `coord_gerentes` |
| `/coordenacao/novo` | admin, coordenador (o banco confere a loja na gravação) | `coord_lojas`, `coord_gerentes` |
| `/coordenacao/[id]` | quem fez, o gerente escolhido, coordenador da regional, admin | `coord_checklists`, `branches` |
| `/coordenacao/ranking` | admin, coordenador | `coord_ranking` |

### 07 Auditoria de Lojas

| Tela | Quem abre | Banco |
|---|---|---|
| `/auditoria` | admin, financeiro, coordenador, gerente | `aud_checklists`, `aud_lojas` |
| `/auditoria/novo` | admin, financeiro, coordenador | `aud_lojas` |
| `/auditoria/[id]` | quem audita a loja, quem fez, gerente da loja | `aud_checklists`, `branches` |
| `/auditoria/precificacao` | admin, financeiro, coordenador, gerente (só finalizadas da loja dele) | `aud_precificacoes`, `aud_lojas` |
| `/auditoria/precificacao/[id]` | lança: quem abriu ou admin; vê: quem audita a loja e o gerente depois de finalizada | `aud_precificacoes`, `aud_precificacao_itens`, `aud_precos` |
| `/auditoria/precos` | admin, financeiro | `aud_precos` |
| `/auditoria/estoque` | admin, financeiro, coordenador, gerente | `aud_estoques`, `aud_lojas` |
| `/auditoria/estoque/nova` | admin, financeiro, coordenador | `aud_lojas` |
| `/auditoria/estoque/contagem` | qualquer pessoa logada, menos o login do relógio e o diretor de compras | `aud_estoques` |
| `/auditoria/estoque/contagem/[id]` | quem audita a loja (gestor), quem entrou com o código e o gerente da loja (equipe) | `aud_estoques`, `aud_estoque_abrir`, `aud_estoque_receber` |
| `/imprimir/auditoria/[id]` | qualquer sessão; a RLS filtra | `aud_checklists`, `branches` |
| `/imprimir/estoque/[id]` | qualquer sessão; a função do banco confere o acesso à auditoria | `aud_estoque_abrir`, `aud_estoque_receber` |
| `/imprimir/precificacao` | qualquer sessão; a RLS filtra | `aud_precificacoes`, `aud_precificacao_itens`, `aud_lojas` |
| `/etiquetas/ti` | admin, ti | `it_assets`, `branches` |
| `/configuracoes/auditoria` | admin | `audit_logs`, `profiles` |

### 08 Comercial

| Tela | Quem abre | Banco |
|---|---|---|
| `/vendas` | admin, financeiro, coordenador, gerente | `vendas_hoje_lido_em`, `vendas_filiais`, `vendas_rede_resumo`, `vendas_serie`, `vendas_serie_rede`, `vendas_dias` e outras |
| `/tv` | admin, financeiro, coordenador, gerente (exige login) | `vendas_hoje_lido_em`, `vendas_filiais`, `vendas_vendedores_periodo`, `vendas_metas` |
| `/vendas/filiais` | admin, financeiro, coordenador | `vendas_filiais`, `vendas_tele_filial_dia`, `crm_fidelizacao_resumo`, `vendas_metas`, `vendas_metas_indicadores` |
| `/vendas/filiais/vendedores` | admin, financeiro, coordenador | `vendas_vendedor_dia`, `vendas_vendedor_grupo_mes`, `crm_fidelizacao_resumo`, `vendas_metas` |
| `/vendas/televendas` | admin, financeiro (editar só admin) | `vendas_televendas`, `vendas_televendas_grupos`, `vendas_televendas_vendedores`, `vendas_metas`, `sistema_config`, `profiles` |
| `/vendas/indicadores` | admin, financeiro, coordenador, gerente (buscar agora só admin e financeiro) | `click_vendas_periodo`, `click_vendas_serie`, `click_linhas`, `click_estoque_por`, `click_produtos_contagem`, `click_coletas` e outras |
| `/vendas/indicadores/produtos` | admin, financeiro, coordenador, gerente | `click_produtos`, `click_produtos_mes`, `click_produtos_status`, `click_produtos_contagem`, `branches` |
| `/vendas/indicadores/produtos/planilha` | admin, financeiro, coordenador, gerente | `click_produtos`, `click_produtos_mes` |
| `/vendas/crm` | admin, financeiro, coordenador, gerente (enviar e buscar só admin e financeiro) | `crm_fidelizacao_resumo`, `crm_fidelizacao_dia`, `crm_importacoes`, `branches` |
| `/vendas/crm/cesta` | admin, financeiro, coordenador, gerente | `crm_cesta_opcoes`, `crm_cesta_analise`, `branches` |
| `/vendas/metas` | admin, financeiro, coordenador (gravar só admin e financeiro) | `vendas_metas`, `vendas_metas_indicadores`, `vendas_filiais`, `vendas_vendedores_periodo`, `crm_fidelizacao_resumo`, `vendas_televendas_vendedores` e outras |
| `/vendas/minhas` | admin e o vendedor ligado ao código do Trier | `vendas_minhas` |
| `/vendas/vendedores` | admin | `vendas_vendedor_dia`, `vendas_vendedor_vinculo`, `employees`, `profiles`, `branches` |
| `/vendas/robo` | admin | `vendas_coletas`, `vendas_filial_dia` |
| `/micromarketing` | admin, marketing, coordenador, gerente (meta: admin, marketing, coordenador) | `mkt_lojas_permitidas`, `mkt_resumo_lojas`, `mkt_metas` |
| `/micromarketing/[loja]` | admin, marketing, coordenador, gerente | `mkt_lojas_permitidas`, `mkt_lojas`, `mkt_metas`, `mkt_empresas`, `mkt_visitas` |
| `/micromarketing/empresa/[id]` | admin, marketing, coordenador, gerente | `mkt_empresas`, `mkt_visitas` |
| `/cartazes` | admin, marketing, coordenador, gerente (preço ao vivo do Trier só admin, financeiro e coordenador) | `cartaz_base_precos`, `cartaz_buscar_precos`, `cartaz_laboratorios`, `cartaz_produtos_do_laboratorio` |

### 09 Compras

| Tela | Quem abre | Banco |
|---|---|---|
| `/compras` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_pedidos_resumo`, `cmp_pedidos_totais`, `cmp_pedidos`, `branches` |
| `/compras/pedidos/[id]` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_pedidos`, `cmp_cruzamento` |
| `/compras/notas` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_notas`, `branches`, `cmp_pedidos` |
| `/compras/notas/[id]` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_notas`, `cmp_nota_itens` |
| `/compras/importar` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_importacoes` |
| `/compras/agenda` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_agenda`, `cmp_agenda_registros`, `cmp_agenda_resumo`, `click_produtos` |
| `/compras/agenda/nova` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_fabricantes_click`, `cmp_agenda` |
| `/compras/agenda/[id]` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_agenda`, `cmp_agenda_registros`, `cmp_pedido_sugerido`, `click_produtos` |
| `/compras/agenda/[id]/editar` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_agenda`, `cmp_fabricantes_click` |
| `/compras/agenda/[id]/planilha` | admin, compras; diretor_compras só nas telas liberadas em acesso_telas (altera se tiver "pode editar") | `cmp_agenda`, `cmp_agenda_registros`, `cmp_pedido_sugerido` |

### 10 Manutenção

| Tela | Quem abre | Banco |
|---|---|---|
| `/manutencao` | admin, manutencao e quem tem o subcargo Equipe de manutenção | `tickets`, `ticket_gastos`, `branches`, `profiles` |
| `/manutencao/gastos` | admin, manutencao e quem tem o subcargo Equipe de manutenção (404 para os outros) | `ticket_gastos`, `tickets`, `branches`, `profiles` |

### 11 Tecnologia da Informação

| Tela | Quem abre | Banco |
|---|---|---|
| `/ti` | admin, ti | `tickets`, `it_assets`, `branches`, `profiles` |
| `/ti/ativos` | admin, ti | `it_assets`, `branches`, `employees` |
| `/ti/ativos/novo` | admin, ti | `branches`, `employees` |
| `/ti/ativos/[id]` | admin, ti | `it_assets`, `it_asset_eventos`, `branches`, `employees` |
| `/ti/ativos/[id]/editar` | admin, ti | `it_assets`, `branches`, `employees` |
| `/ti/acessos/novo` | todo mundo logado, menos o login do relógio | `branches` |
| `/etiquetas/ti` | admin, ti | `it_assets`, `branches` |

### 12 Financeiro

| Tela | Quem abre | Banco |
|---|---|---|
| `/financeiro` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_resumo_mensal`, `fin_meses_fechados`, `fin_categorias`, `branches`, `fin_dre` |
| `/financeiro/lancamentos` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_lancamentos`, `fin_totais`, `fin_resumo_mensal`, `fin_meses_fechados`, `fin_categorias`, `branches` |
| `/financeiro/lancamentos/novo` | admin, financeiro, contador (e os seis cargos que valem como admin) | `branches`, `fin_categorias` |
| `/financeiro/lancamentos/[id]/editar` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_lancamentos`, `fin_meses_fechados`, `fin_categorias`, `branches` |
| `/financeiro/dre` | admin, financeiro, contador (e os seis cargos que valem como admin) | `dre_contabil`, `dre_contabil_importacoes`, `dre_contabil_rateios`, `branches`, `contabil_meses_travados` |
| `/financeiro/dre/importar` | admin, financeiro, contador (e os seis cargos que valem como admin) | `dre_contabil_importacoes`, `branches`, `sistema_config` |
| `/financeiro/caixa-contabil` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_dre`, `fin_resumo_unidades`, `fin_dre_estrutura`, `fin_dre_ajustes`, `fin_dre_ajustes_linhas`, `fin_dre_saldos` e outras |
| `/financeiro/caixa-contabil/importar` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_lancamentos`, `fin_encargos_omie`, `fin_encargos_omie_dias`, `fin_categorias`, `fin_meses_fechados`, `contabil_meses_travados` e outras |
| `/financeiro/importar` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_lotes`, `profiles`, `fin_categorias`, `fin_meses_fechados`, `contabil_meses_travados`, `branches` |
| `/financeiro/orcamento` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_orcamentos`, `fin_dre`, `fin_categorias`, `branches` |
| `/financeiro/analise` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_inadimplencia` |
| `/financeiro/categorias` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_categorias` |
| `/financeiro/categorias/nova` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_categorias` |
| `/financeiro/categorias/[id]/editar` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_categorias` |
| `/financeiro/carteira` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_contas_bancarias` |
| `/financeiro/carteira/nova` | admin, financeiro, contador (e os seis cargos que valem como admin) | — |
| `/financeiro/carteira/[id]` | admin, financeiro, contador (e os seis cargos que valem como admin) | `fin_contas_bancarias` |
| `/financeiro/sangrias` | admin, financeiro, contador (e os seis cargos que valem como admin) | `caixa_sangrias`, `sangria_anexos`, `branches`, `lojas_para_sangria`, `contas_para_deposito` |
| `/financeiro/sangrias/[id]` | admin, financeiro, contador (e os seis cargos que valem como admin) | `caixa_sangrias`, `sangria_anexos` |
| `/financeiro/comprovantes` | admin, financeiro, contador (e os seis cargos que valem como admin) | `venda_comprovantes`, `venda_comprovante_anexos`, `organizations`, `branches`, `comprovantes_totais`, `lojas_para_comprovante` |
| `/financeiro/comprovantes/[id]` | admin, financeiro, contador (e os seis cargos que valem como admin) | `venda_comprovantes`, `venda_comprovante_anexos` |
| `/financeiro/migrar` | admin | `organizations`, `branches`, `fin_lancamentos` |

### 12 Financeiro: Caixa

| Tela | Quem abre | Banco |
|---|---|---|
| `/financeiro/caixa` | admin, financeiro; contador (só lê) | `fin_fluxo_diario`, `fin_fluxo_mensal`, `fin_lancamentos`, `fin_dre`, `fin_diario`, `fin_categorias` e outras |

### 12 Financeiro: Fluxo de caixa

| Tela | Quem abre | Banco |
|---|---|---|
| `/financeiro/fluxo-caixa` | admin, financeiro; pessoas com a tela compartilhada (acesso_telas) | `fin_fluxo_pagar_somas`, `fin_fluxo_previsoes`, `fin_fluxo_motivos`, `fin_fluxo_notas`, `fin_fluxo_classes`, `fin_fluxo_planilha` e outras |
| `/financeiro/fluxo-caixa/ajustes` | admin, financeiro; pessoas com a tela compartilhada (acesso_telas) | `fin_fluxo_pagar_importacoes`, `fin_fluxo_classes`, `fin_categorias`, `acesso_telas`, `profiles` |

### 12 Financeiro: Diferença de caixa

| Tela | Quem abre | Banco |
|---|---|---|
| `/financeiro/diferenca-caixa` | admin, financeiro | `caixa_diferencas`, `caixa_coletas`, `caixa_quebra_folha_ligada`, `branches` |
| `/financeiro/diferenca-caixa/[id]` | admin, financeiro | `caixa_diferencas`, `caixa_anexos`, `caixa_folha_travada`, `caixa_funcionarios`, `caixa_usuarios` |
| `/financeiro/diferenca-caixa/nova` | admin, financeiro | `caixa_funcionarios`, `branches`, `organizations` |
| `/financeiro/diferenca-caixa/importar` | admin, financeiro | `caixa_diferencas`, `caixa_funcionarios`, `branches` |
| `/financeiro/diferenca-caixa/operadores` | admin, financeiro | `caixa_operadores_resumo`, `caixa_funcionarios` |
| `/financeiro/diferenca-caixa/gestores` | admin, financeiro | `caixa_gestores`, `caixa_usuarios`, `branches`, `caixa_diferencas` |
| `/financeiro/diferenca-caixa/avisos` | admin, financeiro | `caixa_avisos`, `sistema_config`, `caixa_diferencas`, `profiles` |
| `/caixa` | admin, financeiro, coordenador, gerente, usuario | `caixa_diferencas`, `caixa_anexos`, `caixa_quebra_folha_ligada` |

### 12 Financeiro: Retiradas de caixa

| Tela | Quem abre | Banco |
|---|---|---|
| `/financeiro/retiradas` | admin, financeiro | `caixa_movimentos`, `caixa_movimentos_coletas`, `caixa_sangrias`, `caixa_retirada_conferencias`, `branches`, `fin_contas_bancarias` |

### 13 DDA x Trier (FCT)

| Tela | Quem abre | Banco |
|---|---|---|
| `/conciliacao` | admin (e os cargos equivalentes), financeiro e contador (só leitura) | `conc_conciliacoes`, `conc_resumo_periodo`, `conc_itens`, `conc_pendencias`, `conc_arquivos`, `profiles` |
| `/conciliacao/[id]` | admin (e os cargos equivalentes), financeiro e contador (só leitura); enviar ao Omie só admin e financeiro | `conc_conciliacoes`, `conc_itens`, `conc_contagem_abas`, `conc_resumo_periodo`, `conc_pendencias`, `conc_arquivos` e outras |
| `/conciliacao/arquivos` | admin (e os cargos equivalentes), financeiro e contador (só leitura); enviar e arquivar só admin e financeiro | `conc_arquivos`, `conc_conciliacoes`, `branches`, `profiles` |
| `/conciliacao/nova` | admin (e os cargos equivalentes) e financeiro | `conc_arquivos`, `conc_config` |
| `/conciliacao/pendencias` | admin (e os cargos equivalentes), financeiro e contador (só leitura); tratar só admin e financeiro | `conc_pendencias`, `conc_itens`, `profiles`, `branches` |
| `/conciliacao/de-para` | admin (e os cargos equivalentes), financeiro e contador (só leitura); alterar só admin e financeiro | `conc_depara`, `conc_aprendizado` |
| `/conciliacao/de-para/novo` | admin (e os cargos equivalentes) e financeiro | — |
| `/conciliacao/de-para/[id]/editar` | admin (e os cargos equivalentes) e financeiro | `conc_depara` |
| `/conciliacao/regras` | admin (e os cargos equivalentes), financeiro e contador (só leitura); alterar só admin e financeiro | `conc_regras`, `conc_pendencias`, `conc_itens`, `conc_conciliacoes` |
| `/conciliacao/regras/nova` | admin (e os cargos equivalentes) e financeiro | `conc_config`, `conc_regras`, `conc_pendencias`, `conc_itens` |
| `/conciliacao/regras/[id]/editar` | admin (e os cargos equivalentes) e financeiro | `conc_regras`, `conc_config`, `conc_pendencias`, `conc_itens` |
| `/conciliacao/omie` | admin (e os cargos equivalentes), financeiro e contador (só leitura); a gravação de conc_config é só do admin na RLS | `conc_config`, `conc_enviados_omie`, `conc_arquivos`, `profiles` |
| `/conciliacao/fornecedores` | admin (e os cargos equivalentes), financeiro e contador (só leitura) | `conc_fornecedores_lista`, `conc_boletos_vistos` |
| `/conciliacao/fornecedores/[raiz]` | admin (e os cargos equivalentes), financeiro e contador (só leitura) | `conc_fornecedor_ficha`, `conc_boletos_da_raiz`, `conc_aprendizado`, `conc_pendencias` |

### 13 DDA x Trier GI (desligada)

| Tela | Quem abre | Banco |
|---|---|---|
| `/conciliacao-gi` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_conciliacoes`, `gi_conc_pendencias`, `gi_conc_arquivos` |
| `/conciliacao-gi/[id]` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_conciliacoes`, `gi_conc_itens`, `gi_conc_pendencias` |
| `/conciliacao-gi/arquivos` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_arquivos` |
| `/conciliacao-gi/nova` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_arquivos`, `gi_conc_filiais` |
| `/conciliacao-gi/pendencias` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_pendencias`, `gi_conc_itens` |
| `/conciliacao-gi/de-para` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_depara`, `gi_conc_aprendizado` |
| `/conciliacao-gi/de-para/novo` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | — |
| `/conciliacao-gi/de-para/[id]/editar` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_depara` |
| `/conciliacao-gi/regras` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_regras`, `gi_conc_pendencias` |
| `/conciliacao-gi/regras/nova` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_regras`, `gi_conc_pendencias` |
| `/conciliacao-gi/regras/[id]/editar` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_regras`, `gi_conc_pendencias` |
| `/conciliacao-gi/fornecedores` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_fornecedores_lista` |
| `/conciliacao-gi/fornecedores/[raiz]` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_fornecedor_ficha`, `gi_conc_boletos_vistos`, `gi_conc_pendencias` |
| `/conciliacao-gi/filiais` | ninguém pela tela (desligada). A RLS repete a da FCT: escrita de admin e financeiro, leitura também do contador | `gi_conc_filiais`, `profiles` |

### 14 Automações

| Tela | Quem abre | Banco |
|---|---|---|
| `/conciliacao/robos` | admin, financeiro (configurar e agentes: só admin) | `conc_config`, `conc_arquivos`, `integracao_diagnosticos`, `conc_agentes` |
| `/vendas/robo` | admin | `vendas_coletas`, `vendas_filial_dia` |
| `/configuracoes/integracoes` | admin | `integracao_status_segredos`, `conc_agentes`, `integracao_diagnosticos` |

### 15 Administração

| Tela | Quem abre | Banco |
|---|---|---|
| `/configuracoes/usuarios` | administrador e os seis cargos que valem como ele, se o módulo Administração não estiver bloqueado | `profiles`, `usuarios_acesso`, `employees`, `branches` |
| `/configuracoes/usuarios/novo` | administrador e os seis cargos que valem como ele, se o módulo Administração não estiver bloqueado | `branches`, `employees`, `profiles` |
| `/configuracoes/usuarios/[id]/editar` | administrador e os seis cargos que valem como ele, se o módulo Administração não estiver bloqueado | `profiles`, `user_branch_access`, `acesso_telas`, `denuncia_responsaveis`, `branches`, `employees` |
| `/configuracoes/acessos` | administrador e os seis cargos que valem como ele, se o módulo Administração não estiver bloqueado | `acesso_solicitacoes`, `profiles` |
| `/configuracoes/permissoes` | administrador e os seis cargos que valem como ele, se o módulo Administração não estiver bloqueado | — |
| `/configuracoes/auditoria` | administrador e os seis cargos que valem como ele, se o módulo Administração não estiver bloqueado | `audit_logs`, `profiles` |
| `/configuracoes/integracoes` | administrador e os seis cargos que valem como ele, se o módulo Administração não estiver bloqueado | `integracao_status_segredos`, `integracao_ler_segredos_servico`, `conc_agentes`, `integracao_diagnosticos` |
| `/sem-acesso` | todo logado | `acesso_solicitacoes` |

### 15 Login, convite e senha

| Tela | Quem abre | Banco |
|---|---|---|
| `/login` | público | — |
| `/recuperar-senha` | público | — |
| `/auth/acesso/[token]` | público: quem tem o link do e-mail | `acesso_links`, `profiles` |
| `/auth/atualizar-senha` | quem abriu o link do e-mail há menos de 15 minutos | — |
| `/contratar/[token]` | público: candidato com o link | `rh_contratacoes` |
| `/relogio` | login do relógio da loja, administrador, RH, gerente e coordenador | `branches` |
| `/relogio/entrar/[token]/confirmar` | público: quem tem o endereço do relógio | — |

### Casca do sistema

| Tela | Quem abre | Banco |
|---|---|---|
| `/portal` | todos os logados | — |
| `/` | todos | — |
| `/sem-acesso` | todos os logados | `acesso_solicitacoes` |
| `(moldura` | todos os logados; relógio vai para /relogio | `profiles`, `acesso_telas`, `branches`, `vendas_vendedor_vinculo`, `avisos` |
| `/manifest.webmanifest` | público | — |
| `/offline.html` | público | — |
| `/vitrine` | só em desenvolvimento | — |

Regras de negócio, trechos incompletos e código repetido, com arquivo e linha, estão na aba Inventário da planilha do responsável.
