# Auditoria do Portal FCT: segunda rodada

Quem retomar em outra sessão começa por aqui. O repositório é público: nada de fornecedor, CNPJ, valor ou nome de pessoa neste arquivo.

**Situação em 23/12/2026:** parte 1 no ar (PR 35, migração 0375 aplicada). A parte 2 segue na branch `fix/auditoria2-etapa2`. Nenhum recurso da empresa foi ligado, nenhuma regra financeira ou trabalhista mudou e nenhum dado real foi alterado.

## Atividades

| # | Atividade | Situação |
|---|---|---|
| 2 | Por que a conciliação ficou sem retorno do banco | Causa identificada; dependência externa |
| 2 | Tela de saúde das integrações, registro das rodadas e incidentes | Testada |
| 2 | Aviso por e-mail dos incidentes | Aguardando decisão empresarial |
| 4 | Aviso do DDA abre a mesma lista que contou | Testada |
| 4 | Demais avisos da Central de Pendências | Testada, com uma exceção (abaixo) |
| 4 | Cartões e atalhos das outras telas | Não iniciada |
| 5 | Fechamento do ponto: quais filiais entram e por quê | Testada |
| 5 | Falta de quem tem escala e não usa o ponto | Aguardando decisão empresarial (RH) |
| 1 | Testes de regressão do que já estava certo | Testada para avisos, ASO, chamados, sangrias, comprovantes e ajustes |
| 3 | Data e fonte dos dados em todos os painéis | Não iniciada |
| 6 | Espelho de mês fechado: revisão e prévia do impacto | Não iniciada |
| 7 | Retiradas × conferência de caixa | Não iniciada |
| 8 | DRE: proteção do que foi digitado | Não iniciada |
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

## Decisões da empresa

| Quem | Decisão |
|---|---|
| RH | Quem tem escala ou jornada e ainda não usa o ponto: tirar a escala, ou deixar a pessoa fora do fechamento? Decidir antes de fechar novembro. |
| TI | Mandar também e-mail quando uma integração parar? Hoje o aviso é só dentro do portal. |

## Implantação da parte 1

1. Aplicar a migração `0375_saude_integracoes.sql`. Ela só cria uma tabela e duas funções; não muda dado nem regra que já existe.
2. Publicar o código.
3. Conferir: abrir a tela de saúde, esperar a rodada seguinte do vigia e ver os incidentes na Central.

**Voltar atrás:** republicar a versão anterior. A tabela e as funções podem ficar; se for para tirar, o comando está no começo da migração.

**Riscos:** nos primeiros dias, robô que ainda não rodou aparece como "situação desconhecida". O agendamento do caixa do Omie no banco de produção é diferente do que está na migração 0129; a tela usa o de produção.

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

## Próximos passos, em ordem

1. Cartões e atalhos das outras telas (item 4). Já localizados: `conciliacao/[id]`, `conciliacao/robos`, `filiais/[id]`, comparativos do painel, `perguntas/catalogo.ts` e `nav.ts`.
2. Retiradas × conferência de caixa (7), DRE (8) e espelho de mês fechado (6), sem ligar nenhum recurso.
3. Data e fonte dos dados (3), aproveitando a tela de saúde.
4. Desempenho (9), com medida antes e depois.
5. Recursos, página inicial, filial 360° e visual (10 a 13).
6. Integridade e regressão completa (14 e 15).
