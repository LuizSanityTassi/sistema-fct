# Correções realizadas

149 pontos da auditoria, mais os nove itens prioritários. Tudo entrou em produção em 23/12/2026 (PR 32), menos Compras, que já estava no ar desde 22/12 (PR 27).

## Itens prioritários

| Item | O que acontecia | Como ficou |
|---|---|---|
| Compras, pedidos × notas (erro 2764871049) | O cruzamento somava as notas de novo para cada item e passava do limite de 8 s do banco | Uma soma só; a tela abre |
| Fornecedores do DDA (erro 2340430996) | A lista relia todas as conciliações a cada consulta e passava do limite | Tabela com a última versão de cada boleto; 0,28 s em produção |
| Central de Pendências | Consulta que falhava virava zero e o setor aparecia em dia | Cinco estados; setor só fica em dia quando tudo foi verificado |
| Chamados | Cartão e lista contavam com critérios próprios | Um critério só, usado também no painel de TI, Manutenção e Pendências |
| ASO | Contava exame, e quem nunca fez aparecia em dia | Conta pessoa, em cinco situações, cada uma com a sua lista |
| Filiais | A barra de filtros empurrava a página para o lado | Conferido de 360 a 1920 px em todas as telas |
| Robôs | Falha de leitura aparecia como falta de arquivo | Falha, falta de dado e rodada incompleta são ditas como são, e cada rodada fica registrada |
| Datas | Aceitava 31 de fevereiro, e à noite "hoje" virava amanhã | Uma validação só, no fuso de São Paulo |
| ESLint | 24 erros e 835 avisos | 0 e 0, sem desligar regra; bibliotecas de terceiros separadas |

## Pontos da auditoria

### 01 Diretoria Estratégica

**INI-01** · Alta · `src/lib/ia/ferramentas.ts`:384

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/ficha-ia.test.ts; testes/unidade/inicio-consultas-ia.test.ts. Resultado: passou. Status: publicado.

**INI-18** · Alta · `src/app/(app)/rh/aso/actions.ts`:80

- Problema: Funcionário que renovou o ASO continua contado como vencido no painel, na Central, no sino, na lista e na situação da filial. A ficha da filial, o relatório e a pergunta pronta mostram outro número.
- Causa: Cadastrar um ASO novo só insere. O anterior segue ativo. Metade das telas conta por exame e a outra metade olha o exame mais recente de cada pessoa.
- Impacto: O RH vê vencido quem está em dia. A filial fica em Atenção sem motivo. Os números não batem entre telas.
- Correção: Uma conta só para a situação do ASO: vale o exame com a validade mais longa, então quem renovou sai de "vencido" no painel, na Central, no sino e nas listas.
- Teste: testes/unidade (ASO). Resultado: passou. Status: publicado.

**INI-15** · Média · `src/lib/ia/ferramentas.ts`:117

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/inicio-consultas-ia.test.ts`. Resultado: passou. Status: publicado.

**INI-37** · Média · `src/lib/data/perguntas.ts`:69

- Problema: Leitura em páginas sem ordem única. Com mais de 1.000 linhas, uma linha pode vir em duas páginas e outra não vir. A soma sai errada sem aviso.
- Causa: Cada página é uma consulta separada. Sem .order, ou com ordem que empata (dia, vencimento, nome), o banco não garante a mesma sequência entre elas.
- Impacto: Totais de quebras, pendências e resultado podem variar entre duas aberturas da mesma tela. Além disso, todas() para em 20.000 ou 30.000 linhas sem dizer que cortou.
- Correção: O leitor próprio das perguntas (parava em 30 mil linhas em silêncio e paginava sem ordem única) saiu. As 14 perguntas leem por lerTudo, com ordem que termina em chave única (id, chave ou a chave do agrupamento da visão). Lojas, categorias, eventos da folha e o último mês com dado agora usam dados()/lerTudo: se a consulta falhar, a tela mostra o erro com 'tentar de novo' e a planilha responde uma frase clara, em vez de '—', 'Sem categoria' ou lista vazia. O agrupamento deixou de copiar o vetor a cada linha (era quadrático).
- Teste: testes/unidade/inicio-perguntas.test.ts (14 perguntas com 2.500 linhas empatadas em ordem trocada a cada página, 31.000 linhas sem corte, 4 consultas que falham) e um caso em testes/unidade/inicio-perguntas-acesso.test.ts. Resultado: passou. Status: publicado.

**INI-25** · Baixa · `src/lib/perguntas/catalogo.ts`:62

- Problema: A pergunta "Quais pendências estão vencidas ou vencem nos próximos 7 dias?" nunca mostra vencida.
- Causa: Desde 24/11/2026 a consulta parte de hoje. O texto da pergunta e do título ficou como antes.
- Impacto: Quem lê conclui que não há nada vencido. A IA recebe a mesma descrição e pode afirmar isso.
- Correção: A pergunta passou a dizer 'Quais pendências vencem nos próximos 7 dias?', a descrição diz que conta de hoje em diante e o título da resposta virou 'Pendências que vencem em até 7 dias'. O trecho morto 'vencida há' saiu. A consulta não mudou (segue a decisão de 24/11/2026: o que venceu até ontem não aparece).
- Teste: `testes/unidade/inicio-perguntas.test.ts`. Resultado: passou. Status: publicado.

### 03 Recursos Humanos

**RH-01** · Crítica · `src/lib/formatos.ts`:74

- Problema: Salário digitado como "2.500" é gravado como R$ 2,50. Adicional, benefício e desconto da folha têm o mesmo erro. "0,125" vira 125.
- Causa: lerDecimal só trata a vírgula como decimal quando há 1 ou 2 casas no fim. Sem isso, apaga as vírgulas e lê o ponto como decimal. O ponto de milhar brasileiro sem centavos cai nesse caso.
- Impacto: Salário e folha ficam errados em mil vezes, com a mensagem de salvo. O valor segue para a folha estimada, os relatórios de custo e a ficha de registro. A mesma função é usada em Financeiro, Compras, Auditoria e TI.
- Correção: Um leitor único de números no portal inteiro: "2.500" vale dois mil e quinhentos, "R$" é aceito, texto ambíguo é recusado com mensagem, e o valor que será gravado aparece embaixo do campo.
- Teste: `testes/unidade/numeros.test.ts`. Resultado: passou. Status: publicado.

**EXT-rh-1** · Alta · `src/app/(app)/rh/aso/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/rh-arquivos.test.ts e testes/componentes/rh-arquivos.test.tsx. Resultado: passou. Status: publicado.

**EXT-rh-acoes** · Alta · `src/app/(app)/rh/aso/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/rh-acesso.test.ts`. Resultado: passou. Status: publicado.

**RH-03** · Alta · `supabase/migrations/0200_ponto_extra_coordenador.sql`:29

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/banco/rh-dados-pessoais.test.ts e testes/unidade/rh-dados-pessoais.test.ts. Resultado: passou. Status: publicado.

**RH-09** · Alta · `src/lib/data/documentos.ts`:240

- Problema: ASO antigo já renovado continua como vencido no cartão e na lista do RH, no sino, no painel inicial e no painel por filial.
- Causa: Essas contas somam registros de ASO, não pessoas. Registrar um ASO novo não encerra o anterior.
- Impacto: O RH vê exames vencidos de quem está em dia e o número só cresce. O alerta crítico do sino perde valor e esconde os vencidos de verdade.
- Correção: Mesma correção do INI-18: cartão, lista, sino, painel inicial e painel por filial usam a mesma conta.
- Teste: testes/unidade (ASO). Resultado: passou. Status: publicado.

**RH-12** · Alta · `src/app/contratar/[token]/formulario-contratacao.tsx`:41

- Problema: Um campo errado apaga tudo o que foi digitado. No link público são 33 campos e até 7 arquivos. No cadastro de funcionário é a ficha inteira.
- Causa: No React 19, <form action> limpa os campos não controlados quando a action termina, mesmo que ela devolva erro de validação.
- Impacto: O candidato recomeça do zero, muitas vezes no celular, e desiste ou chama o RH. O RH perde o cadastro digitado e, na edição, os campos voltam para os valores antigos.
- Correção: O formulário guarda o que foi digitado quando há erro de validação, no link público e na ficha do funcionário.
- Teste: testes de componente. Resultado: passou. Status: publicado.

**RH-13** · Alta · `src/lib/rh/contratacao.ts`:72

- Problema: Envio acima de 4,5 MB é recusado antes de chegar ao sistema. No link público são 6 documentos obrigatórios num envio só: com fotos tiradas no celular, o formulário quase sempre falha.
- Causa: Os arquivos passam por Server Action. A Vercel limita o corpo da requisição a 4,5 MB, e o bodySizeLimit de 25 MB do Next não muda isso. As telas prometem 8 MB por documento e 20 MB por arquivo.
- Impacto: O candidato não conclui a admissão e perde o que digitou. O RH não consegue anexar documento, laudo ou holerite digitalizado maior que 4,5 MB.
- Correção: No link público de contratação os arquivos vão direto para o armazenamento, um a um, e a foto é reduzida antes de enviar. Não passam mais pelo limite de 4,5 MB da hospedagem.
- Teste: testes comuns. Resultado: passou. Status: publicado.

**RH-31** · Alta · `src/app/(app)/denuncias/recebidas/[id]/resposta-form.tsx`:17

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes comuns. Resultado: passou. Status: publicado.

**EXT-rh-2** · Média · `src/app/(app)/rh/contratacoes/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/rh-respostas.test.ts, testes/unidade/rh-salario.test.ts e testes/banco/rh-salario.test.ts. Resultado: passou. Status: publicado.

**RH-76** · Média · `src/app/(app)/dashboard/error.tsx`:1

- Problema: Nas telas de RH e Folha, um erro de leitura derruba a página inteira e mostra a tela padrão do Next, em inglês.
- Causa: Só o painel inicial tem error.tsx. O resto do sistema e o formulário público não têm, nem existe global-error.tsx.
- Impacto: A pessoa vê "This page couldn’t load" sem menu e sem saber o que fazer. No link público, o candidato fica sem orientação.
- Correção: Tela de erro em português, com "Tentar de novo" e o código do erro para a TI. Dentro do portal o menu continua de pé, e endereço que não existe tem página própria.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

### 04 Ponto Eletrônico

**PON-01** · Crítica · `supabase/migrations/0160_relogio_digital_liberada.sql`:9

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/banco/ponto-leitores.test.ts`. Resultado: passou. Status: publicado.

**PON-02** · Alta · `supabase/migrations/0149_ponto_escritorio_qualquer_filial.sql`:78

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/banco/ponto-relogio.test.ts, testes/unidade/ponto-relogio.test.ts. Resultado: passou. Status: publicado.

