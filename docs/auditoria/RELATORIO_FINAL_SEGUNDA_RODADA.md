# Relatório final da segunda rodada

23/12/2026. O repositório é público: aqui não entra fornecedor, CNPJ, valor nem nome de pessoa.

## 1. Resumo

A segunda auditoria foi entregue em oito partes, todas no ar. A última, com a conferência dos dados, a regressão e este relatório, entrou às 18h56 de 23/12/2026 (PR 42).

- Nenhuma regra financeira ou trabalhista mudou. Nenhum recurso foi ligado por esta auditoria.
- As migrações não apagam nem corrigem dado dos módulos.
- Quem pode ver o quê foi comparado conta a conta, antes e depois, em cada mudança de regra de leitura.

## 2. Problemas corrigidos

| Pedido | O que mudou | Parte |
|---|---|---|
| Conciliação sem retorno do banco | causa achada: externa, no programa do banco. O portal passou a avisar | 1 |
| Saúde das integrações | tela, histórico, incidentes sem repetição e aviso na Central | 1 |
| Aviso do DDA que abria a lista inteira | abre só o que contou; o mesmo nos outros cartões e avisos | 1 a 4 |
| Fechamento do ponto: 4 × 52 filiais | só entra a filial com marcação no mês; a tela diz o motivo de cada uma | 1 |
| Histórico do ponto | reabrir guarda a versão fechada; prévia antes de congelar o espelho | 2 |
| Retiradas × caixa | com um banco escolhido, a diferença continua sendo da loja inteira | 2 |
| DRE digitada × Trier | os dois valores lado a lado, quem mudou, quando, motivo e volta ao automático | 2 |
| Data e fonte dos dados | 13 telas dizem de quando é o número e avisam quando está velho | 3 e 4 |
| Lentidão | quebras de caixa, Omie, regras, ponto, escalas e tabelas compridas | 3 a 5 |
| Central de recursos | impacto, reversão, histórico, quem aprovou e teste por filial | 5 |
| Página inicial | central de trabalho por cargo, favoritos e últimas telas | 5 |
| Filial 360° | abas por permissão, com o que precisa de atenção | 6 |
| Visual | componentes únicos, painel sem o banner grande, sem sobra lateral no celular | 7 |
| Consistência global | tela Administração → Conferência dos dados e testes de número igual | 8 |

## 3. Problemas achados no caminho

- Formulário reenviado logo depois de uma recusa era ignorado sem aviso. Corrigido em todos.
- A DRE caía quando havia uma importação sem mês. Corrigido.
- A tela do Omie escondia os envios mais antigos. Corrigido.
- O robô do histórico do CRM falha sempre: a origem tem bem menos vendas que o Trier nos dias antigos, e ele não grava número errado. Fica como incidente aberto.
- Gerente que abria a filial de outra pessoa via "0 funcionários". Agora vê a explicação.

A conferência, ensaiada só com leitura em produção, mostrou: venda da loja igual à soma dos vendedores e dos grupos em todos os dias dos últimos 35; Omie igual aos lançamentos; pedidos e notas com todos os itens. Há cadastros para completar ou conferir (login de quem saiu, CPF que falta, lançamentos idênticos, compra de unidade fora do cadastro). A lista está na tela.

## 4. Desempenho

| Medida em produção, no banco | Antes | Depois |
|---|---:|---:|
| Contar as quebras de caixa, gerente (roda em toda tela) | 1.148 ms | 11 ms |
| Ler as quebras com as 234 contas | 191 s | 3,6 s |
| Contar as marcações do ponto, gerente | 2.699 ms | 2 ms |
| Contar as marcações do ponto, coordenador | 1.198 ms | 2 ms |
| Funcionários visíveis no ponto, 240 contas | 33,2 s | 0,5 s |
| Tela do Omie | até 20 leituras | 1 leitura, 135 ms |

