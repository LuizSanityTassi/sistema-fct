# Desempenho

Medidas com dados fictícios num Postgres local e, onde está escrito "produção", consultas de leitura no banco real em 23/12/2026. O limite da API para um usuário é de 8 segundos por consulta.

## Antes e depois

| O que | Volume | Antes | Depois |
|---|---|---:|---:|
| Fornecedores do DDA | 1.001 boletos | 168 ms | 12 ms |
| Fornecedores do DDA | 5.001 boletos | 489 ms | 14 ms |
| Fornecedores do DDA | 10.001 boletos | 2.542 ms | 28 ms |
| Fornecedores do DDA | tamanho da produção | 14.136 ms (a tela caía) | 136 ms |
| Busca Ctrl+K por fornecedor | tamanho da produção | 10.117 ms | 520 ms |
| Histórico de 50 fornecedores | tamanho da produção | 1.567 ms | 603 ms |
| Totais das sangrias | 1.001 linhas | 24 ms | 20 ms |
| Totais das sangrias | 10.001 linhas | 122 ms | 10 ms |
| Totais das sangrias | 30.001 linhas | 554 ms | 26 ms |
| Aviso de ponto a fechar | 132 mil marcações | 33.937 ms (não terminava) | até 36 ms |
| Pendências de 500 boletos pelo código | 60 mil pendências | 1.425 a 1.937 ms | 5 a 35 ms |

## Em produção, depois da publicação

| Tela | Tempo da consulta |
|---|---:|
| Fornecedores do DDA | 278 ms (antes passava de 8 s) |
| Busca Ctrl+K | 333 ms |
| Compras, pedidos × notas, 60 dias | 1.463 ms (antes passava de 8 s) |

## Segunda auditoria

As medidas das quebras de caixa, do ponto, das escalas e do Omie estão no [relatório final](RELATORIO_FINAL_SEGUNDA_RODADA.md), item 4. A conferência dos dados foi medida em produção, só leitura: as quatro contas mais pesadas somam 0,3 segundo, uma vez por dia.

## O que ficou mais lento

- Gravar uma conciliação grande (12,8 mil itens) foi de 1.063 para 1.469 ms: é o preço de manter pronta a última versão de cada boleto.
- A carga inicial dessa tabela levou 26 segundos no ensaio e aconteceu uma vez só, na publicação.

## Contagens que paravam em 1.000 linhas

A API devolve no máximo 1.000 linhas por pedido. As leituras que somam ou contam passaram a usar `lerTudo` (`src/lib/data/consulta.ts`), que pagina com ordem fixa, ou uma função do banco. Exemplo medido: retiradas de 14 dias com 10.032 linhas somavam só as 1.000 primeiras; agora são 11 páginas, 89 ms no total. Os testes cobrem 1.001, 5.001 e 10.001 registros.

## Robôs

- O histórico do CRM ficava preso no mesmo dia e a função era cortada em 300 segundos. Agora cada dia tem prazo de 255 segundos, até três tentativas, e a fila anda.
- Toda rodada deixa registro com começo, fim e resultado.

## O que ainda não foi medido

Uso simultâneo por muitas pessoas, tempo de carregamento no celular da loja e as telas dos pontos que continuam abertos.