**PON-45** · Alta · `supabase/migrations/0200_ponto_extra_coordenador.sql`:29

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/banco`. Resultado: passou. Status: publicado.

**PON-03** · Média · `supabase/migrations/0149_ponto_escritorio_qualquer_filial.sql`:93

- Problema: Duas chamadas ao mesmo tempo gravam duas marcações. A trava de 5 erros do PIN também deixa passar tentativas em paralelo.
- Causa: A função lê max(momento) sem travar nada e não há índice único por pessoa e minuto. O PIN é lido sem for update, então o contador de erros só vale depois que as chamadas terminam.
- Impacto: A quantidade de marcações do dia fica errada e o dia vira "incompleto". O PIN de 4 dígitos fica mais fácil de adivinhar.
- Correção: As marcações da mesma pessoa passam uma de cada vez (trava por pessoa no começo do registro, por PIN e por digital). A segunda chamada espera a primeira, enxerga o que ela gravou e é recusada como repetida; tentativa de PIN errado em paralelo conta sempre.
- Teste: `testes/banco/ponto-relogio.test.ts`. Resultado: passou. Status: publicado.

**PON-12** · Média · `supabase/migrations/0149_ponto_escritorio_qualquer_filial.sql`:48

- Problema: Depois da meia-noite a contagem do dia volta a zero e o relógio sugere "1ª entrada" para quem está saindo do turno da noite.
- Causa: A quantidade de marcações e a última marcação são buscadas só na data de hoje. O turno aberto ontem não é considerado.
- Impacto: Se a pessoa aceita a sugestão, o turno se parte em dois dias incompletos e precisa de ajuste. Durante a madrugada o painel mostra "Folga" ou "Não marcou" para quem está trabalhando.
- Correção: A contagem do relógio segue o dia de trabalho, com a mesma regra do espelho: turno aberto continua até 16 horas depois do começo. Quem entrou às 22:00 e volta às 02:00 recebe a sugestão "1ª saída"; quem saiu do turno da noite de manhã começa o dia do zero. O painel, a equipe, o Meu ponto e a ficha mostram "Trabalhando desde 22:00 de ontem" em vez de Folga ou Não marcou, e o dia de ontem fica "Em andamento" em vez de pedir ajuste. Num mês que já acabou, a marcação que falta continua avisada.
- Teste: testes/banco/ponto-relogio.test.ts, testes/unidade/ponto-relogio.test.ts. Resultado: passou. Status: publicado.

**PON-61** · Média · `supabase/migrations/0149_ponto_escritorio_qualquer_filial.sql`:36

- Problema: Duas pessoas podem ter a mesma matrícula no mesmo relógio. O relógio escolhe uma delas sem avisar.
- Causa: A matrícula é única só dentro da filial da folha. Desde a 0156 o relógio usa a filial do ponto, que pode juntar pessoas de folhas diferentes.
- Impacto: A segunda pessoa vê "PIN incorreto", não consegue bater o ponto e, depois de 5 tentativas, bloqueia o PIN do colega.
- Correção: Quando a matrícula é de mais de uma pessoa no relógio, ele mostra os nomes e pergunta "Quem é você?", em vez de escolher uma. Vale também para o pessoal do escritório com a mesma matrícula, que antes recebia "não encontrada". Não criei chave única no banco: a matrícula vem da folha de empresas diferentes e a chave impediria o RH de cadastrar; a consulta das repetidas está nas perguntas de produção.
- Teste: testes/banco/ponto-relogio.test.ts, testes/componentes/ponto-relogio.test.tsx. Resultado: passou. Status: publicado.

**PON-62** · Média · `src/lib/data/pendencias.ts`:619

- Problema: O aviso "Ponto do mês ainda não foi fechado" some para todas as filiais quando a primeira fecha.
- Causa: A condição é "existe marcação e nenhum fechamento". Um único fechamento já zera o aviso.
- Impacto: As outras filiais ficam abertas sem lembrete e o saldo delas não vai para o banco.
- Correção: O aviso do ponto do mês passado fica até a última filial fechar e diz quantas faltam e quais (as 6 primeiras pelo código e 'e mais N'). A conta vem de uma função nova, public.ponto_filiais_a_fechar(competencia): filial do ponto da pessoa (a mesma da tela de Fechamento) com marcação não anulada no mês e sem fechamento com situação 'fechado' (reaberto conta como aberto). Sem a migração 0241, o aviso também fica até a última filial, sem dizer quantas.
- Teste: testes/unidade/inicio-pendencias.test.ts (com e sem a função) e testes/banco/inicio-ponto-fechamento.test.ts. Resultado: passou. Status: publicado.

### 05 Operações

**CHA-03** · Alta · `src/app/(app)/chamados/chamado-form.tsx`:85

- Problema: A tela promete anexo de até 20 MB, mas o arquivo passa pelo servidor da Vercel, que recusa envio acima de 4,5 MB.
- Causa: O anexo do chamado vai dentro da Server Action. Caixa, sangria, comprovante e compras já mandam direto do navegador para o Storage por causa desse limite; chamados não.
- Impacto: Foto de celular ou PDF escaneado passa fácil de 4,5 MB. O envio é recusado antes de chegar ao código, a mensagem é genérica e o texto digitado se perde.
- Correção: A tela diz o limite de verdade (até 5 arquivos, 4 MB no total), reduz foto grande sozinha e avisa antes de enviar.
- Teste: testes comuns. Resultado: passou. Status: publicado.

**EXT-operacoes-1** · Alta · `src/app/(app)/filiais/documentos-actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/operacoes-filiais.test.ts e testes/componentes/operacoes-formularios.test.tsx. Resultado: passou. Status: publicado.

**EXT-operacoes-acoes** · Alta · `src/app/(app)/comprovantes/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/operacoes-acesso.test.ts`. Resultado: passou. Status: publicado.

**OPE-12** · Alta · `supabase/migrations/0114_rh_assinatura_ficha_registro.sql`:83

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/banco`. Resultado: passou. Status: publicado.

**CHA-32** · Média · `src/lib/data/pendencias.ts`:391

- Problema: O aviso crítico "SLA estourado" e o "sem responsável" de RH e Financeiro contam chamados que outros setores atendem.
- Causa: A conta usa tudo o que a pessoa vê, e não o que ela atende. RH e Financeiro veem quase tudo (CHA-18).
- Impacto: O RH recebe alerta crítico por chamado de manutenção, não tem como resolver e passa a ignorar o sino.
- Correção: 'SLA estourado' e 'sem responsável' contam só as categorias que o papel da pessoa atende (papelAtende, a mesma regra da tela do chamado), e o link leva essas categorias: a lista aberta tem o mesmo número. Gerente da equipe de manutenção recebe só os de Manutenção. Administrador continua com todos. O aviso de 'chamados críticos' não mudou: ele vale para todo mundo que enxerga o chamado.
- Teste: `testes/unidade/inicio-pendencias.test.ts`. Resultado: passou. Status: publicado.

**CHA-35** · Média · `src/app/(app)/dashboard/error.tsx`:9

- Problema: Se uma consulta falha em chamados, TI ou manutenção, a pessoa cai na página de erro padrão do Next, em inglês e sem o menu do portal.
- Causa: As leituras lançam o erro, o que está certo, mas só /dashboard tem error.tsx. Não há error.tsx em (app), nem not-found.tsx, nem global-error.tsx.
- Impacto: Uma lentidão passageira do banco parece queda do sistema inteiro. A pessoa lê "This page couldn't load" e só tem o botão "Reload". Quem está na loja liga para a TI.
- Correção: Tela de erro em português, com "Tentar de novo" e o código do erro para a TI. Dentro do portal o menu continua de pé, e endereço que não existe tem página própria.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**EXT-operacoes-2** · Média · `src/lib/data/filial-documentos.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/operacoes-filiais.test.ts e testes/unidade/operacoes-sangrias.test.ts. Resultado: passou. Status: publicado.

**EXT-operacoes-3** · Média · `src/app/(app)/filiais/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/operacoes-filiais.test.ts, testes/unidade/operacoes-acesso.test.ts e testes/banco/operacoes-filiais.test.ts. Resultado: passou. Status: publicado.

**OPE-02** · Média · `src/lib/data/sangrias.ts`:49

- Problema: O total em dinheiro das sangrias é somado na aplicação em cima de uma leitura cortada em 1.000 linhas. Se essa leitura falha, os três cartões mostram R$ 0,00.
- Causa: .limit(20000) não passa do teto de 1.000 do PostgREST. O erro da consulta de totais não é conferido; só o da lista é.
- Impacto: Com mais de 1.000 sangrias no período, quantidade e valor saem menores, sem aviso. Com falha, parece que não houve sangria.
- Correção: Os cartões somam todas as sangrias do período no banco (função nova sangrias_totais, com a RLS da pessoa). Sem a migração, o portal lê todas as páginas e chega ao mesmo número. Se os totais falham, os cartões mostram “—” e a tela avisa.
- Teste: testes/unidade/operacoes-sangrias.test.ts, testes/banco/operacoes-sangrias.test.ts e testes/componentes/operacoes-telas.test.tsx. Resultado: passou. Status: publicado.

**OPE-03** · Média · `src/lib/data/sangrias.ts`:47

- Problema: Página além do fim mostra 'Nada a conferir'. Isso acontece ao conferir em lote todos os itens da última página, mesmo com itens na página 1.
- Causa: A página vem da URL e não é limitada ao total. A tela olha só se a lista veio vazia. A paginação some junto, porque só é desenhada quando há linhas.
- Impacto: O financeiro para a conferência no meio. Sangrias e comprovantes ficam para trás sem ninguém notar.
- Correção: Página além do fim traz a última que existe, em sangrias, comprovantes, conferências, filiais e diferença de caixa (lerLista). A ordem dessas listas tem desempate, então nenhuma linha se repete ou some entre páginas.
- Teste: testes/unidade/operacoes-sangrias.test.ts, testes/unidade/operacoes-comprovantes.test.ts, testes/unidade/operacoes-filiais.test.ts, testes/componentes/operacoes-telas.test.tsx e testes/componentes/operacoes-leituras.test.tsx. Resultado: passou. Status: publicado.

**OPE-46** · Média · `src/lib/data/pendencias.ts`:308

- Problema: Documento marcado 'Sem documento' que ainda guarda um vencimento antigo não entra em nenhuma pendência. A tela de alvarás mostra em vermelho; o sino não conta.
- Causa: A conta de vencidos exclui 'sem_documento'. A de sem documento exige vencimento vazio ou futuro. Quem tem data passada fica fora das duas.
- Impacto: Loja sem alvará e sem aviso para o administrador.
- Correção: Documento marcado 'Sem documento' entra no aviso com qualquer data de vencimento. O filtro de data ficou só para o 'desatualizado', que com data passada já entra em 'vencidos'.
- Teste: `testes/unidade/inicio-pendencias.test.ts`. Resultado: passou. Status: publicado.

**OPE-48** · Média · `src/lib/sangrias/rotulos.ts`:29

- Problema: Um zero a mais nos centavos multiplica o valor por mil: '48,210' é gravado como R$ 48.210,00.
- Causa: A leitura só entende vírgula decimal com 1 ou 2 casas. Com 3 casas, a vírgula é apagada.
- Impacto: Valor errado na sangria e no comprovante de venda. A sangria conferida leva esse valor ao Omie.
- Correção: “48,210” é recusado com pedido para conferir (a leitura já tinha sido corrigida em da94d74). Agora o formulário de sangria e o de comprovante mostram “Vai ser gravado: R$ …” enquanto a pessoa digita, ou o que está errado.
- Teste: testes/componentes/operacoes-formularios.test.tsx, testes/unidade/operacoes-sangrias-acoes.test.ts e testes/unidade/operacoes-comprovantes.test.ts. Resultado: passou. Status: publicado.

**CHA-38** · Baixa · `src/lib/data/dashboard-comparativos.ts`:147

- Problema: No início, "N resolvido(s) no mês" deixa de fora os chamados antigos resolvidos agora.
- Causa: A consulta traz só chamados abertos desde o começo do mês anterior. Os resolvidos são contados em cima dessa lista.
- Impacto: O número fica menor justamente quando o setor resolve o que estava atrasado.
- Correção: 'Resolvidos no mês' virou uma contagem própria no banco: chamado com situação resolvido e data de resolução neste mês, não importa quando foi aberto (mesma conta do relatório de chamados). Se ela falhar, o cartão sai e o painel diz que faltou 'chamados'.
- Teste: `testes/unidade/inicio-painel.test.ts`. Resultado: passou. Status: publicado.

**EXT-operacoes-4** · Baixa · `src/app/(app)/relatorios/page.tsx`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/componentes/operacoes-telas.test.tsx`. Resultado: passou. Status: publicado.

**EXT-operacoes-busca** · Baixa · `src/lib/comprovantes/rotulos.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/operacoes-filiais.test.ts, testes/unidade/operacoes-comprovantes.test.ts e testes/banco/operacoes-filiais.test.ts. Resultado: passou. Status: publicado.

**EXT-operacoes-mapa** · Baixa · `src/lib/comprovantes/rotulos.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/operacoes-comprovantes.test.ts e testes/unidade/operacoes-sangrias.test.ts. Resultado: passou. Status: publicado.

**OPE-37** · Baixa · `src/lib/data/sangrias.ts`:23

- Problema: Data que não existe (2026-02-31) ou mês 13 na URL vira tela de erro. Em sangrias e relatórios, período com início depois do fim dá lista vazia, sem explicar.
- Causa: A validação confere só o formato. O banco recusa a data e a página não trata.
- Impacto: Pouco comum: acontece com link editado à mão ou salvo errado. Nos formulários, a mensagem que aparece é a do banco, em inglês.
- Correção: Período invertido troca as pontas e avisa em sangrias, comprovantes, conferências e relatório de chamados. Datas e meses que não existem já caíam no padrão em todos os lugares citados (1518918).
- Teste: testes/unidade/operacoes-sangrias.test.ts, testes/unidade/operacoes-comprovantes.test.ts e testes/componentes/operacoes-telas.test.tsx. Resultado: passou. Status: publicado.

**OPE-56** · Baixa · `src/lib/sangrias/envio-omie.ts`:204

- Problema: Quando o Omie bloqueia a API no meio da leva, as sangrias que faltavam somem do resumo. A tela mostra só '1 com erro'.
- Causa: O laço para com 'break' e as restantes não recebem resultado.
- Impacto: O financeiro não sabe quantas ficaram de fora. Elas continuam como 'A enviar' e saem no próximo envio, então nada se perde.
- Correção: Quando o Omie bloqueia no meio da leva, as sangrias que faltavam entram no resumo como “não enviada(s) desta vez” e continuam “A enviar”. Se o portal não consegue ler os dados antes do envio, também diz, e nada é enviado.
- Teste: `testes/unidade/operacoes-sangrias-acoes.test.ts`. Resultado: passou. Status: publicado.

### 08 Comercial

