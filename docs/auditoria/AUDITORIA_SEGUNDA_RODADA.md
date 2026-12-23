# Auditoria do Portal FCT: segunda rodada

Quem retomar em outra sessão começa por aqui. O repositório é público: nada de fornecedor, CNPJ, valor ou nome de pessoa neste arquivo.

**Situação em 23/12/2026:** parte 1 no ar (PR 35, migração 0375 aplicada). Parte 2 no ar desde as 12h22 (PR 36, migrações 0376 e 0377 aplicadas; os valores da DRE conferidos iguais antes e depois). Parte 3 no ar desde as 12h59 (PR 37, migração 0378 aplicada; as 234 contas veem as mesmas quebras de antes, conferido uma a uma). Parte 4 no ar desde as 13h55 (PR 38, migração 0379 aplicada; as 240 contas leem o mesmo de antes, conferido uma a uma). Nenhum recurso da empresa foi ligado, nenhuma regra financeira ou trabalhista mudou e nenhum dado real foi alterado. Parte 5 no ar desde as 17h25 (PR 39, migrações 0382 e 0383 aplicadas).

## Atividades

| # | Atividade | Situação |
|---|---|---|
| 2 | Por que a conciliação ficou sem retorno do banco | Causa identificada; dependência externa |
| 2 | Tela de saúde das integrações, registro das rodadas e incidentes | Testada |
| 2 | Aviso por e-mail dos incidentes | Aguardando decisão empresarial |
| 4 | Aviso do DDA abre a mesma lista que contou | Testada |
| 4 | Demais avisos da Central de Pendências | Testada, com uma exceção (abaixo) |
| 4 | Cartões e atalhos das outras telas | Testada |
| 5 | Fechamento do ponto: quais filiais entram e por quê | Testada |
| 5 | Falta de quem tem escala e não usa o ponto | Aguardando decisão empresarial (RH) |
| 1 | Testes de regressão do que já estava certo | Testada para avisos, ASO, chamados, sangrias, comprovantes e ajustes |
| 3 | Data e fonte dos dados | Testada em 13 telas; faltam as que não dependem de robô |
| 6 | Espelho de mês fechado: revisão, versões reabertas e prévia do impacto | Testada; ligar é decisão do RH |
| 7 | Retiradas × conferência de caixa | Testada; restringir a conferência é decisão do Financeiro |
| 8 | DRE: digitado × Trier, histórico e volta ao automático | Testada; a prioridade é decisão do Financeiro |
| 9 | Desempenho | Testada para quebras de caixa, Omie, Regras, ponto, escalas e tabelas compridas; falta medir no ar |
| 10 | Central de recursos | Testada; ligar cada recurso é decisão da empresa |
| 11 | Página inicial por cargo, favoritos e últimos acessos | Testada |
| 12 | Filial 360° | Testada; contratos e internet/telefonia são decisão da empresa |
| 13 | Visual das demais telas | Testada |
| 14 | Conferência dos dados entre módulos e testes de número igual | Testada |
| 15 | Regressão dos 15 módulos | Testada; faltam roteiro automático no navegador, carga e acessibilidade por ferramenta |

## Parte 1

### 1. Conciliação sem retorno do banco

- **Problema:** a rodada automática terminava com "não há retorno recente do banco".
- **Causa:** externa. O programa do banco, no computador que recebe os retornos, parou de baixar os arquivos. O portal, o robô do Trier, a conciliação e o envio ao Omie rodaram; não havia arquivo novo para cruzar.
- **Falta:** o responsável digitar as senhas do programa do banco e o banco liberar o acesso da outra empresa. Até lá, o DDA sobe à mão.

### 2. Saúde das integrações

- **Problema:** a parada só era percebida quando alguém abria a conciliação. Cinco robôs não registravam as rodadas: conciliação, envio ao Omie, caixas, notas de compra e avisos de quebra.
- **Solução:** tela Administração → Saúde das integrações (administrador e TI), com nove estados, motivo, o que fazer, próxima rodada, histórico e responsável. Os 15 robôs registram toda rodada.
- **Regra principal:** terminar sem erro não basta. Onde dá para medir, o robô só aparece funcionando se o dado foi gravado. Sem informação, a situação é "desconhecida".
- **Retorno do banco:** conta dias úteis inteiros, sem fim de semana e feriado nacional. Um dia é espera; dois viram problema.
- **Incidentes:** um vigia confere a cada 30 minutos, das 7h às 20h30, só lendo o que já está gravado. O mesmo problema fica num registro só, com abertura, atualização, fim e duração.
- **Quem é avisado:** administrador e TI, na Central de Pendências; o Financeiro, só do que é dele. Os incidentes de Compras e Comercial ainda aparecem só para administrador e TI.
- **Envio ao Omie:** a rodada passa a guardar o motivo das contas seguradas.
- **Limite:** o agente do banco só fala com o portal quando chega arquivo. Do portal não dá para separar computador desligado de falha no programa do banco, e a tela diz isso.
- **Limite:** parte dos robôs ainda não informa quantos registros leu; a tela mostra "Este robô não informa".
- **Arquivos:** `src/lib/integracoes/{agenda,saude}.ts`, `src/lib/data/saude-integracoes.ts`, `src/lib/robos/*`, `src/app/(app)/configuracoes/saude`, `src/app/api/cron/*`, `vercel.json`, `src/lib/data/pendencias.ts`, migração 0375.
- **Testes:** `saude-integracoes` (regras e banco), `robos-registro`, `avisos-e-listas`.

