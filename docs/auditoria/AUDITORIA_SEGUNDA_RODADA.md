# Auditoria do Portal FCT: segunda rodada

Quem retomar em outra sessão começa por aqui. O repositório é público: nada de fornecedor, CNPJ, valor ou nome de pessoa neste arquivo.

**Situação em 23/12/2026:** parte 1 no ar (PR 35, migração 0375 aplicada). Parte 2 no ar desde as 12h22 (PR 36, migrações 0376 e 0377 aplicadas; os valores da DRE conferidos iguais antes e depois). A parte 3 segue na branch `fix/auditoria2-etapa3`. Nenhum recurso da empresa foi ligado, nenhuma regra financeira ou trabalhista mudou e nenhum dado real foi alterado.

## Atividades

| # | Atividade | Situação |
|---|---|---|
| 2 | Por que a conciliação ficou sem retorno do banco | Causa identificada; dependência externa |
| 2 | Tela de saúde das integrações, registro das rodadas e incidentes | Testada |
| 2 | Aviso por e-mail dos incidentes | Aguardando decisão empresarial |
| 4 | Aviso do DDA abre a mesma lista que contou | Testada |
| 4 | Demais avisos da Central de Pendências | Testada, com uma exceção (abaixo) |
| 4 | Cartões e atalhos das outras telas | Testada; restam as telas listadas na parte 2 |
| 5 | Fechamento do ponto: quais filiais entram e por quê | Testada |
| 5 | Falta de quem tem escala e não usa o ponto | Aguardando decisão empresarial (RH) |
| 1 | Testes de regressão do que já estava certo | Testada para avisos, ASO, chamados, sangrias, comprovantes e ajustes |
| 3 | Data e fonte dos dados em todos os painéis | Não iniciada |
| 6 | Espelho de mês fechado: revisão, versões reabertas e prévia do impacto | Testada; ligar é decisão do RH |
| 7 | Retiradas × conferência de caixa | Testada; restringir a conferência é decisão do Financeiro |
| 8 | DRE: digitado × Trier, histórico e volta ao automático | Testada; a prioridade é decisão do Financeiro |
| 9 | Desempenho | Não iniciada |
| 10 | Central de recursos | Não iniciada |
| 11, 12, 13 | Página inicial, filial 360° e visual | Não iniciada |
| 14 | Rotina de integridade entre módulos | Não iniciada |
| 15 | Regressão dos 15 módulos | Não iniciada |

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
- **Falta conferir:** tabela por empresa e abas de `/conciliacao`, outros cartões da filial, compras e agenda, comprovantes, sangrias, micromarketing, coordenação e os cartões de SLA do painel.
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

## Decisões da empresa

| Quem | Decisão |
|---|---|
| RH | Quem tem escala ou jornada e ainda não usa o ponto: tirar a escala, ou deixar a pessoa fora do fechamento? Decidir antes de fechar novembro. |
| RH | Ligar "Espelho de mês fechado fica como estava"? Melhor decidir antes do primeiro fechamento; a prévia fica em Ponto → Fechamento. |
| Financeiro | Restringir a conferência das retiradas quando há um banco escolhido? |
| Financeiro e contador | O digitado na DRE deve valer mais que o Trier? A aba "Digitado × Trier" mostra os casos. |
| TI | Mandar também e-mail quando uma integração parar? Hoje o aviso é só dentro do portal. |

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

## Próximos passos, em ordem

1. Cartões que faltam conferir (lista na parte 2, item 5).
2. Data e fonte dos dados (3), aproveitando a tela de saúde.
3. Desempenho (9), com medida antes e depois.
4. Recursos, página inicial, filial 360° e visual (10 a 13).
5. Integridade e regressão completa (14 e 15).