**EXT-comercial-1** · Alta · `src/app/api/cron/crm-bunker-historico/route.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/comercial-crm-historico.test.ts`. Resultado: passou. Status: publicado.

**EXT-comercial-acoes** · Alta · `src/app/(app)/micromarketing/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/comercial-acesso-acoes.test.ts`. Resultado: passou. Status: publicado.

**COM-12** · Média · `src/app/(app)/layout.tsx`:1

- Problema: Quando uma leitura falha, as telas do Comercial (e as outras do portal) mostram a página de erro padrão do Next, em inglês.
- Causa: Só existe error.tsx em src/app/(app)/dashboard. As leituras de vendas, CRM e Click lançam erro de propósito, o que está certo, mas ninguém trata.
- Impacto: A pessoa vê "This page couldn't load", sem saber se perdeu algo e sem botão em português. Acontece quando o banco passa de 8 s, por exemplo em período longo.
- Correção: Tela de erro em português, com "Tentar de novo" e o código do erro para a TI. Dentro do portal o menu continua de pé, e endereço que não existe tem página própria.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**EXT-comercial-2** · Média · `src/app/api/cron/vendas-hoje/route.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/comercial-crm-historico.test.ts, testes/unidade/comercial-click.test.ts, testes/unidade/comercial-robo-vendas.test.ts. Resultado: passou. Status: publicado.

**EXT-comercial-3** · Média · `src/app/(app)/micromarketing/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/comercial-micromarketing.test.ts, testes/componentes/comercial-micromarketing-tela.test.tsx. Resultado: passou. Status: publicado.

**EXT-comercial-4** · Média · `src/lib/vendas/leitores.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/comercial-leituras.test.ts, testes/unidade/comercial-robo-vendas.test.ts, testes/unidade/comercial-click.test.ts, testes/unidade/comercial-micromarketing.test.ts. Resultado: passou. Status: publicado.

**EXT-comercial-6** · Média · `src/app/cartazes/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/comercial-arquivos.test.ts, testes/componentes/comercial-arquivos.test.tsx, testes/unidade/comercial-micromarketing.test.ts. Resultado: passou. Status: publicado.

**EXT-comercial-5** · Baixa · `src/app/(app)/vendas/crm/page.tsx`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/componentes/comercial-vendas-tela.test.tsx, testes/unidade/comercial-acesso-acoes.test.ts. Resultado: passou. Status: publicado.

**EXT-comercial-busca** · Baixa · `src/lib/data/click-produtos.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/comercial-leituras.test.ts, testes/unidade/comercial-micromarketing.test.ts. Resultado: passou. Status: publicado.

**EXT-comercial-dias** · Baixa · `src/lib/crm/bunker-api.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/comercial-crm-historico.test.ts, testes/unidade/comercial-leituras.test.ts. Resultado: passou. Status: publicado.

**EXT-comercial-mapa** · Baixa · `src/lib/cartazes/regras.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/comercial-arquivos.test.ts, testes/unidade/comercial-micromarketing.test.ts, testes/unidade/comercial-robo-vendas.test.ts. Resultado: passou. Status: publicado.

### 09 Compras

**CMP-60** · Alta · `src/app/(app)/compras/agenda/actions.ts`:50

- Problema: Quem digita "2.500" no pedido mínimo ou no valor da compra grava R$ 2,50. "R$ 2.500,00" e "1.500.000" são recusados como valor inválido.
- Causa: O leitor de valores (lerDecimal) só trata o ponto como milhar quando o texto termina em vírgula e uma ou duas casas. Sem vírgula, o ponto vira decimal.
- Impacto: Com o mínimo mil vezes menor, o aviso "abaixo do mínimo" não aparece, e o pedido pode sair sem atingir o mínimo do fornecedor. O histórico de compras da agenda guarda valor errado.
- Correção: O pedido mínimo e o valor da compra usam o leitor único de números: "2.500" vale dois mil e quinhentos, "R$" é aceito e o que é ambíguo é recusado com mensagem.
- Teste: `testes/unidade/numeros.test.ts`. Resultado: passou. Status: publicado.

### 10 Manutenção

**EXT-chamados-1** · Alta · `src/app/(app)/chamados/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/chamados-acoes.test.ts (anexo do chamado) e testes/componentes/chamados-formularios.test.tsx. Resultado: passou. Status: publicado.

**EXT-chamados-acoes** · Alta · `src/app/(app)/chamados/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/chamados-acoes.test.ts e testes/unidade/chamados-inventario.test.ts. Resultado: passou. Status: publicado.

**EXT-chamados-2** · Média · `src/app/(app)/chamados/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/chamados-acoes.test.ts, testes/unidade/chamados-inventario.test.ts, testes/banco/chamados-abertura.test.ts. Resultado: passou. Status: publicado.

**EXT-chamados-busca** · Baixa · `src/lib/data/ti.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/chamados-inventario.test.ts (a busca aceita qualquer texto). Resultado: passou. Status: publicado.

### 11 Tecnologia da Informação

**CHA-05** · Alta · `src/app/(app)/ti/ativos/ativo-form.tsx`:123

- Problema: Editar qualquer dado do equipamento apaga o responsável quando ele não está na lista do formulário. Acontece se o funcionário está de férias, afastado ou desligado. Acontece sempre que quem edita é da TI sem a marcação de administrador.
- Causa: A lista traz só funcionário com situação "ativo" (filiais.ts:164). Para o cargo TI ela vem vazia, porque a regra emp_sel não deixa a TI ler funcionários (0051:46-51). O campo cai em "—" e o envio grava nulo.
- Impacto: O inventário perde com quem está o equipamento, sem nenhum aviso. O histórico ganha o evento falso "Responsável: ninguém". Na saída do funcionário, a ficha dele deixa de listar o equipamento que precisa voltar (ficha-funcionario.ts:33).
- Correção: O formulário mantém o responsável atual como opção (nome e situação: férias, afastado, desligado; ou 'Responsável atual (mantido)' quando a pessoa não enxerga funcionários) e manda quem estava lá quando a tela abriu. O servidor só grava o responsável quando a escolha mudou. Tela aberta antes desta versão, com o campo vazio, também não apaga.
- Teste: testes/unidade/chamados-inventario.test.ts (responsável do equipamento) e testes/componentes/chamados-equipamento-form.test.tsx. Resultado: passou. Status: publicado.

**CHA-39** · Alta · `src/lib/formatos.ts`:74

- Problema: Quem digita "2.200" para dois mil e duzentos grava R$ 2,20, sem nenhum aviso.
- Causa: lerDecimal só trata o ponto como milhar quando existe vírgula com centavos no fim. Sem vírgula, o ponto vira decimal.
- Impacto: Valor mil vezes menor no equipamento, no lançamento, no orçamento, no salário e na folha. "1,500" vira 1500.
- Correção: Um leitor único de números no portal inteiro: "2.500" vale dois mil e quinhentos, "R$" é aceito, texto ambíguo é recusado com mensagem, e o valor que será gravado aparece embaixo do campo.
- Teste: `testes/unidade/numeros.test.ts`. Resultado: passou. Status: publicado.

**CHA-14** · Média · `supabase/migrations/0062_faxina_banco.sql`:60

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/banco/chamados-equipamento.test.ts (quem lê o inventário) e testes/unidade/chamados-equipamento.test.ts (fichas da filial e do funcionário). Resultado: passou. Status: publicado.

**CHA-57** · Média · `src/app/(app)/ti/ativos/[id]/page.tsx`:56

- Problema: "Abrir chamado" na ficha do equipamento só escreve o nome dele no título. Nada liga o chamado ao equipamento.
- Causa: Não existe campo de equipamento em tickets nem no formulário. O título é cortado em 120 letras.
- Impacto: Não dá para ver os chamados de um equipamento, medir reincidência por máquina, custo de reparo ou decidir a troca. Se o modelo tem nome longo, o patrimônio é cortado do título.
- Correção: tickets.asset_id liga o chamado ao equipamento. Na abertura, assunto da TI (ou quem veio da ficha do equipamento) ganha o campo opcional 'Equipamento', com os da unidade escolhida; trocar a unidade troca a lista. O servidor e o banco conferem que o equipamento é da unidade e que a pessoa o vê. A ficha do chamado mostra o equipamento; a do equipamento lista os chamados dele; ao resolver, o histórico ganha 'Chamado #N resolvido: …' com quem resolveu. O título que vem da ficha começa pelo patrimônio, então não é mais cortado. Chamado do RH não leva equipamento, porque o histórico é lido pela TI.
- Teste: testes/unidade/chamados-equipamento.test.ts, testes/componentes/chamados-formularios.test.tsx (equipamento no chamado), testes/banco/chamados-equipamento.test.ts (chamado de um equipamento). Resultado: passou. Status: publicado.

**CHA-58** · Baixa · `src/app/(app)/ti/ativos/actions.ts`:67

- Problema: O código de patrimônio automático pode falhar com uma mensagem que não faz sentido ou sair com o código de loja errado.
- Causa: O próximo número é calculado fora do banco. Dois cadastros ao mesmo tempo geram o mesmo código. Se a leitura da loja falha, o sistema usa "LOJA" no lugar do código.
- Impacto: A pessoa deixou o campo em branco e lê "Já existe um ativo com esse patrimônio". Ou a etiqueta sai como TI-LOJA-PC-001.
- Correção: Se a leitura da loja ou dos códigos falhar, para com mensagem em vez de usar 'LOJA'. Com o campo em branco, código repetido gera de novo (até 3 vezes). Código digitado que já existe é apontado no próprio campo.
- Teste: testes/unidade/chamados-inventario.test.ts (código de patrimônio em branco). Resultado: passou. Status: publicado.

**CHA-75** · Baixa · `src/lib/data/ti.ts`:40

- Problema: A garantia do equipamento é cadastrada, mas o sistema não avisa quando está acabando nem mostra na lista.
- Causa: O campo aparece só na ficha e em uma pergunta pronta. A lista não lê nem filtra garantia, e não há pendência no sino.
- Impacto: A garantia vence sem uso. Quem abre ou atende o chamado não vê que o equipamento ainda está coberto e pode pagar pelo conserto.
- Correção: A lista de equipamentos tem a coluna 'Garantia' e o filtro 'Garantia vencendo (60 dias)'; o painel da TI diz quantos equipamentos estão com a garantia acabando e abre esse filtro; o chamado ligado a um equipamento em garantia avisa para acionar a garantia antes de pagar conserto. O prazo está num lugar só (DIAS_GARANTIA_VENCENDO). A pendência no sino NÃO foi feita: o arquivo é da frente inicio e virou pedido.
- Teste: testes/unidade/chamados-inventario.test.ts (garantia vencendo; o número do painel é o total da lista). Resultado: passou. Status: publicado.

### 12 Financeiro

**EXT-financeiro-a-1** · Alta · `src/app/(app)/financeiro/importar/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/financeiro-a-arquivos.test.ts (6) e testes/componentes/financeiro-a-importar.test.tsx (3). Resultado: passou. Status: publicado.