### 3. Aviso que abria outra lista

- **Problema:** o aviso "vencem em até 3 dias" abria todas as pendências, só ordenadas.
- **Causa:** o endereço levava a ordenação e não o filtro. As datas guardadas no navegador também podiam mudar a lista.
- **Solução:** o aviso e a lista usam o mesmo critério e o mesmo gerador de endereço, no dia de São Paulo. O mesmo foi feito com os outros avisos da Central. O filtro continua ao trocar de página e ao voltar.
- **Exceção:** o aviso de sangrias do televendas conta só as da equipe, e a lista mostra todas as que a pessoa pode ver.
- **Arquivos:** `src/lib/conciliacao/pendencias-link.ts`, `src/lib/caixa/situacoes.ts`, `src/lib/data/{pendencias,diferenca-caixa,coordenacao,ponto}.ts` e as telas.

### 4. Fechamento do ponto

- **Problema:** a Central contava 4 filiais a fechar e a tela, 52.
- **Regra documentada:** entra no fechamento a filial em que alguém marcou ponto no mês, ou que já foi fechada. A tela contava toda filial com funcionário.
- **Saldo negativo:** quase todo vem de poucas pessoas com escala ou jornada cadastrada que não marcam ponto. Cada dia previsto conta como falta.
- **Solução:** a tela mostra cada filial com a situação e o motivo, filtros por situação, a conta só das que entram e o saldo das outras separado. Antes de fechar, avisa quando o fechamento lançaria falta de quem não marcou nada.
- **Não mudou:** cálculo, marcações, jornadas e banco de horas.
- **Arquivos:** `src/lib/ponto/fechamento.ts`, `src/app/(app)/ponto/fechamento/*`.

## Parte 2

### 5. Cartões e atalhos das outras telas

- **Problema:** em várias telas o número do cartão e a lista que ele abre usavam critérios diferentes, ou o atalho levava um filtro que a lista não conhecia.
- **Solução:** um critério só para contar e listar, e um gerador de endereço por módulo. Corrigidos: DDA (filial e novas do mês), quebras de caixa (inclusive as em aberto), prazo vencido da Central, funcionários por situação, chamados por loja e período, alvarás em dia, painel e equipe do ponto. Duas contagens que podiam parar em 1.000 linhas agora leem tudo.
- **Falta conferir:** os cartões de SLA do painel. O restante foi conferido na parte 3.
- **Arquivos:** `src/lib/conciliacao/pendencias-link.ts`, `src/lib/caixa/situacoes.ts`, `src/lib/data/*` e as telas. **Testes:** `cartoes-e-listas`.

### 6. Retiradas × conferência de caixa

- **Problema:** com um banco escolhido, a tela comparava as retiradas da loja inteira com os depósitos de um banco só, e a diferença parecia falta de dinheiro.
- **Solução:** a diferença é sempre com todos os bancos. O depósito do banco escolhido aparece à parte, com o nome dele. Um quadro mostra o que olhar antes de tratar a diferença como falta: depósito fora do período, de outros dias e ainda não conferido no extrato, já contando fim de semana e feriado.
- **Não mudou:** o que a conferência grava. O recurso que restringe a conferência continua desligado.
- **Arquivos:** `src/lib/financeiro/retiradas.ts`, `src/lib/data/retiradas.ts`, `src/app/(app)/financeiro/retiradas`. **Testes:** `financeiro-b`, `recursos`.

### 7. DRE: digitado × Trier

- **Problema:** o robô trocava o valor digitado e o número antigo só existia na auditoria. Quando o digitado era mantido, o número do Trier se perdia e o total da rodada contava valor que não entrou.
- **Solução:** a 0376 guarda o último número do Trier de cada filial, mês e conta. A aba "Digitado × Trier" mostra o que vale, a origem, o número do Trier com a hora, a diferença, quem mexeu, quando e por quê. Dá para voltar ao número do Trier, com motivo. Lançar à mão ganhou o campo de motivo, opcional.
- **Não mudou:** quem vale mais. O recurso continua desligado, e o ajuste que faltava nele está feito.
- **Limite:** números lidos antes da 0376 aparecem sem a hora da leitura. Valor digitado para a empresa inteira, sem filial, não é comparado.
- **Arquivos:** migração 0376, `src/lib/data/dre-trier.ts`, `src/app/(app)/financeiro/dre`. **Testes:** `dre-digitado-trier`, `financeiro-a-dre`.