**Não medido:** o tempo no navegador em produção, porque a tela pede a senha de uma pessoa. Por isso, a meta de 1,5 a 4 segundos por tela não está comprovada no uso real. No computador da homologação, com poucos dados, a tela mais lenta levou 3,2 segundos com várias pessoas ao mesmo tempo.

## 5. Testes

| Verificação | Resultado |
|---|---|
| Regras e telas | 1.582 passaram |
| Banco, com todas as migrações desde o zero | 195 passaram |
| TypeScript, ESLint e build | sem erro |
| Instalação das dependências | `npm ci` simulado, sem divergência com o arquivo de travas |
| 145 endereços × 24 contas fictícias, por HTTP | nenhum erro de servidor. Cada conta só abriu o que o menu permite; telas de cadastro recusam quem só consulta. A equipe de manutenção abre Manutenção pelo subcargo, como previsto |
| Aparência no navegador | 144 endereços em 390 e 1366 px na parte 7; a tela nova em 360, 390, 768, 1366 e 1920 px |

**Não feito:** roteiro automático de ponta a ponta no navegador dentro do projeto, teste de carga e acessibilidade medida por ferramenta.

## 6. Arquivos

Partes 1 a 7: 354 arquivos, entre eles os que chegaram à main por outros trabalhos no mesmo dia. Lista: `git diff --stat 60ec6c8 8d555b4`. Parte 8: tela `configuracoes/conferencia`, robô `cron/conferencia-dados`, `lib/conferencia`, migração 0384 e testes.

## 7. Migrações

0375 a 0379 e 0382 a 0384 estão aplicadas. As 0380 e 0381 são de outro trabalho.

## 8. Recursos esperando decisão

Espelho de mês fechado (RH), retiradas com banco escolhido (Financeiro), digitado acima do Trier na DRE (Financeiro e contador; o total mostrado na auditoria ainda precisa de um ajuste antes de ligar) e quem apaga anexo. O do leitor de digital já foi ligado pela empresa.

## 9. Pendências externas e decisões

- Retorno do banco: senhas no programa do banco e liberação do acesso da outra empresa. Até lá, o DDA sobe à mão.
- RH: quem tem escala e não bate ponto, antes de fechar novembro.
- Contratos e internet/telefonia por filial: definir quem preenche, campos e quem vê.
- E-mail quando uma integração parar: hoje o aviso é só no portal.
- Não feito: colunas configuráveis e filtros salvos nas tabelas.
- Seguem abertos os 782 pontos da primeira auditoria e a triagem de chamados.

## 10. Implantação da parte 8

1. Aplicar a `0384_conferencia_dos_dados.sql`: cria uma tabela e uma função.
2. Publicar o código.
3. Abrir Administração → Conferência dos dados e clicar em "Conferir agora". Até a primeira rodada, a Central mostra a Conferência como "não verificada".
4. No dia seguinte, ver a rodada das 7h15 em Saúde das integrações.

**Feito em 23/12/2026:** passos 1 e 2, e a primeira conferência rodou nas 20 contas sem falha. Falta o passo 4.

## 11. Reversão

Voltar à publicação anterior na Vercel. A tabela e a função da 0384 podem ficar; o comando para tirar está no começo dela. As outras estão em [PLANO_DE_ROLLBACK.md](PLANO_DE_ROLLBACK.md).

## 12. Checklist de homologação

- [ ] Administrador: Conferência dos dados, Saúde das integrações e Recursos
- [ ] Financeiro: retiradas com um banco escolhido, DRE → Digitado × Trier, cores do fluxo de caixa
- [ ] RH: motivos do fechamento do ponto, prévia do espelho, ASO
- [ ] Gerente: página inicial, a própria filial, quebras
- [ ] Coordenador: filiais da regional e vendas
- [ ] TI: chamados e integrações
- [ ] Compras: importação e fornecedores
- [ ] No celular da loja: vendas, ponto e abertura de chamado