**EXT-financeiro-a-acoes** · Alta · `src/app/(app)/financeiro/trava-contabil-actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/financeiro-a-acesso.test.ts (24 ações × 2: módulo bloqueado não grava nem para o administrador; os 8 papéis de antes e só eles). Resultado: passou. Status: publicado.

**EXT-financeiro-b-acoes** · Alta · `src/app/(app)/financeiro/caixa/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/financeiro-b-acesso.test.ts`. Resultado: passou. Status: publicado.

**FIA-01** · Alta · `supabase/migrations/0141_dre_sem_itajai_blumenau.sql`:56

- Problema: As nove filiais fora da DRE (F201 a F205 e F501 a F504) perdem o histórico quando alguém reimporta um mês antigo da planilha ou digita um valor delas. O sistema apaga o valor que existe, ignora o novo e mostra mensagem de sucesso.
- Causa: O gatilho t_a_filial_bloqueada só ignora INSERT e UPDATE. As funções dre_contabil_importar e dre_contabil_lancar_manual fazem DELETE antes do INSERT. O DELETE passa e o INSERT é descartado sem erro.
- Impacto: Some sem aviso o histórico de dez/2025 a ago/2026 dessas filiais, que a própria migração 0141 manda manter. Consolidado, comparativo e acumulado da VARELA e da NAZÁRIO mudam junto. Só backup recupera.
- Correção: Já estava corrigido no commit 8e57d6f (migração 0233: o gatilho também segura o DELETE e lançar à mão recusa com o motivo). Acrescentei o teste que faltava: as duas funções do robô do Trier e o Preencher pelo Omie também não apagam o que as filiais fora da DRE tinham.
- Teste: testes/banco/financeiro-a-dre.test.ts (“filiais fora dela mantêm o que tinham”) e testes/banco/dre.test.ts (3). Resultado: passou. Status: publicado.

**FIB-01** · Alta · `src/lib/formatos.ts`:74

- Problema: O leitor de valores digitados (lerDecimal) lê o ponto de milhar como ponto decimal. Quem digita 12.500 grava R$ 12,50. Quem digita R$ 12.500,00 recebe erro. Na mesma tela do Fluxo, o campo A receber lê 12.500 como doze mil e quinhentos, e o campo PIX lê 12,50.
- Causa: A função só trata o ponto como milhar quando o texto termina em vírgula com uma ou duas casas. Em vez de corrigir a função, o Fluxo ganhou um leitor próprio (valorDigitado), que resolve só o caso dele.
- Impacto: Saldo, PIX, provisão, orçamento, lançamento, salário e folha podem ser gravados mil vezes menores, sem aviso. O valor errado entra nos totais.
- Correção: Um leitor único de números no portal inteiro: "2.500" vale dois mil e quinhentos, "R$" é aceito, texto ambíguo é recusado com mensagem, e o valor que será gravado aparece embaixo do campo.
- Teste: `testes/unidade/numeros.test.ts`. Resultado: passou. Status: publicado.

**FIB-04** · Alta · `src/lib/data/retiradas.ts`:42

- Problema: Várias leituras pedem até 10.000 ou 5.000 linhas, mas a API devolve no máximo 1.000. O que passa disso some sem erro. Os totais de retiradas e de depósitos ficam menores do que o real.
- Causa: Uso de .limit() acima de 1.000 sem paginar.
- Impacto: Em período longo a diferença entre retirada e declarado sai errada. A conferência grava esses totais errados no histórico.
- Correção: Retiradas, depósitos, totais da conferência, resumo do caixa, lotes da planilha POS e a lista de dias já lidos pelo robô são lidos em páginas (lerTudo), sem parar em 1.000 linhas. Falha de leitura vira erro, e não soma menor. movimentos.ts e importar-pos.ts são da frente quebras: mudança pequena e gravada em seguida.
- Teste: testes/unidade/financeiro-b-retiradas.test.ts e testes/unidade/financeiro-b-coletas.test.ts. Resultado: passou. Status: publicado.

**EXT-financeiro-a-2** · Média · `src/app/(app)/financeiro/dre/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/financeiro-a-retorno.test.ts (15), testes/unidade/financeiro-a-dre.test.ts (lançar à mão: 3), testes/banco/financeiro-a-dre.test.ts (vários meses: 3). Resultado: passou. Status: publicado.

**EXT-financeiro-b-1** · Média · `src/app/api/cron/pagar-omie/route.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/financeiro-b-robos.test.ts`. Resultado: passou. Status: publicado.

**EXT-financeiro-b-2** · Média · `src/app/(app)/financeiro/caixa/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/financeiro-b-acesso.test.ts, testes/unidade/financeiro-b-retiradas.test.ts e testes/unidade/financeiro-b-relatorio-pagar.test.ts. Resultado: passou. Status: publicado.

**FIA-08** · Média · `src/lib/data/sangrias.ts`:39

- Problema: Na Conferência de sangrias, os cartões Conferida e Cancelada aparecem com 0 e R$ 0,00 na tela padrão.
- Causa: Os totais usam o mesmo filtro de situação da lista. A tela abre filtrada em pendente, então só esse cartão soma.
- Impacto: O financeiro lê que nada foi conferido no período. Ao clicar no cartão zerado, aparecem as sangrias conferidas. Na tela da loja o mesmo ocorre ao filtrar por situação.
- Correção: Os cartões A conferir, Conferida e Cancelada usam filial, banco e período; a situação escolhida filtra só a lista.
- Teste: `testes/unidade/operacoes-sangrias.test.ts`. Resultado: passou. Status: publicado.

**FIA-09** · Média · `src/lib/data/sangrias.ts`:49

- Problema: Os totais das sangrias são somados sobre no máximo 1.000 linhas. Se a consulta falha, viram zero sem aviso.
- Causa: .limit(20000) não vence o teto de 1.000 linhas do PostgREST, e totais.error não é conferido.
- Impacto: Quantidade e valor dos cartões ficam menores que o real e a conferência fecha com número errado.
- Correção: Mesma correção de OPE-02: soma no banco, erro nunca vira zero.
- Teste: testes/unidade/operacoes-sangrias.test.ts e testes/banco/operacoes-sangrias.test.ts. Resultado: passou. Status: publicado.

**FIA-20** · Média · `src/app/(app)/dashboard/error.tsx`:1

- Problema: As telas do Financeiro não têm página de erro própria. Uma falha de leitura derruba a tela inteira.
- Causa: O único error.tsx do sistema está em dashboard. Não há error.tsx no grupo (app) nem global-error.
- Impacto: Quando o banco demora mais de 8 segundos ou cai, a pessoa vê a página padrão do Next, em inglês ("This page couldn't load"), sem menu e só com o botão "Reload". Isso também vale para erro lançado por action.
- Correção: Tela de erro em português, com "Tentar de novo" e o código do erro para a TI. Dentro do portal o menu continua de pé, e endereço que não existe tem página própria.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**FIA-22** · Média · `supabase/migrations/0056_dre_rateios.sql`:19

- Problema: "ICMS" e "icms" viram dois rateios do mesmo mês e contam duas vezes na DRE.
- Causa: A chave única usa o texto do item como foi digitado. A action só arruma os espaços.
- Impacto: Imposto ou despesa financeira em dobro em todas as filiais da empresa naquele mês.
- Correção: Salvar um rateio procura o mesmo item do mês sem diferenciar maiúscula, acento e espaço, e troca o valor em vez de criar outro. A auditoria guarda o item e o valor de antes. Se já houver dois iguais, a ação não escolhe: pede para deixar só um. Índice único por empresa, mês e lower(btrim(item)); com repetidos na tabela a migração avisa, não cria o índice e segue. Os repetidos que já existirem não são apagados.
- Teste: testes/unidade/financeiro-a-dre.test.ts (rateio: 5) e testes/banco/financeiro-a-dre.test.ts (rateio: 2, inclusive a migração rodando com repetidos). Resultado: passou. Status: publicado.

**FIA-43** · Média · `src/lib/data/sangrias.ts`:83

- Problema: Várias leituras ignoram o erro da consulta. A falha aparece como "nada" ou "não encontrado".
- Causa: O código pega só data (ou count) da resposta do Supabase e segue com lista vazia ou zero.
- Impacto: Exemplos: "Nenhuma conferida esperando envio." com sangrias paradas; Carteira sem contas; comprovante sem anexo; "Categoria não encontrada"; exclusão de lançamento que volta sem dizer nada. Na importação do Omie, a falha ao ler os meses fechados some da prévia.
- Correção: Toda leitura citada confere o erro. Nas telas da operação a parte que falhou mostra “—” e um aviso; na lista principal abre a tela de erro com “tentar de novo”; nas ações, a pessoa recebe a mensagem e nada é gravado pela metade. No financeiro: Carteira, Editar conta, DRE, Importar mês da DRE, Importações recentes e a prévia do Omie (que deixava de avisar os meses fechados).
- Teste: testes/unidade/operacoes-sangrias.test.ts, testes/unidade/operacoes-sangrias-acoes.test.ts, testes/unidade/operacoes-comprovantes.test.ts, testes/componentes/operacoes-telas.test.tsx e testes/componentes/operacoes-leituras.test.tsx. Resultado: passou. Status: publicado.

**FIB-12** · Média · `src/lib/fluxo-caixa/sincronizar-pagar.ts`:116

- Problema: Quando o tempo da sincronização acaba no meio, a tela mostra sucesso. A mensagem diz que o a pagar foi atualizado para os próximos 45 dias, mesmo com parte dos dias ou uma empresa sem atualizar.
- Causa: Ao esgotar o tempo, a função para e devolve o que fez, sem registrar o que faltou. A ação só olha a lista de erros.
- Impacto: O financeiro confia em números antigos achando que são de agora. Se nada foi lido, a mensagem sai com parênteses vazios.
- Correção: A leitura devolve quais empresas e períodos faltaram. A tela só diz que atualizou quando tudo foi lido; senão, diz o que ficou de fora, e sempre recarrega. Se o servidor não responder, o botão volta com uma mensagem.
- Teste: testes/unidade/financeiro-b-sincronia.test.ts e testes/componentes/financeiro-b-sincronizar.test.tsx. Resultado: passou. Status: publicado.

**FIB-16** · Média · `src/lib/fluxo-caixa/sincronizar-pagar.ts`:151

- Problema: Na rodada completa (de 46 dias até 24 meses), um erro em uma empresa trava as duas. O ponto de parada não avança, e os meses seguintes param de atualizar.
- Causa: O ponto de parada é um só para as duas empresas. Ele só avança quando as duas terminam a janela sem erro.
- Impacto: Com a chave de uma empresa vencida, o a pagar dos meses distantes da outra empresa também fica velho. Só os próximos 45 dias continuam em dia.
- Correção: Cada empresa tem a própria fila e o próprio ponto de parada em sistema_config. O ponto antigo, único, é lido como ponto de partida das duas.
- Teste: `testes/unidade/financeiro-b-sincronia.test.ts`. Resultado: passou. Status: publicado.

**FIB-17** · Média · `src/lib/fluxo-caixa/sincronizar-pagar.ts`:70

- Problema: A leitura do Omie confere só a quantidade de títulos. Se um título muda de página durante a leitura, um vem repetido e outro falta, e a conta fecha igual.
- Causa: Falta conferir se os códigos dos títulos são únicos entre as páginas.
- Impacto: O a pagar do dia pode sair com um título contado duas vezes e outro faltando, até a próxima rodada.
- Correção: Se o mesmo título aparece em duas páginas da leitura, o período é recusado e fica anotado para ler de novo, em vez de gravar uma soma errada.
- Teste: `testes/unidade/financeiro-b-sincronia.test.ts`. Resultado: passou. Status: publicado.

**FIB-30** · Média · `src/app/(app)/financeiro/caixa-contabil/celula-editavel.tsx`:93

- Problema: Os valores do Caixa e do Fluxo só podem ser editados com o mouse. A célula não recebe foco pelo teclado e não diz a que linha pertence. O erro ao salvar só aparece ao passar o mouse, o que não existe no celular.
- Causa: A célula editável é um td com clique, sem botão, sem tabindex e sem nome. O erro vai para o atributo title.
- Impacto: Quem usa teclado ou leitor de tela não consegue preencher o caixa. No celular, a pessoa não descobre por que o valor não foi salvo. As categorias do a pagar também só aparecem com o mouse.
- Correção: CelulaEditavel ganhou um botão dentro da célula (o clique em qualquer ponto dela continua valendo), com nome obrigatório: conta, mês e empresa ou unidade. Tab chega, Enter abre e salva, Esc desiste, e o foco volta para a célula. O erro aparece escrito embaixo do valor (role=alert) e reabrir traz o que foi digitado. Conexão caída não prende mais a célula. O estado é separado por campos (dia, mês, filial), então o erro de um dia não aparece em outro: por isso não precisei mexer na key de fluxo-caixa/page.tsx:332, que estava em alteração por financeiro-b. CampoTexto tem nome e erro escrito. As categorias do a pagar abrem com clique ou toque (details). Resolve também FIA-34 (lote 2). Arquivos de financeiro-b (caixa e fluxo de caixa): só passaram a informar o rótulo da célula; estavam sem alteração pendente quando foram gravados.
- Teste: testes/componentes/financeiro-a-celula.test.tsx (9: teclado, Tab e Esc, recusa escrita, conexão caída, outro dia, só consulta, nomes na DRE, motivo da diferença, categorias). Resultado: passou. Status: publicado.

**FIB-37** · Média · `src/lib/data/retiradas.ts`:147

- Problema: A loja continua marcada como Conferido mesmo que os valores mudem depois. Ela também continua assim se um registro mais novo disser o contrário. Não há como desfazer.
- Causa: O resumo marca conferido se qualquer registro antigo tiver a marca. Ele não compara os totais gravados com os atuais.
- Impacto: Uma sangria cancelada ou lançada depois da conferência muda a diferença, e a tela segue dizendo que está tudo certo.
- Correção: Vale o registro mais recente da loja no período. Se a retirada ou o declarado mudou desde a conferência, a tela mostra "Conferido, mas mudou depois" com os valores daquele momento. Dá para desfazer: gravar de novo com a marca desligada.
- Teste: testes/unidade/financeiro-b-retiradas.test.ts e testes/componentes/financeiro-b-retiradas.test.tsx. Resultado: passou. Status: publicado.

**FIB-79** · Média · `supabase/migrations/0219_fluxo_sincronizar_pagar_omie.sql`:36

- Problema: Duas sincronizações ao mesmo tempo podem gravar o a pagar em dobro. O mesmo vale para uma importação manual feita durante a sincronização.
- Causa: A função apaga os dias e grava de novo, sem trava por empresa. A tabela não tem chave única por dia e categoria. A segunda rodada espera a primeira, mas não enxerga as linhas novas que ela gravou, e soma as suas por cima.
- Impacto: O a pagar dos dias afetados aparece dobrado até a próxima sincronização dessa janela.
- Correção: No banco, a segunda gravação do a pagar da mesma empresa espera a primeira terminar (leitura do Omie e importação à mão). Na tela, o botão avisa quando já há uma leitura em andamento. A parte do banco depende da migração 0340.
- Teste: testes/banco/financeiro-b-fluxo.test.ts e testes/unidade/financeiro-b-sincronia.test.ts. Resultado: passou. Status: publicado.

**FIA-56** · Baixa · `src/lib/data/comprovantes.ts`:208

- Problema: Na conferência de comprovante, o botão "Próximo" fica alternando entre os dois mais antigos. Também ignora os filtros da lista.
- Causa: A busca pega sempre o pendente mais antigo que não seja o atual. Não segue a partir da posição do atual.
- Impacto: Quem quer pular um comprovante e voltar depois não consegue avançar. Quem filtrou uma filial recebe comprovante de outra.
- Correção: “Próximo” segue a ordem da lista (compra, hora, id), respeita os filtros e, no fim, volta ao começo. O botão “Conferência” volta para a lista com os mesmos filtros e página.
- Teste: testes/unidade/operacoes-comprovantes.test.ts e testes/componentes/operacoes-conferencia.test.tsx. Resultado: passou. Status: publicado.

**FIB-58** · Baixa · `supabase/migrations/0074_fluxo_caixa.sql`:168

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/banco/financeiro-b-fluxo.test.ts`. Resultado: passou. Status: publicado.