### 8. Espelho de mês fechado

- **Revisão:** espelho, folha para assinatura, relatórios e tela da filial usam a mesma cópia do fechamento quando o recurso está ligado. Reabrir já exigia administrador e motivo, e fechar de novo não duplica o saldo.
- **Problema:** reabrir apagava o saldo lançado e a cópia do espelho. Não dava para saber o que constava antes.
- **Solução:** a 0377 guarda cada fechamento reaberto, com saldo e espelho de cada pessoa, quem fechou, quem reabriu e o motivo. Só administrador e RH leem. A tela de fechamento mostra as versões, marca o mês fechado sem cópia e tem a prévia: pessoa por pessoa, o saldo do fechamento e o de hoje.
- **Não mudou:** cálculo, marcações e banco de horas. O recurso continua desligado. Em 23/12/2026 a produção não tinha nenhum mês fechado: não há histórico a recuperar.
- **Arquivos:** migração 0377, `src/lib/data/ponto-fechados.ts`, `src/lib/ponto/espelho-guardado.ts`, `src/app/(app)/ponto/{fechamento,espelho}`. **Testes:** `ponto-fechamento` (regras, tela e banco).

### 9. Saúde das integrações: robô que falha sempre

- **Problema:** um robô com falha em todas as rodadas não virava aviso se o vigia o encontrasse no meio de uma.
- **Solução:** três falhas seguidas contam como problema, mesmo com uma rodada em andamento.

### 10. Envio ignorado logo depois de uma recusa

- **Problema:** em todos os formulários, a trava contra clique duplo só era liberada um instante depois de a resposta aparecer. Um novo envio nesse intervalo era ignorado sem aviso. Apareceu como teste que falhava às vezes.
- **Solução:** a trava muda junto com a tela. **Arquivo:** `src/components/form/formulario.tsx`. **Teste:** `formulario-reenvio`, que falhava antes da correção.

## Parte 3

### 11. Cartões que faltavam

- **Problema:** em `/conciliacao`, "Bateram" e "Desconto no vencimento" contam tudo, mas a aba que abrem mostra só o que ainda não foi ao Omie: milhares no cartão, poucas linhas na lista. Além disso, a soma dos descontos parava em 1.000 linhas, e falha ao ler descontos, boletos fora do padrão ou checklists virava zero.
- **Solução:** o cartão diz quantas já foram enviadas e quanto desconto falta enviar; a aba vazia aponta para "Enviados ao Omie"; a leitura vai até o fim e a falha aparece. Na lista de contas entrou um desempate, para a mesma conta não cair em duas páginas. Em Regras, "Pendências em aberto" passou a contar como a lista de pendências.
- **Conferidos sem diferença:** tabela por empresa, outros cartões da filial, compras e agenda, comprovantes, sangrias, micromarketing e coordenação.
- **Arquivos:** `src/lib/data/conciliacao.ts`, `src/lib/data/coordenacao.ts`, telas de `/conciliacao`. **Testes:** `desempenho-telas`.

### 12. Lentidão

- **Quebras de caixa (a maior causa):** a regra de quem pode ler rodava duas funções para cada linha da tabela, e o aviso de pendências faz essa conta em toda tela. Agora o banco pergunta uma vez quem é a pessoa e quais são as lojas dela. Um teste compara a regra nova com a antiga em mais de 50 contas (17 perfis, com e sem loja, loja extra, regional, ficha e conta desativada): as linhas são as mesmas.
- **Omie:** a tela lia envio por envio, em até 20 leituras seguidas, e deixava os mais antigos de fora sem avisar. Agora o banco soma por lote e a tela mostra 50 por página, com todos.
- **Regras automáticas:** sem nenhuma regra cadastrada, a tela lia todas as pendências e as contas delas. Agora só conta. Com regras, lê em paralelo, no máximo quatro por vez. O mesmo na GI.

| Medida (banco de produção, só leitura) | Antes | Depois |
|---|---|---|
| Contagem das quebras para um gerente | 1.148 ms | 11 ms |
| Ler as quebras com cada uma das 234 contas, uma depois da outra | 191 s | 3,6 s |
| Envios ao Omie | até 20 leituras seguidas, cerca de 136 ms cada | 1 leitura, 135 ms |
| Regras automáticas sem regra | 11 páginas de pendências e as contas delas | 2 leituras |

