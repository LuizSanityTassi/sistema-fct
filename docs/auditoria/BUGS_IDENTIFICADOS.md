# Problemas identificados

Leitura integral de 15 módulos, da casca do sistema e do banco, em 22/12/2026. Cada ponto crítico ou alto foi conferido por uma segunda leitura.

O repositório é público. Por isso aqui ficam os totais e o que **já foi corrigido e publicado**. A lista completa dos pontos abertos, com arquivo, causa e impacto, está na planilha entregue ao responsável pelo portal.

## Totais

| Módulo | Pontos | Corrigidos | Abertos: alta | média | baixa |
|---|---:|---:|---:|---:|---:|
| 01 Diretoria Estratégica | 32 | 5 | 0 | 22 | 5 |
| 02 Folha | 2 | 0 | 0 | 0 | 2 |
| 03 Recursos Humanos | 83 | 10 | 6 | 52 | 15 |
| 04 Ponto Eletrônico | 83 | 7 | 7 | 49 | 20 |
| 05 Operações | 124 | 18 | 2 | 74 | 30 |
| 06 Coordenação Regional | 14 | 0 | 0 | 6 | 8 |
| 07 Auditoria de Lojas | 50 | 0 | 5 | 25 | 20 |
| 08 Comercial | 84 | 11 | 2 | 45 | 26 |
| 09 Compras | 34 | 1 | 3 | 24 | 6 |
| 10 Manutenção | 15 | 4 | 0 | 7 | 4 |
| 11 Tecnologia da Informação | 14 | 6 | 1 | 5 | 2 |
| 12 Financeiro | 163 | 26 | 3 | 100 | 34 |
| 13 DDA × Trier | 93 | 7 | 3 | 64 | 19 |
| 14 Automações | 39 | 13 | 1 | 21 | 4 |
| 15 Administração | 61 | 22 | 0 | 17 | 22 |
| Casca (login, menu, início, busca) | 24 | 18 | 0 | 3 | 3 |
| Banco de dados | 16 | 1 | 1 | 10 | 4 |
| **Total** | **931** | **149** | **34** | **524** | **224** |

Nenhum ponto crítico ficou aberto: os 6 foram corrigidos e publicados.

## Corrigidos