**FIB-59** · Baixa · `supabase/migrations/0074_fluxo_caixa.sql`:22

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/banco/financeiro-b-fluxo.test.ts`. Resultado: passou. Status: publicado.

**FIB-67** · Baixa · `src/lib/data/retiradas.ts`:136

- Problema: O texto N caixas, embaixo do valor retirado, conta retiradas, não caixas. A coluna Caixa do detalhe tende a ficar sempre com um traço.
- Causa: Os textos vieram do relatório antigo. O relatório atual não traz o número do caixa.
- Impacto: A pessoa lê 12 caixas quando houve 12 retiradas em 3 caixas.
- Correção: O texto diz "N retiradas" no lugar de "N caixas", e a coluna Caixa some quando nenhuma linha traz o número.
- Teste: `testes/componentes/financeiro-b-retiradas.test.tsx`. Resultado: passou. Status: publicado.

**FIB-68** · Baixa · `src/app/(app)/financeiro/retiradas/conferencia-form.tsx`:24

- Problema: Se a gravação da conferência falhar, o comentário digitado some. Se a leitura dos totais falhar, a tela inteira cai na página de erro.
- Causa: O formulário usa a ação direta do React 19, que limpa os campos no fim, mesmo quando a resposta traz erro. A leitura dos totais não tem tratamento.
- Impacto: A pessoa perde até mil letras de texto e precisa escrever de novo.
- Correção: O comentário continua no campo quando a gravação falha, e a falha ao ler os totais vira mensagem no formulário, sem derrubar a tela.
- Teste: testes/componentes/financeiro-b-retiradas.test.tsx e testes/unidade/financeiro-b-retiradas.test.ts. Resultado: passou. Status: publicado.

**FIB-77** · Baixa · `src/app/(app)/financeiro/retiradas/page.tsx`:220

- Problema: No celular, o total das retiradas e o total declarado ficam fora do alinhamento, à direita da coluna de valores.
- Causa: O rodapé ocupa um número fixo de colunas. No celular, Hora, Operador e Observação ficam escondidas, e o rodapé continua contando essas colunas.
- Impacto: A tabela ganha colunas vazias e pode pedir rolagem sem necessidade. O total não fica embaixo dos valores.
- Correção: No celular, os totais ficam embaixo da coluna de valores: o rodapé esconde as mesmas colunas que o cabeçalho.
- Teste: `testes/componentes/financeiro-b-retiradas.test.tsx`. Resultado: passou. Status: publicado.

### 13 DDA × Trier

**DDA-01** · Crítica · `src/lib/conciliacao/servico.ts`:465

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/unidade/dda-avisos.test.ts, testes/componentes/dda-avisos.test.tsx, testes/banco/dda-avisos.test.ts. Resultado: passou. Status: publicado.

**DDA-03** · Alta · `src/lib/conciliacao/servico.ts`:577

- Problema: Pendência resolvida por envio ao Omie volta para "pendente" na conciliação seguinte.
- Causa: O envio grava a pendência como resolvida com auto = true. A conciliação reabre toda pendência resolvida com auto = true e sem regra, e não consulta conc_enviados_omie.
- Impacto: O financeiro vê de novo contas que já lançou. A lista de abertas, o painel e o sino contam a mais, e alguém pode tentar pagar outra vez. O envio repetido só é barrado depois, pela trava do código de barras.
- Correção: A conciliação lê os envios ativos à Omie (pelo código de barras e pela chave) antes de decidir. Pendência de conta enviada continua resolvida nas conciliações seguintes; a que só tinha conciliado sozinha continua reabrindo quando o problema volta. As que a versão antiga reabriu por engano (última mudança feita pelo sistema) fecham sozinhas na próxima conciliação; as que uma pessoa abriu ficam como estão. Regra que deixou de valer também não reabre conta que já está na Omie (conciliação e 'reaplicar regras'). Se a leitura dos envios falhar, a conciliação para com erro em vez de reabrir. Os cinco outros locais: servico.ts (as duas linhas da decisão) passou para pendencias.ts; omie-envio.ts (baixa e reabertura ao desfazer) usa a mesma busca; o texto da tela de pendências ('Resolvem sozinhas quando conciliam ou são enviadas ao Omie') agora é verdade.
- Teste: testes/unidade/dda-pendencias.test.ts (bloco 'conta enviada à Omie'). Resultado: passou. Status: publicado.

**DDA-11** · Alta · `supabase/migrations/0131_omie_trava_boleto_reserva.sql`:47

- Problema: O envio automático dos "Bateu exato" nunca lança nada. A reserva das contas é recusada pelo banco.
- Causa: conc_reservar_envio exige administrador ou financeiro. O cron usa a chave de serviço (service_role), que não tem papel.
- Impacto: A rotina termina com erro 500 na primeira conta nova. O financeiro acha que os exatos sobem sozinhos e eles não sobem.
- Correção: Conferido no código que está no ar em 23/12/2026. O envio automático dos "Bateu exato" passou a funcionar com a sessão do robô; a rodada de 22/12/2026 lançou contas.
- Teste: registro da rodada em produção. Resultado: passou. Status: publicado.

**DDA-12** · Alta · `src/app/api/cron/omie-exatos/route.ts`:27

- Problema: O envio automático olha só as 50 conciliações mais antigas desde 18/12/2026. Perto de 29/12/2026 as novas deixam de entrar.
- Causa: A consulta ordena por criado_em crescente e corta em 50. As antigas nunca saem da lista.
- Impacto: A partir desse dia nenhum exato novo é lançado pelo automático, sem erro na tela. As contas vencem se ninguém enviar à mão.
- Correção: Conferido no código que está no ar em 23/12/2026. A rotina lê as conciliações da mais nova para a mais antiga, então as novas sempre entram.
- Teste: leitura de src/app/api/cron/omie-exatos/route.ts. Resultado: passou. Status: publicado.

**DDA-04** · Média · `src/lib/conciliacao/omie.js`:146

- Problema: O mesmo boleto muda de chave quando muda de filial. A pendência antiga nunca fecha e o boleto já enviado volta como "a enviar".
- Causa: A chave junta o código do boleto com a filial. Em boleto sem filial própria (matriz), a filial vem do título casado. Quando o título aparece depois, a filial muda e a chave também.
- Impacto: Fica uma pendência aberta que ninguém resolve. O enviado_em do item é procurado por chave, então a conta enviada aparece de novo para enviar. O histórico do fornecedor conta o boleto duas vezes. O pagamento repetido só é barrado pelo código de barras na hora do envio.
- Correção: O boleto passa a ser achado pelo código dele, em qualquer filial. Quando o título aparece em outra filial há uma pendência só: se bateu, ela fecha; se o problema continua, ela vai para a chave de hoje com a decisão, o responsável, a data em que surgiu e o histórico (com a nota de que trocou de filial). A filial mostrada não mudou. Com a migração 0351 o item nasce como enviado também quando o envio foi com outra filial, e desfazer o envio desmarca exatamente as mesmas contas. O envio automático não relança boleto cujo envio alguém desfez, mesmo com outra filial. Boleto igual em duas filiais na mesma rodada continua sendo duas contas, de propósito. NÃO incluído: a lista e a ficha do fornecedor ainda contam duas vezes o boleto que já apareceu com duas filiais (ver pedidos).
- Teste: testes/unidade/dda-pendencias.test.ts (bloco 'o boleto da matriz troca de filial quando o título aparece'); testes/banco/dda-boleto-por-codigo.test.ts. Resultado: passou. Status: publicado.

**DDA-23** · Média · `src/lib/conciliacao/omie.js`:146

- Problema: Dois fornecedores com o mesmo número de documento na mesma filial dividem uma só pendência "só no Trier".
- Causa: A chave do título usa só filial e documento. O fornecedor não entra.
- Impacto: Um dos títulos não aparece na lista de pendências. A decisão tomada para um (ex.: justificado) vale para o outro, sem ninguém ver.
- Correção: A chave do título sem boleto leva um código curto do fornecedor: dois fornecedores com o mesmo documento na mesma filial são duas pendências e a decisão de uma não vale para a outra. As pendências antigas passam para a chave nova na primeira conciliação, com a decisão e o histórico, e só para o fornecedor a que pertenciam. O código de integração da Omie e a chave dos boletos não mudaram. Vale também para a GI. A troca da chave é feita pela conciliação, e não por migração, porque só ela sabe de qual fornecedor é cada título.
- Teste: testes/unidade/dda-pendencias.test.ts (bloco 'dois fornecedores com o mesmo número de documento na mesma filial'). Resultado: passou. Status: publicado.

**DDA-80** · Média · `src/lib/data/dashboard-filiais.ts`:47

- Problema: A filial vira "Crítica" por ter 5 ou mais "conciliações vencidas". Essas pendências estão escondidas da lista de abertas e ninguém é avisado delas.
- Causa: O painel conta as abertas que já venceram desde 05/11/2026. A tela de Pendências e o sino deixaram de mostrar as vencidas.
- Impacto: O número só cresce e a filial fica crítica para sempre. Quem clica não acha o que tratar.
- Correção: A conciliação saiu da conta da situação da filial e do texto que explica a regra. A tabela e a lista de motivos mostram só as pendências que vencem de hoje em diante, com o mesmo piso da tela de Pendências e do sino (vencimentoMinimoPendencias). A ferramenta do assistente segue a mesma regra. Funciona com e sem a migração 0240: antes dela, a tela desconta as vencidas do total que a função devolve.
- Teste: testes/unidade/inicio-painel.test.ts e testes/banco/inicio-painel.test.ts. Resultado: passou. Status: publicado.

### 14 Automações

**CMP-24** · Alta · `src/app/api/cron/omie-exatos/route.ts`:28

- Problema: O envio automático ao Omie olha sempre as 50 conciliações mais antigas desde 18/12/2026. Depois da 50ª, nenhuma conciliação nova é enviada, e nada avisa.
- Causa: A busca ordena da mais antiga para a mais nova, corta em 50 e não tira as que já foram enviadas.
- Impacto: O robô para de lançar contas a pagar novas e responde "ok". A equipe conta com um envio que não acontece mais.
- Correção: Conferido no código que está no ar em 23/12/2026. Mesma correção do DDA-12.
- Teste: leitura de src/app/api/cron/omie-exatos/route.ts. Resultado: passou. Status: publicado.

**CMP-53** · Alta · `src/lib/conciliacao/omie-envio.ts`:340

- Problema: O envio automático dos "Bateu exato" ao Omie nunca consegue enviar: as funções do caminho exigem uma pessoa logada, e o robô roda sem pessoa.
- Causa: São duas barreiras. (1) A reserva das contas (conc_reservar_envio) só aceita Administrador ou Financeiro logado; para o robô, as funções de papel devolvem falso e o banco recusa. (2) A leitura da chave da Omie usa a versão para pessoa logada, que também nega; só sobra a chave do ambiente, se existir.
- Impacto: O robô está parado desde que foi criado. Na primeira conciliação com conta a enviar, a rodada inteira cai com erro 500, que só aparece no log.
- Correção: Conferido no código que está no ar em 23/12/2026. Mesma correção do DDA-11: as funções do caminho aceitam o robô.
- Teste: registro da rodada em produção. Resultado: passou. Status: publicado.

**CMP-33** · Média · `src/app/(app)/vendas/indicadores/page.tsx`:281

- Problema: "Atualizado em …" dos indicadores usa a última rodada terminada, mesmo que tenha falhado, e mistura dois robôs diferentes.
- Causa: Os robôs de indicadores e de produtos gravam na mesma tabela. A tela pega a mais recente sem olhar o tipo nem o resultado.
- Impacto: O robô de indicadores falha às 6h20, o de produtos termina depois das 6h35 e a tela mostra o horário novo com números velhos.
- Correção: ultimaColetaClick olha só as buscas dos indicadores (a dos produtos grava na mesma tabela com resumo.tipo) e devolve a última que deu certo e, se a mais nova falhou ou caiu no meio, quando e por quê. A tela mostra 'Atualizado em' com a que deu certo e um aviso com o motivo. A busca só conta como certa quando o mês atual entrou; o que não veio vai na mensagem.
- Teste: `testes/unidade/comercial-click.test.ts`. Resultado: passou. Status: publicado.

**CMP-35** · Média · `src/app/(app)/vendas/robo/buscar-form.tsx`:26

- Problema: Na busca de vendas em rodadas, só a primeira usa o período pedido. Da segunda em diante vai "ontem a ontem", e a tela termina em verde.
- Causa: O React limpa o formulário quando a ação termina. A segunda rodada é enviada pelo próprio formulário, já com as datas de volta ao padrão.
- Impacto: Pedir 60 dias traz só o que coube em 4 minutos. A mensagem diz "Esse período já foi todo buscado". O histórico fica com buracos que ninguém vê.
- Correção: Nada neste lote. O formulário usa <Formulario aoSalvar="manter">, que devolve à tela o que a pessoa escolheu, e as rodadas seguintes mandam o mesmo período, relatórios e opção.
- Teste: `testes/componentes/busca-em-rodadas.test.tsx`. Resultado: passou. Status: publicado.

**CMP-36** · Média · `src/app/(app)/vendas/robo/actions.ts`:32

- Problema: "Buscar de novo o que já foi buscado" só vale na primeira rodada. O que não coube nela não é buscado de novo, e a tela diz que terminou.
- Causa: A partir da segunda rodada a opção é desligada e o código pula tudo o que já tem busca antiga boa.
- Impacto: Quem refaz um mês inteiro para corrigir números recebe parte nova e parte velha.
- Correção: A busca em rodadas guarda quando começou e o que foi pedido. Cada rodada tira só o que já foi ao Trier desde o começo desta busca (naoTentados), com sucesso ou não, então 'buscar de novo' refaz tudo o que foi pedido. O que deu erro não volta na mesma busca, e a mensagem final conta quantos não deram certo. Mudar o pedido no meio começa outra busca.
- Teste: `testes/unidade/comercial-robo-vendas.test.ts`. Resultado: passou. Status: publicado.

**CMP-37** · Média · `src/lib/vendas/leitura.ts`:234

- Problema: "Ler tudo de novo" recomeça sempre da busca mais antiga e nunca passa das 1.000 primeiras. Se parar no meio, números antigos ficam por cima dos novos.
- Causa: A lista vem da mais antiga para a mais nova, com corte do PostgREST em 1.000 (o código pede 2.000). Para em 250 s e não guarda onde parou.
- Impacto: O painel de vendas e a base da premiação por vendedor ficam com leitura antiga. O botão pede "clique de novo para continuar", mas o clique refaz o começo.
- Correção: 'Ler tudo de novo' lê só a última busca de cada relatório e período, da mais nova para a mais antiga, sem corte em 1.000. Parar no meio não deixa número velho valendo, e o clique seguinte continua de onde o outro parou. Busca antiga sem ler não entra por cima de outra mais nova já lida. Vendedores por grupo: vale a que vai até o dia mais adiante do mês.
- Teste: `testes/unidade/comercial-robo-vendas.test.ts`. Resultado: passou. Status: publicado.

**CMP-38** · Média · `src/lib/vendas/coleta.ts`:105

- Problema: Relatório que veio do Trier mas não pôde ser lido conta como feito. O robô não busca de novo e a tela não avisa.
- Causa: A lista do que falta olha só se a busca foi guardada, não se foi lida. A ideia era reler o arquivo guardado, mas isso não resolve arquivo incompleto (CMP-30).
- Impacto: O dia fica sem venda no painel, ou o mês fechado fica sem receita na DRE. No caso da receita, o robô relê o mesmo arquivo ruim a cada 10 minutos, para sempre.
- Correção: Só conta como feito o relatório lido (ou sem movimento). O robô da madrugada lê de novo o Excel que chegou nas últimas 48 h e ficou sem ler; se falhar outra vez, busca outro no Trier. Receita e devoluções da DRE: releitura uma vez por hora e no máximo duas buscas por dia, em vez do mesmo arquivo ruim a cada 10 minutos. O topo da tela diz quantos relatórios estão sem ler, desde quando e por quê, mesmo fora das 40 últimas buscas.
- Teste: testes/unidade/comercial-robo-vendas.test.ts, testes/componentes/comercial-robo-tela.test.tsx. Resultado: passou. Status: publicado.

**CMP-39** · Média · `src/lib/click/coleta.ts`:61

- Problema: A venda do e-commerce que deveria sair da central de televendas pode ficar nela, porque a leitura usada na conta para em 1.000 linhas.
- Causa: A leitura pede 10.000 linhas de uma vez, sem ordem. O PostgREST devolve 1.000. O que falta entra com fator 1, ou seja, sem desconto. O erro da leitura das filiais também é ignorado.
- Impacto: A central fica com venda a mais e a filial com venda a menos nos indicadores.
- Correção: A venda do tele no Trier é lida inteira (lerTudo, ordem data + loja + vendedor) e o erro das duas leituras (vendas e filiais) para o mês, que fica com os números de antes e aparece em 'Não veio' na mensagem. Fator ausente não é mais confundido com leitura cortada.
- Teste: `testes/unidade/comercial-click.test.ts`. Resultado: passou. Status: publicado.

**CMP-44** · Média · `src/lib/vendas/leitura.ts`:85

- Problema: Os robôs trocam os números do dia apagando tudo e gravando em seguida, em chamadas separadas.
- Causa: Não há transação. Quem abre o painel no meio vê zero ou parte dos números. Se a gravação falhar, o dia fica vazio.
- Impacto: Com o robô de 10 em 10 minutos, o painel de vendas de hoje pode aparecer zerado por instantes. Uma falha no meio deixa o dia sem venda até a próxima leitura boa.
- Correção: A troca dos números de um dia (ou do mês dos vendedores por grupo) é uma transação só, em public.vendas_trocar: apaga, grava e marca a busca como lida juntos. A venda por horário usa vendas_trocar_horas. Quem abre o painel no meio vê os números antigos inteiros; se a gravação falhar, eles continuam. Sem a migração 0310, troca como antes. Os dois locais do financeiro (caixa-omie.ts e encargos-omie.ts) são de outra frente e foram para os pedidos.
- Teste: testes/banco/comercial-vendas-troca.test.ts, testes/unidade/comercial-robo-vendas.test.ts. Resultado: passou. Status: publicado.

**CMP-46** · Média · `src/lib/crm/bunker-api.ts`:288

- Problema: Dia do CRM que veio incompleto do Bunker é gravado como bom. E falha ao gravar a cesta não fica registrada.
- Causa: Quando vêm menos vendas do que a API anunciou, o código só acrescenta um aviso. O resumo é gravado antes da cesta, então o erro da cesta não entra nele.
- Impacto: O índice de fidelização do dia sai errado até alguém reimportar. A cesta pode ficar com metade das vendas do dia sem ninguém saber.
- Correção: Se vier menos do que a API anunciou, passa pelo dia mais uma vez e soma só o que faltava. Se continuar faltando: não troca um dia já gravado com mais vendas; sem isso, grava com a marca 'incompleto' e o motivo no resumo da importação, e a tela do CRM mostra o dia. O resultado da cesta (completa/incompleta, esperadas, gravadas) fica na mesma importação, que já nasce marcada até a cesta terminar; lote com erro ganha mais uma tentativa. Não conseguir ler se a cesta está ligada para o dia em vez de virar 'desligada'.
- Teste: testes/unidade/comercial-crm-bunker.test.ts, testes/unidade/comercial-crm-tela.test.ts. Resultado: passou. Status: publicado.

**CMP-56** · Média · `src/lib/fluxo-caixa/sincronizar-pagar.ts`:151

- Problema: Na sincronização das contas a pagar da Omie, uma empresa com erro impede a outra de avançar.
- Causa: Existe uma posição só para as duas empresas. Ela só anda quando as duas dão certo no mesmo período.
- Impacto: Se a chave de uma empresa for apagada ou recusada, as duas ficam presas no mesmo mês toda madrugada. Os meses seguintes do fluxo de caixa ficam com valores velhos, e só o log mostra.
- Correção: Mesma causa do FIB-16. O período com erro é anotado e refeito depois, sem parar os seguintes. A falha aparece no alto do fluxo de caixa e dos Ajustes.
- Teste: `testes/unidade/financeiro-b-sincronia.test.ts`. Resultado: passou. Status: publicado.

**CMP-49** · Baixa · `src/app/api/cron/vendas-hoje/route.ts`:21

- Problema: A conferência da senha dos robôs está copiada em cada rota, em versões diferentes. A senha do cron da Vercel não está documentada.
- Causa: Não existe uma função única. Umas rotas comparam em tempo constante e outras com !==. Uma aceita a senha no endereço (?token=).
- Impacto: Corrigir em um lugar deixa os outros para trás. Senha no endereço fica gravada nos logs. Em um ambiente novo, sem CRON_SECRET, todos os robôs da Vercel respondem 503.
- Correção: Nada neste lote nas rotas da frente: as seis entram por entrarRobo (cabeçalho Bearer, comparação em tempo constante, 503 quando o banco falha), criada em f96392d. Sobram, em outras frentes, a senha no endereço em avisos-caixa/agora e a documentação do CRON_SECRET: abri os pedidos.
- Teste: `testes/unidade/porta-dos-robos.test.ts`. Resultado: passou. Status: publicado.

**CMP-55** · Baixa · `scripts/agente-whatsapp/agente.js`:54

- Problema: O agente do WhatsApp guarda na memória que já enviou. Se ele cair antes da rodada seguinte, manda a mesma mensagem de novo.
- Causa: O resultado do envio só vai ao portal na próxima rodada, 10 segundos depois. A gravação no portal ignora o erro.
- Impacto: Mensagem repetida no grupo do setor.
- Correção: O agente grava cada envio em envios.json logo depois de mandar (arquivo trocado de uma vez, com descarga no disco). Ao voltar de uma queda, ele só conta ao portal; se o portal pedir de novo algo já mandado, ele confirma sem mandar. A rota confere todas as leituras e gravações da fila: sem conseguir anotar, responde 500 e não entrega mais nada; falha do banco ao conferir a chave responde 503, não 'chave inválida'; resultado repetido não muda o que já foi anotado. Falha passageira ao ler o chamado, a loja ou quem abriu deixa o aviso na fila (antes virava 'chamado não encontrado' com 5 tentativas e nunca saía). A lista de grupos que falha não para mais a rodada, e os grupos antigos só saem depois que os novos entraram. O agente.log troca de arquivo ao passar de 2 MB. A pergunta ao portal desiste em 60 segundos em vez de travar.
- Teste: testes/unidade/chamados-agente-whatsapp.test.ts (11). Resultado: passou. Status: publicado.

### 15 Administração

**SEG-01** · Crítica · `src/app/(app)/configuracoes/usuarios/usuario-form.tsx`:219

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**EXT-admin-seguranca-acoes** · Alta · `src/app/(app)/configuracoes/acessos/actions.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/admin-seguranca-acoes.test.ts`. Resultado: passou. Status: publicado.

**SEG-02** · Alta · `supabase/migrations/0001_core_schema.sql`:89

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/banco/admin-seguranca-contas.test.ts; testes/unidade/admin-seguranca-convite.test.ts. Resultado: passou. Status: publicado.

**SEG-03** · Alta · `next.config.ts`:10

- Problema: Várias telas prometem arquivo de 8, 10, 20, 25 ou 40 MB, mas o arquivo passa pelo servidor. Na Vercel, envio acima de 4,5 MB é recusado antes de chegar ao código. No link do candidato, que manda vários documentos de uma vez, a soma estoura com facilidade.
- Causa: bodySizeLimit de 25 MB no next.config.ts vale só para o Next. O limite de 4,5 MB é da plataforma e não aparece em nenhuma mensagem dessas telas. Caixa, sangrias, comprovantes e compras já mandam direto do navegador para o Storage por causa disso.
- Impacto: Foto de celular, ASO escaneado, holerite, alvará ou PDF do Trier acima de 4,5 MB não entra, e a pessoa vê um erro genérico ou a tela de erro. O candidato pode desistir do cadastro. No navegador, o formulário perde o que foi digitado.
- Correção: Na minha área não há envio de arquivo: nada para trocar. A peça comum (CampoArquivo e receberArquivo) já existe e as outras frentes trocam os campos delas. Compras não estava na lista do achado: deixei pedido.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**SEG-04** · Média · `src/lib/auth/session.ts`:36

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**SEG-08** · Média · `src/lib/auth/session.ts`:43

- Problema: Quem é desativado com o portal aberto entra num vaivém entre /login e /portal até o token vencer (até 1 hora). O navegador mostra erro de redirecionamento, e a mensagem 'conta inativa' nunca aparece.
- Causa: getSessao roda dentro de uma página e não pode apagar cookies. O signOut encerra a sessão no servidor, mas o cookie com o token continua no navegador. O proxy confere só a assinatura do token e manda quem está em /login de volta para /portal.
- Impacto: A pessoa desligada não entende o que houve e abre chamado. Num computador da loja, o próximo colega também não consegue entrar até limpar os dados do navegador ou esperar o token vencer.
- Correção: Quem é desativado com o portal aberto para na tela de login e lê o aviso de acesso desativado. Antes o navegador ia e voltava entre o login e o portal até dar erro.
- Teste: `testes/unidade/porta-login.test.ts`. Resultado: passou. Status: publicado.

**SEG-17** · Média · `src/lib/auditoria.ts`:55

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/banco/admin-seguranca-auditoria.test.ts; testes/unidade/admin-seguranca-auditoria.test.ts. Resultado: passou. Status: publicado.

**SEG-23** · Média · `src/components/layout/confirmar-acao.tsx`:56

- Problema: Excluir, remover, aprovar, cancelar, fechar mês e desativar não dizem nada quando falham ou quando a pessoa não tem permissão. A janela de confirmação fecha como se tivesse dado certo.
- Causa: ConfirmarAcao chama a ação e fecha, sem olhar retorno. As ações voltam com return vazio na falta de permissão e no erro do banco, ou nem leem o error.
- Impacto: A pessoa acha que excluiu o lançamento, o ASO, a ausência ou o acesso, e o registro continua lá. Quando a RLS recusa, ninguém sabe.
- Correção: A janela de confirmação continua aberta e mostra o motivo quando a ação falha ou a pessoa não tem permissão.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**SEG-26** · Média · `supabase/migrations/0001_core_schema.sql`:232

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: testes/banco/admin-seguranca-auditoria.test.ts; testes/componentes/admin-seguranca-auditoria.test.tsx. Resultado: passou. Status: publicado.

**SEG-27** · Média · `supabase/migrations/0003_security_hardening.sql`:18

- Problema: As migrações do repositório não remontam o banco de produção. Um banco criado a partir delas fica com 32 regras de acesso e 7 funções antigas, que não conferem se a pessoa está ativa nem os cargos novos.
- Causa: A migração 0003 diz que removeu as funções antigas e recriou as regras, mas esses comandos não estão no arquivo. Foram aplicados só em produção.
- Impacto: Homologação feita com as migrações testa regras diferentes das reais. Nessas regras, o Diretor Geral não consegue alterar filiais, funcionários nem folha, e uma pessoa do RH desativada continua conseguindo. Um teste de permissão pode passar ou falhar pelo motivo errado. Se um dia for preciso recriar a produção, ela nasce mais fraca.
- Correção: Migração 0372: troca nas regras de acesso as funções antigas de public pelas de private (com o select da 0051, que roda uma vez por consulta) e apaga as 7 funções antigas, sem cascade: se algo ainda depender delas, a migração para sem mudar nada. É a mesma correção do BD-01.
- Teste: `testes/banco/admin-seguranca-regras-antigas.test.ts`. Resultado: passou. Status: publicado.

**EXT-admin-seguranca-busca** · Baixa · `src/lib/data/usuarios.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/admin-seguranca-usuarios.test.ts`. Resultado: passou. Status: publicado.

**EXT-admin-seguranca-mapa** · Baixa · `src/lib/data/auditoria.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/admin-seguranca-auditoria.test.ts`. Resultado: passou. Status: publicado.

**SEG-28** · Baixa · `src/lib/data/auditoria.ts`:69

- Problema: Palavras internas do JavaScript, como toString e constructor, passam como filtro ou opção válida em 33 pontos do portal.
- Causa: A conferência usa `valor in OBJETO` ou `OBJETO[valor]`, que também acham o que todo objeto herda.
- Impacto: Na trilha de auditoria, ?entidade=toString mostra a lista vazia com o filtro em 'Todas as entidades'. Em outras telas o rótulo vira função e a página cai. Não abre acesso a nada.
- Correção: Os 4 pontos da minha área (2 na trilha, login e tela do link do e-mail) usam ehChaveDe. Dos 29 das outras frentes, pelo menos 15 pontos em 11 arquivos ainda usam `in` e foram como pedido para cada uma.
- Teste: testes/unidade/admin-seguranca-usuarios.test.ts; testes/unidade/admin-seguranca-auditoria.test.ts. Resultado: passou. Status: publicado.

**SEG-31** · Baixa · `src/lib/data/usuarios.ts`:35

- Problema: Página que não existe mais derruba a lista de usuários e a trilha de auditoria.
- Causa: O número da página vem do endereço e vai direto para o banco. Com início além do total, a API responde erro 416.
- Impacto: Link guardado com ?pagina=9 abre a tela de erro em vez da última página. Acontece depois de excluir usuários ou mudar o filtro à mão no endereço.
- Correção: Lista de usuários e trilha de auditoria usam lerLista: pedir uma página que não existe mais traz a última. As duas ganharam desempate por id na ordem.
- Teste: testes/unidade/admin-seguranca-usuarios.test.ts; testes/unidade/admin-seguranca-auditoria.test.ts. Resultado: passou. Status: publicado.

**SEG-35** · Baixa · `supabase/migrations/0209_equipe_manutencao.sql`:43

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/banco/admin-seguranca-conta-ativa.test.ts`. Resultado: passou. Status: publicado.