O tempo das telas no navegador só dá para comparar depois de publicar.

- **Ainda lentas, para uma próxima parte:** `fin_resumo_unidades`, `dashboard_filiais`, `vendas_serie`, lista de contas da conciliação e as tabelas compridas sem página (arquivos do DDA, folha da equipe, fornecedores, lançamentos, categorias, Click e orçamento).
- **Arquivos:** migração 0378, `src/lib/conciliacao/omie-envio.ts`, `src/lib/conciliacao/regras.ts` e o par da GI. **Testes:** `desempenho-e-data` (banco) e `desempenho-telas`.

### 13. De quando são os dados

- **Problema:** com um robô parado, a tela mostrava o número antigo como se fosse de agora.
- **Solução:** uma faixa única (`DadosAtualizados`) diz a fonte e a hora: discreta quando está em dia, destacada quando passou do prazo do robô ou há incidente aberto. Se a consulta falhar, ela diz que não conseguiu consultar. Está em painel de vendas, CRM, indicadores, diferença de caixa, retiradas, caixa, fluxo de caixa, pedidos, notas, DDA e pendências do DDA. No painel geral, "Atualizado às" virou "Consultado às", porque era a hora da abertura da tela.
- **Quem vê:** qualquer conta ativa lê só a data e se há parada. O motivo do incidente continua restrito.
- **Arquivos:** `src/lib/integracoes/frescor.ts`, `src/lib/data/atualizacao.ts`, `src/components/layout/dados-atualizados.tsx`. **Testes:** `data-dos-dados`, `desempenho-e-data`.

## Parte 4

### 14. Ponto e escalas mais rápidos

- **Problema:** a regra de quem pode ler o ponto e as escalas rodava uma função para cada linha. Com 1.507 marcações, só contar levava 2,7 s para um gerente e 1,2 s para um coordenador, e o tempo cresce todo dia.
- **Solução:** o banco pergunta uma vez quais filiais e funcionários a pessoa enxerga. Mudam 13 regras de leitura e a lista de filiais visíveis, que outras 22 regras já usavam. Nenhuma regra de gravação mudou.
- **Mesmo acesso:** um teste compara 69 contas fictícias (20 perfis, com e sem loja, filial extra, regional, equipe em outra loja e conta desativada) em 8 tabelas: as linhas são as mesmas. As outras tabelas (vínculos, banco de horas, espelho e simulações) usam as mesmas listas, conferidas filial por filial e funcionário por funcionário.

| Contar 1.525 folgas (banco local; as contas veem as mesmas linhas antes e depois) | Antes | Depois |
|---|---|---|
| Administrador | 728 ms | 5 ms |
| Coordenador | 2.656 ms | 27 ms |
| Gerente | 9.464 ms | 34 ms |

Em produção (só leitura), contando a tabela inteira:

| Medida | Antes | Depois |
|---|---|---|
| Marcações, gerente | 2.699 ms | 2 ms |
| Marcações, coordenador | 1.198 ms | 2 ms |
| Colaboradores das escalas, gerente | 501 ms | 1 ms |
| Programação de folgas, gerente | 276 ms | 240 ms |

- **Resto da programação de folgas:** a função refazia as perguntas para cada funcionário. A migração 0382 corrigiu, com a mesma resposta; no ar em 23/12/2026.
- **Não mudaram:** `fin_resumo_unidades`, `dashboard_filiais`, `vendas_serie`, `vendas_filiais` e `fin_dre`. Medidas em produção, hoje respondem entre 12 e 240 ms; a média alta era de antes.
- **Arquivos:** migração 0379. **Testes:** `ponto-mais-rapido` (banco).

### 15. Tabelas compridas

- **Solução:** arquivos do DDA e fornecedores trazem 50 por página, e a folha da equipe, 100 pessoas. Filtro e busca continuam ao trocar de página, o total é o de verdade e o total de cada filial conta quem está em outra página. O mesmo código foi feito para a GI, que segue desligada.
- **Ficaram inteiras, de propósito:** lançamentos da folha, categorias, orçamento e indicadores do Click. São grades de edição ou têm poucas linhas, e dividir atrapalharia quem digita.
- **Testes:** `listas-compridas`, `folha-equipe-paginas`.

### 16. Data dos dados na DRE e no painel geral

- **Solução:** a DRE diz de quando são as vendas fechadas do Trier; o painel geral diz de quando são venda, caixa e conciliação, só para quem abre essas telas.
- **Achado no caminho:** a DRE caía com erro se uma importação tivesse sido gravada sem nenhum mês. Agora essa importação é ignorada.

### 17. Cartões de prazo de atendimento