| ID | Módulo | Gravidade | Arquivo | Problema |
|---|---|---|---|---|
| INI-01 | 01 Diretoria Estratégica | Alta | `src/lib/ia/ferramentas.ts`:384 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| INI-18 | 01 Diretoria Estratégica | Alta | `src/app/(app)/rh/aso/actions.ts`:80 | Funcionário que renovou o ASO continua contado como vencido no painel, na Central, no sino, na lista e na situação da filial. |
| INI-15 | 01 Diretoria Estratégica | Média | `src/lib/ia/ferramentas.ts`:117 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| INI-37 | 01 Diretoria Estratégica | Média | `src/lib/data/perguntas.ts`:69 | Leitura em páginas sem ordem única. |
| INI-25 | 01 Diretoria Estratégica | Baixa | `src/lib/perguntas/catalogo.ts`:62 | A pergunta "Quais pendências estão vencidas ou vencem nos próximos 7 dias?" nunca mostra vencida. |
| RH-01 | 03 Recursos Humanos | Crítica | `src/lib/formatos.ts`:74 | Salário digitado como "2.500" é gravado como R$ 2,50. |
| EXT-rh-1 | 03 Recursos Humanos | Alta | `src/app/(app)/rh/aso/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-rh-acoes | 03 Recursos Humanos | Alta | `src/app/(app)/rh/aso/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| RH-03 | 03 Recursos Humanos | Alta | `supabase/migrations/0200_ponto_extra_coordenador.sql`:29 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| RH-09 | 03 Recursos Humanos | Alta | `src/lib/data/documentos.ts`:240 | ASO antigo já renovado continua como vencido no cartão e na lista do RH, no sino, no painel inicial e no painel por filial. |
| RH-12 | 03 Recursos Humanos | Alta | `src/app/contratar/[token]/formulario-contratacao.tsx`:41 | Um campo errado apaga tudo o que foi digitado. |
| RH-13 | 03 Recursos Humanos | Alta | `src/lib/rh/contratacao.ts`:72 | Envio acima de 4,5 MB é recusado antes de chegar ao sistema. |
| RH-31 | 03 Recursos Humanos | Alta | `src/app/(app)/denuncias/recebidas/[id]/resposta-form.tsx`:17 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-rh-2 | 03 Recursos Humanos | Média | `src/app/(app)/rh/contratacoes/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| RH-76 | 03 Recursos Humanos | Média | `src/app/(app)/dashboard/error.tsx`:1 | Nas telas de RH e Folha, um erro de leitura derruba a página inteira e mostra a tela padrão do Next, em inglês. |
| PON-01 | 04 Ponto Eletrônico | Crítica | `supabase/migrations/0160_relogio_digital_liberada.sql`:9 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| PON-02 | 04 Ponto Eletrônico | Alta | `supabase/migrations/0149_ponto_escritorio_qualquer_filial.sql`:78 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| PON-45 | 04 Ponto Eletrônico | Alta | `supabase/migrations/0200_ponto_extra_coordenador.sql`:29 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| PON-03 | 04 Ponto Eletrônico | Média | `supabase/migrations/0149_ponto_escritorio_qualquer_filial.sql`:93 | Duas chamadas ao mesmo tempo gravam duas marcações. |
| PON-12 | 04 Ponto Eletrônico | Média | `supabase/migrations/0149_ponto_escritorio_qualquer_filial.sql`:48 | Depois da meia-noite a contagem do dia volta a zero e o relógio sugere "1ª entrada" para quem está saindo do turno da noite. |
| PON-61 | 04 Ponto Eletrônico | Média | `supabase/migrations/0149_ponto_escritorio_qualquer_filial.sql`:36 | Duas pessoas podem ter a mesma matrícula no mesmo relógio. |
| PON-62 | 04 Ponto Eletrônico | Média | `src/lib/data/pendencias.ts`:619 | O aviso "Ponto do mês ainda não foi fechado" some para todas as filiais quando a primeira fecha. |
| CHA-03 | 05 Operações | Alta | `src/app/(app)/chamados/chamado-form.tsx`:85 | A tela promete anexo de até 20 MB, mas o arquivo passa pelo servidor da Vercel, que recusa envio acima de 4,5 MB. |
| EXT-operacoes-1 | 05 Operações | Alta | `src/app/(app)/filiais/documentos-actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-operacoes-acoes | 05 Operações | Alta | `src/app/(app)/comprovantes/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| OPE-12 | 05 Operações | Alta | `supabase/migrations/0114_rh_assinatura_ficha_registro.sql`:83 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| CHA-32 | 05 Operações | Média | `src/lib/data/pendencias.ts`:391 | O aviso crítico "SLA estourado" e o "sem responsável" de RH e Financeiro contam chamados que outros setores atendem. |
| CHA-35 | 05 Operações | Média | `src/app/(app)/dashboard/error.tsx`:9 | Se uma consulta falha em chamados, TI ou manutenção, a pessoa cai na página de erro padrão do Next, em inglês e sem o menu do portal. |
| EXT-operacoes-2 | 05 Operações | Média | `src/lib/data/filial-documentos.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-operacoes-3 | 05 Operações | Média | `src/app/(app)/filiais/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| OPE-02 | 05 Operações | Média | `src/lib/data/sangrias.ts`:49 | O total em dinheiro das sangrias é somado na aplicação em cima de uma leitura cortada em 1.000 linhas. |
| OPE-03 | 05 Operações | Média | `src/lib/data/sangrias.ts`:47 | Página além do fim mostra 'Nada a conferir'. |
| OPE-46 | 05 Operações | Média | `src/lib/data/pendencias.ts`:308 | Documento marcado 'Sem documento' que ainda guarda um vencimento antigo não entra em nenhuma pendência. |
| OPE-48 | 05 Operações | Média | `src/lib/sangrias/rotulos.ts`:29 | Um zero a mais nos centavos multiplica o valor por mil: '48,210' é gravado como R$ 48.210,00. |
| CHA-38 | 05 Operações | Baixa | `src/lib/data/dashboard-comparativos.ts`:147 | No início, "N resolvido(s) no mês" deixa de fora os chamados antigos resolvidos agora. |
| EXT-operacoes-4 | 05 Operações | Baixa | `src/app/(app)/relatorios/page.tsx` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-operacoes-busca | 05 Operações | Baixa | `src/lib/comprovantes/rotulos.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-operacoes-mapa | 05 Operações | Baixa | `src/lib/comprovantes/rotulos.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| OPE-37 | 05 Operações | Baixa | `src/lib/data/sangrias.ts`:23 | Data que não existe (2026-02-31) ou mês 13 na URL vira tela de erro. |
| OPE-56 | 05 Operações | Baixa | `src/lib/sangrias/envio-omie.ts`:204 | Quando o Omie bloqueia a API no meio da leva, as sangrias que faltavam somem do resumo. |
| EXT-comercial-1 | 08 Comercial | Alta | `src/app/api/cron/crm-bunker-historico/route.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-comercial-acoes | 08 Comercial | Alta | `src/app/(app)/micromarketing/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| COM-12 | 08 Comercial | Média | `src/app/(app)/layout.tsx`:1 | Quando uma leitura falha, as telas do Comercial (e as outras do portal) mostram a página de erro padrão do Next, em inglês. |
| EXT-comercial-2 | 08 Comercial | Média | `src/app/api/cron/vendas-hoje/route.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-comercial-3 | 08 Comercial | Média | `src/app/(app)/micromarketing/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-comercial-4 | 08 Comercial | Média | `src/lib/vendas/leitores.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-comercial-6 | 08 Comercial | Média | `src/app/cartazes/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-comercial-5 | 08 Comercial | Baixa | `src/app/(app)/vendas/crm/page.tsx` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-comercial-busca | 08 Comercial | Baixa | `src/lib/data/click-produtos.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-comercial-dias | 08 Comercial | Baixa | `src/lib/crm/bunker-api.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-comercial-mapa | 08 Comercial | Baixa | `src/lib/cartazes/regras.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| CMP-60 | 09 Compras | Alta | `src/app/(app)/compras/agenda/actions.ts`:50 | Quem digita "2.500" no pedido mínimo ou no valor da compra grava R$ 2,50. |
| EXT-chamados-1 | 10 Manutenção | Alta | `src/app/(app)/chamados/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-chamados-acoes | 10 Manutenção | Alta | `src/app/(app)/chamados/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-chamados-2 | 10 Manutenção | Média | `src/app/(app)/chamados/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-chamados-busca | 10 Manutenção | Baixa | `src/lib/data/ti.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| CHA-05 | 11 Tecnologia da Informação | Alta | `src/app/(app)/ti/ativos/ativo-form.tsx`:123 | Editar qualquer dado do equipamento apaga o responsável quando ele não está na lista do formulário. |
| CHA-39 | 11 Tecnologia da Informação | Alta | `src/lib/formatos.ts`:74 | Quem digita "2.200" para dois mil e duzentos grava R$ 2,20, sem nenhum aviso. |
| CHA-14 | 11 Tecnologia da Informação | Média | `supabase/migrations/0062_faxina_banco.sql`:60 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| CHA-57 | 11 Tecnologia da Informação | Média | `src/app/(app)/ti/ativos/[id]/page.tsx`:56 | "Abrir chamado" na ficha do equipamento só escreve o nome dele no título. |
| CHA-58 | 11 Tecnologia da Informação | Baixa | `src/app/(app)/ti/ativos/actions.ts`:67 | O código de patrimônio automático pode falhar com uma mensagem que não faz sentido ou sair com o código de loja errado. |
| CHA-75 | 11 Tecnologia da Informação | Baixa | `src/lib/data/ti.ts`:40 | A garantia do equipamento é cadastrada, mas o sistema não avisa quando está acabando nem mostra na lista. |
| EXT-financeiro-a-1 | 12 Financeiro | Alta | `src/app/(app)/financeiro/importar/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-financeiro-a-acoes | 12 Financeiro | Alta | `src/app/(app)/financeiro/trava-contabil-actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-financeiro-b-acoes | 12 Financeiro | Alta | `src/app/(app)/financeiro/caixa/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| FIA-01 | 12 Financeiro | Alta | `supabase/migrations/0141_dre_sem_itajai_blumenau.sql`:56 | As nove filiais fora da DRE (F201 a F205 e F501 a F504) perdem o histórico quando alguém reimporta um mês antigo da planilha ou digita um valor delas. |
| FIB-01 | 12 Financeiro | Alta | `src/lib/formatos.ts`:74 | O leitor de valores digitados (lerDecimal) lê o ponto de milhar como ponto decimal. |
| FIB-04 | 12 Financeiro | Alta | `src/lib/data/retiradas.ts`:42 | Várias leituras pedem até 10.000 ou 5.000 linhas, mas a API devolve no máximo 1.000. |
| EXT-financeiro-a-2 | 12 Financeiro | Média | `src/app/(app)/financeiro/dre/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-financeiro-b-1 | 12 Financeiro | Média | `src/app/api/cron/pagar-omie/route.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-financeiro-b-2 | 12 Financeiro | Média | `src/app/(app)/financeiro/caixa/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| FIA-08 | 12 Financeiro | Média | `src/lib/data/sangrias.ts`:39 | Na Conferência de sangrias, os cartões Conferida e Cancelada aparecem com 0 e R$ 0,00 na tela padrão. |
| FIA-09 | 12 Financeiro | Média | `src/lib/data/sangrias.ts`:49 | Os totais das sangrias são somados sobre no máximo 1.000 linhas. |
| FIA-20 | 12 Financeiro | Média | `src/app/(app)/dashboard/error.tsx`:1 | As telas do Financeiro não têm página de erro própria. |
| FIA-22 | 12 Financeiro | Média | `supabase/migrations/0056_dre_rateios.sql`:19 | "ICMS" e "icms" viram dois rateios do mesmo mês e contam duas vezes na DRE. |
| FIA-43 | 12 Financeiro | Média | `src/lib/data/sangrias.ts`:83 | Várias leituras ignoram o erro da consulta. |
| FIB-12 | 12 Financeiro | Média | `src/lib/fluxo-caixa/sincronizar-pagar.ts`:116 | Quando o tempo da sincronização acaba no meio, a tela mostra sucesso. |
| FIB-16 | 12 Financeiro | Média | `src/lib/fluxo-caixa/sincronizar-pagar.ts`:151 | Na rodada completa (de 46 dias até 24 meses), um erro em uma empresa trava as duas. |
| FIB-17 | 12 Financeiro | Média | `src/lib/fluxo-caixa/sincronizar-pagar.ts`:70 | A leitura do Omie confere só a quantidade de títulos. |
| FIB-30 | 12 Financeiro | Média | `src/app/(app)/financeiro/caixa-contabil/celula-editavel.tsx`:93 | Os valores do Caixa e do Fluxo só podem ser editados com o mouse. |
| FIB-37 | 12 Financeiro | Média | `src/lib/data/retiradas.ts`:147 | A loja continua marcada como Conferido mesmo que os valores mudem depois. |
| FIB-79 | 12 Financeiro | Média | `supabase/migrations/0219_fluxo_sincronizar_pagar_omie.sql`:36 | Duas sincronizações ao mesmo tempo podem gravar o a pagar em dobro. |
| FIA-56 | 12 Financeiro | Baixa | `src/lib/data/comprovantes.ts`:208 | Na conferência de comprovante, o botão "Próximo" fica alternando entre os dois mais antigos. |
| FIB-58 | 12 Financeiro | Baixa | `supabase/migrations/0074_fluxo_caixa.sql`:168 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| FIB-59 | 12 Financeiro | Baixa | `supabase/migrations/0074_fluxo_caixa.sql`:22 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| FIB-67 | 12 Financeiro | Baixa | `src/lib/data/retiradas.ts`:136 | O texto N caixas, embaixo do valor retirado, conta retiradas, não caixas. |
| FIB-68 | 12 Financeiro | Baixa | `src/app/(app)/financeiro/retiradas/conferencia-form.tsx`:24 | Se a gravação da conferência falhar, o comentário digitado some. |
| FIB-77 | 12 Financeiro | Baixa | `src/app/(app)/financeiro/retiradas/page.tsx`:220 | No celular, o total das retiradas e o total declarado ficam fora do alinhamento, à direita da coluna de valores. |
| DDA-01 | 13 DDA × Trier | Crítica | `src/lib/conciliacao/servico.ts`:465 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| DDA-03 | 13 DDA × Trier | Alta | `src/lib/conciliacao/servico.ts`:577 | Pendência resolvida por envio ao Omie volta para "pendente" na conciliação seguinte. |
| DDA-11 | 13 DDA × Trier | Alta | `supabase/migrations/0131_omie_trava_boleto_reserva.sql`:47 | O envio automático dos "Bateu exato" nunca lança nada. |
| DDA-12 | 13 DDA × Trier | Alta | `src/app/api/cron/omie-exatos/route.ts`:27 | O envio automático olha só as 50 conciliações mais antigas desde 18/12/2026. |
| DDA-04 | 13 DDA × Trier | Média | `src/lib/conciliacao/omie.js`:146 | O mesmo boleto muda de chave quando muda de filial. |
| DDA-23 | 13 DDA × Trier | Média | `src/lib/conciliacao/omie.js`:146 | Dois fornecedores com o mesmo número de documento na mesma filial dividem uma só pendência "só no Trier". |
| DDA-80 | 13 DDA × Trier | Média | `src/lib/data/dashboard-filiais.ts`:47 | A filial vira "Crítica" por ter 5 ou mais "conciliações vencidas". |
| CMP-24 | 14 Automações | Alta | `src/app/api/cron/omie-exatos/route.ts`:28 | O envio automático ao Omie olha sempre as 50 conciliações mais antigas desde 18/12/2026. |
| CMP-53 | 14 Automações | Alta | `src/lib/conciliacao/omie-envio.ts`:340 | O envio automático dos "Bateu exato" ao Omie nunca consegue enviar: as funções do caminho exigem uma pessoa logada, e o robô roda sem pessoa. |
| CMP-33 | 14 Automações | Média | `src/app/(app)/vendas/indicadores/page.tsx`:281 | "Atualizado em …" dos indicadores usa a última rodada terminada, mesmo que tenha falhado, e mistura dois robôs diferentes. |
| CMP-35 | 14 Automações | Média | `src/app/(app)/vendas/robo/buscar-form.tsx`:26 | Na busca de vendas em rodadas, só a primeira usa o período pedido. |
| CMP-36 | 14 Automações | Média | `src/app/(app)/vendas/robo/actions.ts`:32 | "Buscar de novo o que já foi buscado" só vale na primeira rodada. |
| CMP-37 | 14 Automações | Média | `src/lib/vendas/leitura.ts`:234 | "Ler tudo de novo" recomeça sempre da busca mais antiga e nunca passa das 1.000 primeiras. |
| CMP-38 | 14 Automações | Média | `src/lib/vendas/coleta.ts`:105 | Relatório que veio do Trier mas não pôde ser lido conta como feito. |
| CMP-39 | 14 Automações | Média | `src/lib/click/coleta.ts`:61 | A venda do e-commerce que deveria sair da central de televendas pode ficar nela, porque a leitura usada na conta para em 1.000 linhas. |
| CMP-44 | 14 Automações | Média | `src/lib/vendas/leitura.ts`:85 | Os robôs trocam os números do dia apagando tudo e gravando em seguida, em chamadas separadas. |
| CMP-46 | 14 Automações | Média | `src/lib/crm/bunker-api.ts`:288 | Dia do CRM que veio incompleto do Bunker é gravado como bom. |
| CMP-56 | 14 Automações | Média | `src/lib/fluxo-caixa/sincronizar-pagar.ts`:151 | Na sincronização das contas a pagar da Omie, uma empresa com erro impede a outra de avançar. |
| CMP-49 | 14 Automações | Baixa | `src/app/api/cron/vendas-hoje/route.ts`:21 | A conferência da senha dos robôs está copiada em cada rota, em versões diferentes. |
| CMP-55 | 14 Automações | Baixa | `scripts/agente-whatsapp/agente.js`:54 | O agente do WhatsApp guarda na memória que já enviou. |
| SEG-01 | 15 Administração | Crítica | `src/app/(app)/configuracoes/usuarios/usuario-form.tsx`:219 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-admin-seguranca-acoes | 15 Administração | Alta | `src/app/(app)/configuracoes/acessos/actions.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| SEG-02 | 15 Administração | Alta | `supabase/migrations/0001_core_schema.sql`:89 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| SEG-03 | 15 Administração | Alta | `next.config.ts`:10 | Várias telas prometem arquivo de 8, 10, 20, 25 ou 40 MB, mas o arquivo passa pelo servidor. |
| SEG-04 | 15 Administração | Média | `src/lib/auth/session.ts`:36 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| SEG-08 | 15 Administração | Média | `src/lib/auth/session.ts`:43 | Quem é desativado com o portal aberto entra num vaivém entre /login e /portal até o token vencer (até 1 hora). |
| SEG-17 | 15 Administração | Média | `src/lib/auditoria.ts`:55 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| SEG-23 | 15 Administração | Média | `src/components/layout/confirmar-acao.tsx`:56 | Excluir, remover, aprovar, cancelar, fechar mês e desativar não dizem nada quando falham ou quando a pessoa não tem permissão. |
| SEG-26 | 15 Administração | Média | `supabase/migrations/0001_core_schema.sql`:232 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| SEG-27 | 15 Administração | Média | `supabase/migrations/0003_security_hardening.sql`:18 | As migrações do repositório não remontam o banco de produção. |
| EXT-admin-seguranca-busca | 15 Administração | Baixa | `src/lib/data/usuarios.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-admin-seguranca-mapa | 15 Administração | Baixa | `src/lib/data/auditoria.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| SEG-28 | 15 Administração | Baixa | `src/lib/data/auditoria.ts`:69 | Palavras internas do JavaScript, como toString e constructor, passam como filtro ou opção válida em 33 pontos do portal. |
| SEG-31 | 15 Administração | Baixa | `src/lib/data/usuarios.ts`:35 | Página que não existe mais derruba a lista de usuários e a trilha de auditoria. |
| SEG-35 | 15 Administração | Baixa | `supabase/migrations/0209_equipe_manutencao.sql`:43 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| SEG-38 | 15 Administração | Baixa | `src/lib/data/usuarios.ts`:81 | As contagens e listas da tela de usuários leem no máximo 1.000 linhas, embora o código peça 5.000. |
| SEG-39 | 15 Administração | Baixa | `supabase/migrations/0074_fluxo_caixa.sql`:25 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| SEG-40 | 15 Administração | Baixa | `src/lib/supabase/middleware.ts`:56 | Quando a sessão é renovada no mesmo pedido em que o portal redireciona, a sessão nova se perde. |
| SEG-41 | 15 Administração | Baixa | `src/lib/supabase/middleware.ts`:43 | Com a sessão vencida, as rotas de API respondem com a página de login em vez de dizer que o login venceu. |
| SEG-44 | 15 Administração | Baixa | `src/lib/nav.ts`:977 | Uma tela nova que não for colocada no menu abre para qualquer pessoa logada. |
| SEG-45 | 15 Administração | Baixa | `src/app/(app)/chamados/actions.ts`:232 | Dá para atribuir um chamado a uma pessoa desativada, ou a alguém que nem aparece na lista de atendentes. |
| SEG-47 | 15 Administração | Baixa | `src/app/api/vendas/relatorio-vendedor/route.ts`:27 | Há código de uso único em produção: um relatório avulso do Trier que nenhuma tela chama e um modo de teste dentro da rotina de retiradas. |
| INI-02 | Casca (login, menu, início, busca) | Crítica | `src/lib/formatos.ts`:74 | Valor digitado com ponto de milhar e sem centavos é gravado mil vezes menor. |
| INI-49 | Casca (login, menu, início, busca) | Crítica | `src/app/(app)/configuracoes/usuarios/usuario-form.tsx`:219 | Convidar um usuário pode criar um administrador sem querer. |
| EXT-inicio-acoes | Casca (login, menu, início, busca) | Alta | `src/app/api/perguntas/[id]/route.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| INI-50 | Casca (login, menu, início, busca) | Alta | `src/app/(app)/rh/funcionarios/funcionario-form.tsx`:156 | Qualquer erro de validação apaga tudo o que a pessoa digitou. |
| INI-51 | Casca (login, menu, início, busca) | Alta | `src/components/form/campo.tsx`:66 | Os campos de lista não acompanham a tela. |
| EXT-inicio-1 | Casca (login, menu, início, busca) | Média | `src/lib/data/dashboard-filiais.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| INI-07 | Casca (login, menu, início, busca) | Média | `src/app/(app)/sem-acesso/page.tsx`:20 | Quem teve o módulo bloqueado lê "Você já tem acesso" na tela de acesso negado. |
| INI-08 | Casca (login, menu, início, busca) | Média | `src/lib/auth/session.ts`:36 | Se a leitura do perfil falhar, a pessoa vira usuário comum, sem loja, e os bloqueios somem. |
| INI-09 | Casca (login, menu, início, busca) | Média | `src/lib/auth/session.ts`:43 | Usuário desativado entra em laço de redirecionamento entre /login e /portal até o token vencer. |
| INI-11 | Casca (login, menu, início, busca) | Média | `src/lib/perguntas/catalogo.ts`:144 | Tela liberada para uma pessoa não conta nas Perguntas prontas, na busca nem no relatório pronto da IA. |
| INI-33 | Casca (login, menu, início, busca) | Média | `src/components/layout/confirmar-acao.tsx`:56 | Só o painel tem tela de erro. |
| INI-34 | Casca (login, menu, início, busca) | Média | `src/components/layout/sino-pendencias.tsx`:26 | O sino não sabe dizer que falhou. |
| INI-38 | Casca (login, menu, início, busca) | Média | `src/lib/formatos.ts`:79 | Depois das 21h, "hoje" vira amanhã em várias telas. |
| INI-39 | Casca (login, menu, início, busca) | Média | `src/lib/relatorios/csv.ts`:24 | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-inicio-2 | Casca (login, menu, início, busca) | Baixa | `src/lib/perguntas/catalogo.ts` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| EXT-inicio-3 | Casca (login, menu, início, busca) | Baixa | `src/app/(app)/pendencias/page.tsx` | Acesso ou dado pessoal: detalhe só na planilha do responsável |
| INI-43 | Casca (login, menu, início, busca) | Baixa | `src/components/layout/busca-rapida.tsx`:93 | Fechar a busca com Ctrl+K deixa o texto e os resultados antigos. |
| INI-46 | Casca (login, menu, início, busca) | Baixa | `src/components/layout/sino-pendencias.tsx`:207 | Com avisos e pendências ao mesmo tempo, o painel do sino passa da altura de um celular pequeno. |
| BD-01 | Banco de dados | Média | `supabase/migrations/0003_security_hardening.sql`:55 | As migrações não recriam as regras de acesso que valem na produção. |

Causa, impacto, correção e teste de cada um: [CORRECOES_REALIZADAS.md](CORRECOES_REALIZADAS.md).