**SEG-38** · Baixa · `src/lib/data/usuarios.ts`:81

- Problema: As contagens e listas da tela de usuários leem no máximo 1.000 linhas, embora o código peça 5.000. Passando disso, somem pessoas sem aviso.
- Causa: A API corta toda resposta em 1.000 linhas. O pedido .range(0, 4999) não muda isso.
- Impacto: Ainda não acontece: o documento de testes fala em 358 funcionários. Quando passar, os cartões por papel contam a menos, convites pendentes somem e uma ficha já ligada a um login volta a aparecer como livre.
- Correção: Cartões por papel, situação de acesso, convites pendentes, fichas para vínculo, funcionários sem login e a lista de pessoas da trilha leem todas as páginas (lerTudo, com ordem por id).
- Teste: testes/unidade/admin-seguranca-usuarios.test.ts; testes/unidade/admin-seguranca-auditoria.test.ts. Resultado: passou. Status: publicado.

**SEG-39** · Baixa · `supabase/migrations/0074_fluxo_caixa.sql`:25

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/banco/admin-seguranca-conta-ativa.test.ts`. Resultado: passou. Status: publicado.

**SEG-40** · Baixa · `src/lib/supabase/middleware.ts`:56

- Problema: Quando a sessão é renovada no mesmo pedido em que o portal redireciona, a sessão nova se perde.
- Causa: Os cookies renovados ficam na resposta normal. O redirecionamento cria outra resposta e não os copia.
- Impacto: Quem abre o endereço principal com o login vencido há mais de uma hora renova e perde a renovação. O pedido seguinte tenta de novo com o cookie antigo. Em rede lenta, o serviço de login pode tratar isso como uso repetido e derrubar a sessão.
- Correção: A sessão renovada acompanha o redirecionamento.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**SEG-41** · Baixa · `src/lib/supabase/middleware.ts`:43

- Problema: Com a sessão vencida, as rotas de API respondem com a página de login em vez de dizer que o login venceu.
- Causa: O mesmo desvio das telas vale para /api. O navegador segue o desvio e recebe HTML onde esperava dados.
- Impacto: No assistente aparece um erro genérico ('Tente de novo') ou técnico. No envio à Omie, cada fila tenta 3 vezes, com 15 segundos de espera, e termina com a mesma mensagem. A pessoa não descobre que só precisa entrar de novo.
- Correção: O servidor já respondia 401 com o motivo. Agora as quatro telas que chamam a API mostram 'Seu login venceu' com 'Entrar de novo', que leva ao login e volta para a mesma tela: sino, busca, assistente (devolve a pergunta ao campo) e envio ao Omie (para na primeira resposta, em vez de tentar três vezes).
- Teste: testes/componentes/inicio-login-vencido.test.tsx, testes/componentes/inicio-sino.test.tsx, testes/componentes/inicio-busca-rapida.test.tsx. Resultado: passou. Status: publicado.

**SEG-44** · Baixa · `src/lib/nav.ts`:977

- Problema: Uma tela nova que não for colocada no menu abre para qualquer pessoa logada.
- Causa: A regra de acesso vem do menu. Rota que não está lá é liberada, em vez de recusada.
- Impacto: Hoje não achei tela sensível nessa situação: conferi todas as páginas, e as de fora do menu têm regra própria ou são livres. O risco é o próximo esquecimento passar sem ninguém notar.
- Correção: Tela fora do menu só abre se estiver numa lista curta de telas livres.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**SEG-45** · Baixa · `src/app/(app)/chamados/actions.ts`:232

- Problema: Dá para atribuir um chamado a uma pessoa desativada, ou a alguém que nem aparece na lista de atendentes.
- Causa: A ação confere só se o perfil existe. A lista da tela filtra ativos e atendentes, mas o servidor não repete a conferência.
- Impacto: Acontece com a tela aberta desde antes de a pessoa ser desativada. O chamado fica com dono que nunca vai ver, e sai da fila de 'sem responsável'.
- Correção: Atribuir confere no servidor a mesma regra da lista (conta ativa e papel que atende, marcação de administrador ou Equipe de manutenção) e recusa com mensagem.
- Teste: testes/unidade/chamados-acoes.test.ts (atribuir chamado). Resultado: passou. Status: publicado.

**SEG-47** · Baixa · `src/app/api/vendas/relatorio-vendedor/route.ts`:27

- Problema: Há código de uso único em produção: um relatório avulso do Trier que nenhuma tela chama e um modo de teste dentro da rotina de retiradas.
- Causa: Foram feitos para montar uma planilha e para descobrir a tela do Trier, e ficaram.
- Impacto: Superfície a mais para manter. O modo de teste deixa mudar os campos enviados ao Trier pelo endereço, com a senha das rotinas. O relatório guarda venda por vendedor em integracao_diagnosticos, sem prazo.
- Correção: A rota do relatório avulso do Trier foi apagada. O modo de teste dentro da rotina de retiradas (?amostra=1) é da frente financeiro-b e continua lá: abri o pedido. O que a rota já guardou em integracao_diagnosticos continua no banco (não apaguei dado).
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

### Casca (login, menu, início, busca)

**INI-02** · Crítica · `src/lib/formatos.ts`:74

- Problema: Valor digitado com ponto de milhar e sem centavos é gravado mil vezes menor. "1.500" vira 1,50. "7,333" vira 7333. "1.500.000" é recusado como inválido.
- Causa: lerDecimal só entende o formato brasileiro quando o texto termina em vírgula e um ou dois dígitos. Fora disso, apaga as vírgulas e trata o ponto como decimal.
- Impacto: Lançamento financeiro, orçamento, fluxo de caixa mensal e diário, inadimplência, salário, folha, valor de equipamento e pedido mínimo podem ficar gravados com valor errado, sem aviso.
- Correção: Um leitor único de números no portal inteiro: "2.500" vale dois mil e quinhentos, "R$" é aceito, texto ambíguo é recusado com mensagem, e o valor que será gravado aparece embaixo do campo.
- Teste: `testes/unidade/numeros.test.ts`. Resultado: passou. Status: publicado.

**INI-49** · Crítica · `src/app/(app)/configuracoes/usuarios/usuario-form.tsx`:219

- Problema: Convidar um usuário pode criar um administrador sem querer. Se o primeiro envio volta com erro, o campo Papel pula sozinho para Administrador. Quem corrige o e-mail e envia de novo cria um administrador.
- Causa: O React 19 limpa o formulário quando a action termina, mesmo com erro. Um select controlado (value + onChange) volta para a primeira opção, porque o React não marca a opção inicial como padrão. O estado do componente continua com o valor antigo. A tela só se corrige se a pessoa mexer em outro campo controlado do mesmo formulário; redigitar o e-mail não corrige. A primeira opção da lista de papéis é admin.
- Impacto: Acesso total dado por engano: folha, financeiro, permissões. O mesmo defeito em Alterar situação: a pessoa escolhe Desligado, esquece a data, recebe o erro, o campo volta para Ativo, ela preenche a data e confirma; o sistema grava Ativo sem data e fecha como se tivesse desligado. Nos outros locais, o tipo, a categoria, a jornada ou as marcas enviadas não são os que a pessoa escolheu.
- Correção: O formulário guarda o que foi escolhido quando há erro: o campo Papel não volta mais sozinho para Administrador.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**EXT-inicio-acoes** · Alta · `src/app/api/perguntas/[id]/route.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/inicio-perguntas-acesso.test.ts`. Resultado: passou. Status: publicado.

**INI-50** · Alta · `src/app/(app)/rh/funcionarios/funcionario-form.tsx`:156

- Problema: Qualquer erro de validação apaga tudo o que a pessoa digitou. Na ficha do funcionário são cerca de 50 campos. Na edição é pior: os campos voltam ao valor antigo sem aviso, e a pessoa corrige só o que deu erro e perde as outras mudanças.
- Causa: O React 19 limpa o formulário no fim da action, mesmo quando ela devolve erro. Os campos são soltos (defaultValue) e as actions devolvem só a mensagem, sem os valores enviados.
- Impacto: Retrabalho e dado perdido. No formulário público de contratação, o candidato perde todos os campos e as fotos por um CPF errado. No lançamento financeiro, a data volta para hoje sem aviso e o lançamento é gravado na data errada. No login, o e-mail some depois de uma senha errada.
- Correção: Mesma correção do RH-12: erro de validação não apaga mais a ficha.
- Teste: testes de componente. Resultado: passou. Status: publicado.

**INI-51** · Alta · `src/components/form/campo.tsx`:66

- Problema: Os campos de lista não acompanham a tela. (a) Depois de salvar uma configuração, o campo mostra o valor antigo, embora o novo tenha sido gravado; o próximo Salvar grava o antigo de volta. (b) Ao limpar filtros ou clicar num cartão, a lista muda, mas o campo continua com o filtro anterior; o próximo Filtrar aplica o filtro velho.
- Causa: O React não atualiza um select quando só o defaultValue muda. MultiSelecao guarda o valor inicial em useState e nunca mais olha o novo. A navegação entre endereços da mesma tela não remonta os campos.
- Impacto: Configuração da folha, do ponto e do televendas volta atrás sem ninguém pedir. Nos filtros, a pessoa lê uma lista achando que está filtrada de um jeito e está de outro.
- Correção: Os campos de lista acompanham o valor gravado: depois de salvar mostram o valor novo.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**EXT-inicio-1** · Média · `src/lib/data/dashboard-filiais.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/banco/inicio-painel.test.ts`. Resultado: passou. Status: publicado.

**INI-07** · Média · `src/app/(app)/sem-acesso/page.tsx`:20

- Problema: Quem teve o módulo bloqueado lê "Você já tem acesso" na tela de acesso negado. O botão Abrir volta para a mesma tela. Também não consegue pedir acesso.
- Causa: A tela e a action conferem só se o papel está na lista da tela. Não consideram bloqueios.
- Impacto: A pessoa entra num laço e o administrador não recebe pedido nenhum.
- Correção: O aviso e o pedido já usam a mesma regra que fecha a tela (papel, telas liberadas e módulo bloqueado), dizem qual módulo está bloqueado e deixam pedir (commit 7965095, neste branch). Só acrescentei o teste que faltava.
- Teste: `testes/unidade/admin-seguranca-pedidos.test.ts`. Resultado: passou. Status: publicado.

**INI-08** · Média · `src/lib/auth/session.ts`:36

- Problema: Se a leitura do perfil falhar, a pessoa vira usuário comum, sem loja, e os bloqueios somem. O administrador vê menu reduzido ou "sem acesso". Quem tinha módulo bloqueado perde o bloqueio.
- Causa: getSessao descarta o erro das consultas de profiles, acesso_telas, branches e vendas_vendedor_vinculo.
- Impacto: Uma falha passageira do banco muda o que cada pessoa vê em todas as telas, sem mensagem. Telas liberadas por pessoa somem. Quem está desativado passa pela checagem, porque profile vem nulo.
- Correção: Falha ao ler o perfil ou as telas liberadas mostra a tela de erro, em vez de tratar a pessoa como usuário comum.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**INI-09** · Média · `src/lib/auth/session.ts`:43

- Problema: Usuário desativado entra em laço de redirecionamento entre /login e /portal até o token vencer. Não vê a mensagem de conta inativa.
- Causa: getSessao chama signOut dentro de um Server Component, onde o cookie não pode ser apagado. O proxy só confere a assinatura do token, vê sessão válida e manda /login para /portal.
- Impacto: A pessoa vê erro de excesso de redirecionamentos no navegador e não sabe o motivo. Gera chamado à TI.
- Correção: Quem é desativado com o portal aberto para na tela de login e lê o aviso de acesso desativado. Antes o navegador ia e voltava entre o login e o portal até dar erro.
- Teste: `testes/unidade/porta-login.test.ts`. Resultado: passou. Status: publicado.

**INI-11** · Média · `src/lib/perguntas/catalogo.ts`:144

- Problema: Tela liberada para uma pessoa não conta nas Perguntas prontas, na busca nem no relatório pronto da IA. O diretor de compras, que só tem telas liberadas, não vê pergunta nenhuma. Mesmo com Diferença de caixa marcada, ele não acha caixa na busca.
- Causa: podeFazerPergunta passa uma lista vazia no lugar das telas extras. O resultado de caixa na busca global decide o link só pelo papel.
- Impacto: A pessoa abre a tela, mas não acha as perguntas nem os resultados ligados a ela. O item de caixa some da busca, porque o link montado (/caixa) não é liberado para ela.
- Correção: podeFazerPergunta e perguntasDaPessoa (antes perguntasDoPapel) recebem a sessão (papel, telas liberadas e módulos bloqueados) e são usadas nos oito pontos: lista e resposta das Perguntas prontas, planilha, relatório pronto do assistente e Ctrl+K. Na busca global, o link do caixa olha também a tela liberada e o módulo bloqueado. No Ctrl+K as perguntas só aparecem para quem abre /perguntas.
- Teste: testes/unidade/inicio-perguntas-acesso.test.ts; testes/componentes/inicio-busca-rapida.test.tsx. Resultado: passou. Status: publicado.

**INI-33** · Média · `src/components/layout/confirmar-acao.tsx`:56

- Problema: Só o painel tem tela de erro. Em qualquer outra página, uma falha mostra a tela padrão do Next, em inglês, sem menu e sem saída. Endereço que não existe também cai em página em inglês. A janela de confirmação usada para excluir e desativar não trata falha: o erro derruba a tela toda.
- Causa: Não há error.tsx no grupo (app), nem global-error.tsx, nem not-found.tsx. ConfirmarAcao chama a action dentro de uma transição sem try/catch e não mostra o motivo.
- Impacto: A pessoa acha que o sistema saiu do ar e perde o que estava fazendo. Quem opera a loja não entende inglês.
- Correção: Tela de erro em português, com "Tentar de novo" e o código do erro para a TI. Dentro do portal o menu continua de pé, e endereço que não existe tem página própria.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**INI-34** · Média · `src/components/layout/sino-pendencias.tsx`:26

- Problema: O sino não sabe dizer que falhou. Se a primeira consulta falha, fica no esqueleto de carregamento para sempre e esconde também os avisos. Se há aviso não lido e as pendências falham, mostra "Nenhuma pendência".
- Causa: A falha vira null e nada é gravado no estado. Quando a rota responde 500 com avisos, o corpo traz total 0 e lista vazia, e a tela troca o último número por esse zero. O comentário do código promete manter o último número.
- Impacto: Quem confia no sino acha que está em dia durante uma falha.
- Correção: Avisos e pendências passaram a ser lidos e guardados à parte. Se as pendências falham, os avisos são buscados na hora e aparecem; se os avisos falham, ficam os da última leitura e o painel diz isso (a rota devolve avisos null, e não lista vazia). Login vencido aparece escrito, com o caminho para entrar, e o sino se recupera sozinho depois do login. Navegador que bloqueia o armazenamento não derruba mais o cabeçalho. Com a aba escondida as pendências não são consultadas; só os avisos, de 5 em 5 minutos, para o som continuar tocando. Aviso que não foi marcado como lido volta para a lista com um recado. Manter os últimos números quando a consulta falha e o botão de tentar de novo já existiam no código.
- Teste: testes/componentes/inicio-sino.test.tsx, testes/unidade/inicio-sino-rota.test.ts. Resultado: passou. Status: publicado.

**INI-38** · Média · `src/lib/formatos.ts`:79

- Problema: Depois das 21h, "hoje" vira amanhã em várias telas. No último dia do mês, o mês atual vira o próximo.
- Causa: hojeIso() usa a data em UTC. competenciaAtual() e prioridadePendencia() usam a data local do servidor, que também é UTC na hospedagem.
- Impacto: À noite: ASO que vence hoje aparece vencido; o início de vigência do salário é gravado com a data de amanhã; o lançamento financeiro já abre com a data de amanhã; pendência que vence amanhã sobe para prioridade Alta. Na virada do mês, a folha e os avisos abrem no mês seguinte, vazio.
- Correção: O dia de hoje e o mês atual são calculados no fuso de São Paulo, num lugar só.
- Teste: testes/unidade (datas). Resultado: passou. Status: publicado.

**INI-39** · Média · `src/lib/relatorios/csv.ts`:24

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/operacoes-relatorios.test.ts`. Resultado: passou. Status: publicado.