- **Problema:** no painel geral, "Chamados abertos" e "1ª resposta no prazo" contavam o mês, mas abriam os últimos 30 dias.
- **Solução:** abrem os indicadores do mesmo mês, com o mesmo número, e "estourados agora" abre exatamente esses chamados. A tela de indicadores passava da largura do celular (527 px em 360); corrigido.
- **Testes:** `listas-compridas`, `cartoes-e-listas`.

## Parte 5

### 18. Central de recursos

- **Problema:** a tela só ligava ou desligava para todos. Não dizia quem é afetado, do que depende nem como voltar atrás, e o histórico ficava só na Auditoria.
- **Solução:** cada recurso mostra como é hoje, o que muda, quem sente, onde vale, do que depende, como voltar atrás, a última alteração e o histórico. A mudança passa por uma janela com a situação nova. Regra financeira ou trabalhista só muda com quem aprovou e o motivo. Se outra pessoa mudou o recurso enquanto a tela estava aberta, a gravação é recusada.
- **Teste por filial:** disponível para o leitor de digital e para os anexos, em que a regra pertence à filial. Espelho, retiradas e DRE continuam valendo para todas: ligar só em parte daria totais que não batem. Ativação por empresa e por perfil não foi feita pelo mesmo motivo.
- **Arquivos:** `src/lib/recursos.ts`, `src/lib/data/recursos.ts`, `src/app/(app)/configuracoes/recursos/`, `src/app/(app)/ponto/relogio/page.tsx`, migração 0383.
- **Risco:** baixo. Sem filial em teste, a regra responde como antes.
- **Voltar atrás:** desligar o recurso na tela. Para desfazer a migração, recriar a função e as duas regras das migrações anteriores; os dados não mudam.

### 19. Página inicial por cargo

- **Problema:** um banner grande e cartões com a lista de módulos ocupavam a tela; o que a pessoa precisava fazer ficava em outro lugar.
- **Solução:** saudação em duas linhas, as seis pendências mais urgentes, ações rápidas, favoritos, últimos acessos e os números do mês do cargo, com a data dos dados. Administrador vê também as atividades recentes e os recursos à espera de decisão. Os módulos viraram uma lista compacta.
- **Sem consulta repetida:** as pendências são lidas uma vez para as três partes que as usam, e só os números daquele cargo são consultados. Cartões e ações são os mesmos do Painel geral.
- **Favoritos:** estrela ao lado do nome da tela, no topo. Aparecem no menu, na página inicial e no Ctrl+K. Ficam no navegador, separados por login: não acompanham a pessoa em outro computador. Tela sem permissão não aparece.
- **Arquivos:** `src/app/(app)/portal/`, `src/lib/{inicio,acoes-rapidas,minhas-telas}.ts`, `src/components/layout/{app-shell,busca-rapida}.tsx`, `src/components/layout/usar-atalhos.ts`, `src/app/(app)/dashboard/`.
- **Risco:** baixo; não muda permissão nem dado.
- **Voltar atrás:** reverter o PR da parte 5.

## Parte 6

### 20. Filial 360°

**Problema.** A ficha da filial já tinha abas, mas faltavam ponto, vendas, manutenção, auditorias e histórico. Cada aba lia os dados de todas. O gerente que abria a filial de outra pessoa via "0 funcionários", como se a loja estivesse vazia.

**Solução.** A mesma tela (`/filiais/[id]`), sem cadastro novo e sem migração:

- **Visão geral:** uma faixa de números no lugar dos oito cartões e a lista "Precisa de atenção", do mais grave para o menos grave. Cada item abre onde se resolve. Consulta que falhou aparece como "—" e no aviso do topo, nunca como zero ou "nada pendente".
- **Abas novas:** Ponto, Vendas, Manutenção, Auditorias e Histórico. Usam as mesmas funções e regras das telas de origem e têm o atalho para elas.
- **Leitura:** cada aba consulta só o que mostra. A visão geral continua lendo todas as partes dela.
- **Permissão:** cada aba segue o menu e os bloqueios da pessoa. Pelo endereço, aba de módulo sem acesso volta para a visão geral. A RLS não mudou.
- **Filial que a pessoa não acompanha:** gerente e coordenador veem só o cadastro e os alvarás, com a explicação.
- **Ajustes de ponto:** o número segue a tela de ajustes, sem os pedidos da própria pessoa.
- **Celular:** a barra de abas rola até a aba aberta.

**Onde ficou cada item pedido.** Cadastro e responsáveis: Visão geral. Colaboradores: Pessoas. Metas: Vendas. Equipamentos e chamados: TI e chamados. Alvarás e documentos da loja: Alvarás. Pendências: "Precisa de atenção".

**Não existe no portal:** cadastro de contratos e de internet/telefonia. Nada foi inventado; ver Decisões da empresa.

