# Auditoria do Portal FCT: acompanhamento

Em que pé está o trabalho e como continuar. Quem retomar em outra sessão começa por aqui.

**Situação em 23/12/2026:** a primeira entrega está em produção (PRs 32 e 33; 27 migrações, mais a 0132). As próximas partes esperam o pedido do responsável e vão em entregas pequenas, cada uma no ar antes da seguinte.

## Documentos

| Documento | Conteúdo |
|---|---|
| [AUDITORIA_SEGUNDA_RODADA.md](AUDITORIA_SEGUNDA_RODADA.md) | segunda auditoria: andamento, decisões e próximos passos |
| [RELATORIO_FINAL_SEGUNDA_RODADA.md](RELATORIO_FINAL_SEGUNDA_RODADA.md) | segunda auditoria: resultado, testes, implantação e checklist |
| [MAPA_DO_SISTEMA.md](MAPA_DO_SISTEMA.md) | telas, cargos, tabelas, integrações e robôs |
| [BUGS_IDENTIFICADOS.md](BUGS_IDENTIFICADOS.md) | totais por módulo e lista do que foi corrigido |
| [CORRECOES_REALIZADAS.md](CORRECOES_REALIZADAS.md) | causa, impacto, correção e teste de cada ponto |
| [PERFORMANCE.md](PERFORMANCE.md) | medidas antes e depois |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | cores, componentes e regras de tela |
| [TESTES.md](TESTES.md) | como rodar, o que cobre e resultados |
| [PENDENCIAS.md](PENDENCIAS.md) | decisões, dependências externas e próximas partes |
| [CHANGELOG.md](CHANGELOG.md) | o que mudou para quem usa |
| [PLANO_DE_IMPLANTACAO.md](PLANO_DE_IMPLANTACAO.md) e [PLANO_DE_ROLLBACK.md](PLANO_DE_ROLLBACK.md) | como publicar e como voltar atrás |

O repositório é público. O detalhe dos pontos abertos fica fora dele: numa planilha entregue ao responsável e na pasta `docs/auditoria/_local/`, que o Git ignora e só existe na máquina onde a auditoria foi feita (`ferramentas/` tem os scripts que geram estes documentos).

## Fases

| Fase | Situação |
|---|---|
| 1. Mapeamento | feita |
| 2. Nove correções prioritárias | feitas e no ar |
| 3. Auditoria por módulo | leitura feita; 149 de 931 pontos corrigidos |
| 4. Banco e desempenho | as telas que caíam foram resolvidas e medidas; restam pontos na lista |
| 5. Regras de negócio | importações, gravações e fechamento revistos; o que depende da empresa está em Decisões |
| 6. Redesenho | não começou; o padrão atual está documentado |
| 7. Funcionalidades novas | não começou |
| 8. Evolução dos Chamados | começou só o vínculo com o equipamento |
| 9. Segurança e LGPD | dados pessoais, contas e trilha corrigidos; restam pontos na lista |
| 10. Testes | regras, componentes e banco prontos; falta ponta a ponta automático |
| 11. Validação final | feita para esta entrega |

## Situação por módulo

| Módulo | Analisado | Pontos | Corrigidos e no ar | Correção testada | Abertos: alta / média / baixa | Esperam decisão | Validado pelo dono do processo | Dependência externa |
|---|---|---:|---:|---|---|---:|---|---|
| 01 Diretoria Estratégica | [x] | 32 | 5 | [x] | 0 / 22 / 5 | 4 | [ ] | nenhuma |
| 02 Folha | [x] | 2 | 0 | [ ] | 0 / 0 / 2 | 0 | [ ] | planilha da contabilidade |
| 03 Recursos Humanos | [x] | 83 | 10 | [x] | 6 / 52 / 15 | 16 | [ ] | planilha da contabilidade |
| 04 Ponto Eletrônico | [x] | 83 | 7 | [x] | 7 / 49 / 20 | 14 | [ ] | leitor de digital no computador da loja |
| 05 Operações | [x] | 124 | 18 | [x] | 2 / 74 / 30 | 20 | [ ] | Trier e Omie |
| 06 Coordenação Regional | [x] | 14 | 0 | [ ] | 0 / 6 / 8 | 4 | [ ] | nenhuma |
| 07 Auditoria de Lojas | [x] | 50 | 0 | [ ] | 5 / 25 / 20 | 6 | [ ] | Trier |
| 08 Comercial | [x] | 84 | 11 | [x] | 2 / 45 / 26 | 10 | [ ] | Trier, Bunker, Click e Google Places |
| 09 Compras | [x] | 34 | 1 | [x] | 3 / 24 / 6 | 4 | [ ] | Trier e Click |
| 10 Manutenção | [x] | 15 | 4 | [x] | 0 / 7 / 4 | 3 | [ ] | agente do WhatsApp |
| 11 Tecnologia da Informação | [x] | 14 | 6 | [x] | 1 / 5 / 2 | 4 | [ ] | agente do WhatsApp |
| 12 Financeiro | [x] | 163 | 26 | [x] | 3 / 100 / 34 | 36 | [ ] | Omie, Trier e planilhas do contador |
| 13 DDA × Trier | [x] | 93 | 7 | [x] | 3 / 64 / 19 | 8 | [ ] | arquivo de retorno do banco, Trier e Omie |
| 14 Automações | [x] | 39 | 13 | [x] | 1 / 21 / 4 | 4 | [ ] | Trier, Omie, Bunker e Click |
| 15 Administração | [x] | 61 | 22 | [x] | 0 / 17 / 22 | 7 | [ ] | nenhuma |
| Casca (login, menu, início, busca) | [x] | 24 | 18 | [x] | 0 / 3 / 3 | 1 | [ ] | nenhuma |
| Banco de dados | [x] | 16 | 1 | [x] | 1 / 10 / 4 | 3 | [ ] | nenhuma |

Nenhum módulo está concluído: falta a validação de quem usa e restam 782 pontos (34 de gravidade alta, nenhum crítico). Em 251 deles o trecho do código mudou depois da leitura, então podem já estar resolvidos e precisam de nova conferência antes de mexer.

## Decisões tomadas

1. O código novo funciona com o banco antigo e com o novo; por isso entra antes das migrações.
2. Regra financeira, trabalhista ou de acesso em dúvida fica como está. Quando a melhoria já está pronta, entra desligada em Administração → Recursos.
3. Falha de segurança em aberto não é descrita em arquivo que vai para o Git.
4. Os nove itens prioritários vieram antes do resto; redesenho e funções novas ficaram para depois das correções.

## Como continuar

1. Partir de `main` atualizada, numa branch nova por parte.
2. Escolher a parte em [PENDENCIAS.md](PENDENCIAS.md) e abrir os pontos dela na planilha.
3. Conferir se o ponto ainda existe no código, corrigir, testar e registrar em `_local/estado/<parte>.json`.
4. Rodar `python docs/auditoria/_local/ferramentas/publicar.py` e `fechar.py` para atualizar os documentos.
5. Publicar seguindo o plano de implantação.