**EXT-inicio-2** · Baixa · `src/lib/perguntas/catalogo.ts`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: `testes/unidade/inicio-perguntas.test.ts`. Resultado: passou. Status: publicado.

**EXT-inicio-3** · Baixa · `src/app/(app)/pendencias/page.tsx`

- Correção: ajuste de acesso, de dado pessoal ou de registro. Detalhe na planilha do responsável.
- Teste: coberto pelos testes comuns (`npm test` e `npm run test:banco`). Resultado: passou. Status: publicado.

**INI-43** · Baixa · `src/components/layout/busca-rapida.tsx`:93

- Problema: Fechar a busca com Ctrl+K deixa o texto e os resultados antigos. Ao abrir de novo, aparecem de cara. A consulta em andamento também não é cancelada.
- Causa: O atalho só alterna a janela. Os outros caminhos de fechar usam fechar(), que limpa tudo.
- Impacto: A pessoa abre a busca e dá Enter num resultado antigo.
- Correção: O atalho Ctrl+K fecha a busca pelo mesmo caminho dos outros: limpa texto, resultados e erro e cancela a consulta em andamento. A consulta também é cancelada se a busca sai da tela.
- Teste: `testes/componentes/inicio-busca-rapida.test.tsx`. Resultado: passou. Status: publicado.