**Arquivos.** `src/app/(app)/filiais/[id]/page.tsx` e `_abas/`, `src/lib/data/ficha-filial.ts`, `src/lib/data/ficha-filial-abas.ts`, `src/lib/filiais/atencao.ts`, `testes/unidade/filial-360.test.ts`.

**Riscos.** A visão geral faz duas contagens a mais (ajustes de ponto e checklists da coordenação). O tempo em produção ainda não foi medido.

## Parte 7

### 21. Visual das demais telas

- **Problema:** cada módulo tinha as suas abas, filtros e avisos. O nome do módulo aparecia duas vezes, o painel geral abria com um banner grande, zero e contagem neutra vinham coloridos, e o Fluxo de caixa usava blocos de cor cheia. No celular (390 px), Financeiro e Vendas passavam da largura da tela em 74 e 191 px.
- **Solução:** as mudanças foram feitas nos componentes comuns e valem para todas as telas.
  - Abas iguais em todos os módulos; no celular, a aba aberta é trazida para a vista.
  - Topo menor e sem repetir o módulo, em 172 arquivos.
  - Saudação discreta no lugar do banner do painel geral.
  - 57 avisos escritos à mão trocados pelo componente `Aviso`.
  - Cor no número só quando é bom ou ruim, e nunca no zero, nos cartões revistos.
  - Fluxo de caixa, DRE e caixa contábil com cores suaves; VARELA continua vermelho e NAZÁRIO, azul.
  - O campo de mês não corta mais o ano.
- **Arquivos:** `src/lib/estilos.ts`, `src/components/layout/` (`abas`, `page-header`, `painel`, `boas-vindas`, `aviso`, `dados-atualizados`, `aviso-instalar`), `src/app/globals.css` e as telas que os usam.
- **O que não mudou:** nenhum cálculo, consulta, permissão ou texto de regra.
- **Não feito:** as tabelas do Fluxo de caixa mensal e das previsões mantêm as cores da planilha do Financeiro; coluna configurável e filtro salvo não foram criados.
- **Risco:** visual apenas. Quem procurava um botão pela cor preta pode estranhar no começo.

## Parte 8

### 22. Conferência dos dados

- **Problema:** número diferente entre telas, cadastro pela metade e registro repetido só apareciam por acaso.
- **Solução:** Administração → Conferência dos dados (só administrador). São 20 conferências em seis grupos: números iguais, processamento pela metade, repetidos, cadastro que não fecha, registro sem ligação e filial sem configuração. Cada uma diz o que comparou, até dez exemplos e o que fazer.
- **Quando:** todo dia às 7h15 ou em "Conferir agora". O robô aparece em Saúde das integrações.
- **Só lê:** a única gravação é o retrato, guardado por 120 dias. Um teste confere que nenhuma outra tabela muda. Os exemplos trazem filial, matrícula e data, sem nome, CPF ou valor.
- **Falha não é zero:** conta que não pôde ser feita aparece como "não conferida", e a Central não fica em dia.
- **Central de Pendências:** só o que é grave vira aviso (número que não bate e login de quem saiu).
- **Dado desatualizado e importação parada** continuam em Saúde das integrações, para não ter duas telas dizendo a mesma coisa.

### 23. O mesmo número em telas diferentes

- Testes no banco: vendas por filial, por dia, por mês e o que veio do Trier; DRE, orçamento, resumo por filial e lançamentos; espelho fechado × banco de horas. Os outros pares pedidos já tinham teste (Central, chamados, DDA, ASO, sangrias, comprovantes, inventário e fechamento do ponto).
- **Diferença legítima:** o total dos vendedores é menor que o das lojas exatamente pelo e-commerce feito pela equipe de televendas, que não conta para a meta dela. Conferido em produção.
- **Arquivos:** migração 0384, `src/lib/conferencia/regras.ts`, `src/lib/data/conferencia.ts`, `cron/conferencia-dados`. **Testes:** `conferencia-dados` e `numeros-iguais` (banco), `conferencia` e `pendencias`.

## Decisões da empresa

| Quem | Decisão |
|---|---|
| RH | Quem tem escala ou jornada e ainda não usa o ponto: tirar a escala, ou deixar a pessoa fora do fechamento? Decidir antes de fechar novembro. |
| RH | Ligar "Espelho de mês fechado fica como estava"? Melhor decidir antes do primeiro fechamento; a prévia fica em Ponto → Fechamento. |
| Financeiro | Restringir a conferência das retiradas quando há um banco escolhido? |
| Financeiro e contador | O digitado na DRE deve valer mais que o Trier? A aba "Digitado × Trier" mostra os casos. |
| TI | Mandar também e-mail quando uma integração parar? Hoje o aviso é só dentro do portal. |
| Diretoria e TI | Criar o cadastro de contratos da filial (aluguel, serviços) e o de internet/telefonia? Falta definir quem preenche, quais campos e quem vê. |

## Implantação da parte 1

1. Aplicar a migração `0375_saude_integracoes.sql`. Ela só cria uma tabela e duas funções; não muda dado nem regra que já existe.
2. Publicar o código.
3. Conferir: abrir a tela de saúde, esperar a rodada seguinte do vigia e ver os incidentes na Central.

**Voltar atrás:** republicar a versão anterior. A tabela e as funções podem ficar; se for para tirar, o comando está no começo da migração.

**Riscos:** nos primeiros dias, robô que ainda não rodou aparece como "situação desconhecida". O agendamento do caixa do Omie no banco de produção é diferente do que está na migração 0129; a tela usa o de produção.

## Implantação da parte 2

1. Aplicar a `0376_dre_origem_e_historico.sql` e a `0377_ponto_versoes_do_fechamento.sql`. Elas criam três tabelas, copiam os números do Trier que já estão na DRE e recriam as funções do robô da DRE e de reabrir o mês. Não apagam nem mudam valor.
2. Publicar o código. As migrações funcionam com o código antigo; o contrário não: sem elas, a aba nova da DRE e o fechamento do ponto dão erro.
3. Conferir: DRE → Digitado × Trier, Ponto → Fechamento, Retiradas com um banco escolhido e a próxima rodada do robô da DRE.

**Voltar atrás:** republicar a versão anterior. As tabelas podem ficar; para desfazer as funções, o caminho está no começo de cada migração.

## Implantação da parte 3

1. Guardar quantas quebras cada conta ativa enxerga hoje.
2. Aplicar a `0378_desempenho_e_data_dos_dados.sql`: troca a regra de leitura das quebras e cria três funções. Não mexe em dado.
3. Repetir a contagem do passo 1. Se uma conta mudar, voltar a regra antiga na hora (está no fim da migração).
4. Publicar o código. A migração funciona com o código antigo; sem ela, a tela do Omie dá erro.
5. Conferir Omie, Regras, DDA e a faixa da data em vendas e financeiro.

**Voltar atrás:** republicar a versão anterior; a regra antiga e os comandos estão na migração.

## Implantação da parte 4

1. Guardar o que cada conta enxerga hoje nas tabelas de ponto e escala e nas que usam a lista de filiais.
2. Aplicar a `0379_ponto_e_escalas_mais_rapidos.sql`. Só troca regras de leitura; não mexe em dado.
3. Repetir a conferência do passo 1. Se uma conta mudar, voltar as regras antigas na hora (estão no fim da migração).
4. Publicar o código, que não depende da migração.
5. Conferir ponto, escalas, arquivos do DDA, fornecedores, folha da equipe, DRE e painel geral.

**Voltar atrás:** republicar a versão anterior; as regras antigas estão na migração.

## Implantação da parte 5

1. Aplicar a 0382 (folgas do ponto mais rápidas) e a 0383 (teste por filial). Nenhuma apaga ou altera dados.
2. Conferir que cada conta continua lendo as mesmas linhas do ponto e que o estado dos recursos não mudou (o do leitor de digital já foi ligado pela empresa em 23/12/2026).
3. Juntar o PR na main e conferir a página inicial, Recursos e os robôs.

**Voltar atrás:** reverter o PR. As duas migrações podem ficar: sem filial em teste, respondem como antes.

**Feito em 23/12/2026.** Nas 240 contas, a lista de funcionários visíveis no ponto ficou idêntica antes e depois da 0382, e a leitura de todas caiu de 33,2 s para 0,5 s. O estado dos recursos não mudou: o do leitor de digital segue ligado para todas as filiais e os outros, desligados.

## Implantação da parte 6

Sem migração: só o código. Para desfazer, reverter o PR; nenhum dado é alterado.

**Feito em 23/12/2026.** PR 40 na main às 17h51.

## Implantação da parte 7

1. Publicar o código. Não há migração.
2. Conferir versão, erros e o painel geral.

Reversão: voltar à publicação anterior na Vercel. O banco não muda.

**Feito em 23/12/2026.** PR 41 na main às 18h29. O log mostra "Bad uncompressed size" em Compras → Importar: é um aviso do leitor de planilhas, já existia e não impede a importação (conferido no banco).

## Implantação da parte 8

Ver o [relatório final](RELATORIO_FINAL_SEGUNDA_RODADA.md), itens 10 e 11. **Feito em 23/12/2026:** migração 0384 aplicada, PR 42 na main, no ar às 18h56; a primeira conferência rodou sem falha.

## Resultado dos testes

Parte 1, em 23/12/2026, com dados inventados:

| Verificação | Resultado |
|---|---|
| Regras | 1.324 testes passaram |
| Componentes | 149 passaram |
| Banco local, com todas as migrações | 171 passaram |
| TypeScript, ESLint e build de produção | sem erro |
| Tela de saúde e fechamento do ponto em 360 e 1366 px | sem rolagem lateral da página |
| Vigia rodado duas vezes com três falhas simuladas | três incidentes, sem repetir; a Central mostrou o mesmo número |

Parte 2, em 23/12/2026, com dados inventados:

| Verificação | Resultado |
|---|---|
| Regras | 1.345 testes passaram |
| Componentes | 151 passaram |
| Banco local, com todas as migrações | 176 passaram |
| TypeScript, ESLint e build de produção | sem erro |
| DRE, fechamento e retiradas em 360 e 1366 px | sem rolagem lateral da página |
| Na tela: fechar, reabrir, fechar de novo e mudar a jornada | versão anterior guardada; prévia mostrou a diferença de cada pessoa |
| Na tela: voltar um valor digitado ao número do Trier | valor trocado e sem diferença |
| Gerente de teste | não vê as versões reabertas nem abre a DRE |

Parte 3, em 23/12/2026, com dados inventados:

| Verificação | Resultado |
|---|---|
| Regras | 1.362 testes passaram |
| Componentes | 154 passaram |
| Banco local, com todas as migrações | 180 passaram |
| TypeScript, ESLint e build de produção | sem erro |
| 13 telas em 360 e 1366 px | sem erro e sem rolagem lateral da página |
| Omie com 130 lotes | 50 por página, 3 páginas |
| Indicadores do Click | a faixa não foi vista com dados: a base de teste só mostra a tela vazia |

Parte 4, em 23/12/2026, com dados inventados:

| Verificação | Resultado |
|---|---|
| Regras e componentes | 1.529 testes passaram |
| Banco local, com todas as migrações | 185 passaram |
| TypeScript, ESLint e build de produção | sem erro |
| Arquivos, fornecedores, folha da equipe, indicadores de chamados, DRE e painel geral | sem erro; em 360 px, sem rolagem lateral (fornecedores só visto em 1366 px) |

Parte 5, em 23/12/2026, com dados inventados:

| Verificação | Resultado |
|---|---|
| Regras e componentes | 1.543 testes passaram |
| Banco local, com todas as migrações | 188 passaram |
| TypeScript, ESLint e build de produção | sem erro |
| Página inicial | administrador (1366), financeiro (1366), gerente (360), TI (1920), diretoria (768) e RH (1024): sem rolagem lateral |
| Recursos | teste em uma filial gravado e registrado no histórico; Financeiro não abre a tela; 390 e 1366 px |

Parte 6, em 23/12/2026, com dados inventados:

| Verificação | Resultado |
|---|---|
| Regras e componentes | 1.567 testes passaram |
| Banco local, com todas as migrações | 188 passaram |
| TypeScript, ESLint e build de produção | sem erro |
| Abas por papel | administrador, gerente, coordenador e TI: todas as abas abertas pelo endereço; as sem acesso voltam para a visão geral. RH e Financeiro: conferida a lista de abas |
| Gerente de outra filial | vê só o cadastro e os alvarás, com a explicação |
| Larguras | visão geral em 360, 768, 1024, 1280, 1440 e 1920 px; ponto e histórico em 390 px; vendas em 1366 px: sem rolagem lateral |

Parte 7, em 23/12/2026, com dados inventados:

| Verificação | Resultado |
|---|---|
| Regras e componentes | 1.576 testes passaram |
| Banco local, com todas as migrações | 188 passaram |
| TypeScript, ESLint e build de produção | sem erro |
| 144 endereços em 390 e 1366 px, administrador | sem erro e sem rolagem lateral; antes, 2 passavam da largura em 390 px |
| 20 telas principais em 360, 768, 1024, 1280, 1440 e 1920 px | sem erro e sem rolagem lateral |
| 20 telas principais no tema escuro, 1366 px | sem erro |
| Gerente e coordenador, 7 telas em 390 e 1366 px | sem rolagem lateral; Relatórios continua fechado para o coordenador |

Parte 8, em 23/12/2026, com dados inventados:

| Verificação | Resultado |
|---|---|
| Regras e componentes | 1.582 testes passaram |
| Banco local, com todas as migrações | 195 passaram |
| TypeScript, ESLint, build e `npm ci` simulado | sem erro |
| 145 endereços com 24 contas | nenhum erro de servidor; cada conta só abre o que pode |
| Tela nova em 360, 390, 768, 1366 e 1920 px, e o botão "Conferir agora" | sem erro e sem rolagem lateral |

## Próximos passos, em ordem

1. Ver a primeira rodada automática da conferência, às 7h15 de 24/12/2026.
2. Retomar a pendência do programa do banco.
3. Seguir com os pontos da primeira auditoria quando a empresa pedir.