**INI-46** · Baixa · `src/components/layout/sino-pendencias.tsx`:207

- Problema: Com avisos e pendências ao mesmo tempo, o painel do sino passa da altura de um celular pequeno. O link para ver todas fica cortado.
- Causa: Cada lista tem altura máxima própria, mas o painel inteiro não tem.
- Impacto: Em tela de 640 px, o rodapé do painel não aparece.
- Correção: O painel do sino tem altura máxima igual ao espaço disponível na tela (até 42rem) e uma rolagem só, com avisos e pendências dentro. O caminho para a central fica fora da rolagem.
- Teste: `testes/componentes/inicio-sino.test.tsx`. Resultado: passou. Status: publicado.

### Banco de dados

**BD-01** · Média · `supabase/migrations/0003_security_hardening.sql`:55

- Problema: As migrações não recriam as regras de acesso que valem na produção. Um banco montado do zero fica com 32 políticas e 7 funções antigas, sem nenhum erro na aplicação.
- Causa: A 0003 diz que as políticas da 0002 foram recriadas com private.* e que as funções public.* foram removidas ("ver histórico do Supabase"). O arquivo só cria as funções novas. A troca foi feita direto na produção e nunca virou SQL. Depois, a 0062 dividiu as políticas FOR ALL em três e manteve a condição velha.
- Impacto: Hoje não afeta a produção. Num banco novo (homologação ou recuperação de desastre): 1) os seis cargos com poder de administrador não gravam filiais, setores, funcionários, documentos, ASO, folha nem filiais liberadas por usuário, e não leem a folha nem a auditoria; 2) quem foi desativado continua passando nessas regras até o login vencer (SEG-38); 3) quem vê a filial lê comentário, histórico e registro de anexo de chamado de RH; 4) manutenção, compras, marketing e coordenador não leem nem comentam chamados das outras filiais; 5) as 7 funções antigas podem ser chamadas sem login. Além disso, a regra real dessas 17 políticas da produção não está escrita em nenhum arquivo: um teste de permissão feito em banco novo prova outra coisa.
- Correção: Migração 0372: as regras de acesso antigas foram alinhadas; um banco montado só com as migrações fica igual à produção.
- Teste: `testes/banco`. Resultado: passou. Status: publicado.
