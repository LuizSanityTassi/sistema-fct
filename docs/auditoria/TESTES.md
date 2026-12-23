# Testes

## Como rodar

| Comando | O que faz | Precisa de |
|---|---|---|
| `npm run tipos` | gera os tipos das rotas e confere o TypeScript | nada |
| `npm run lint` | ESLint | nada |
| `npm test` | regras de negócio e componentes de tela | nada |
| `npm run test:banco` | migrações, funções e regras de acesso num Postgres de verdade | a porta 55432 livre |
| `npm run build` | build de produção | nada |
| `npm run homolog:app` | portal inteiro com banco local e dados fictícios | ver `homologacao/LEIA-ME.md` |
| `npm run homolog:conferir` | confere a homologação com cada cargo | homologação ligada |

Rode `npm test` e `npm run test:banco` um depois do outro: juntos, eles sobrecarregam a máquina e alguns testes passam do tempo.

## O que existe

| Pasta | Arquivos | Cobre |
|---|---:|---|
| `testes/unidade` | 68 | números, datas, fuso, ASO, chamados, conciliação, robôs, folha, ponto, DRE, acesso |
| `testes/componentes` | 28 | formulários, avisos, filtros, estados de erro e de vazio |
| `testes/banco` | 27 | migrações do zero, funções, RLS por cargo, gravações simultâneas, volumes de 1.001 a 10.001 |

Nada acessa produção. Pessoas, empresas e valores são inventados.

## Resultado antes de publicar (22 e 23/12/2026)

| Verificação | Resultado |
|---|---|
| Regras de negócio | 1.258 passaram. Na rodada completa, 1 passou do tempo por carga da máquina; sozinho passou, e a tolerância dele foi ajustada |
| Componentes | 147 passaram |
| Banco | 167 passaram |
| TypeScript e build | sem erro |
| ESLint | 0 erro e 0 aviso (eram 24 e 835) |
| Migrações | aplicadas duas vezes numa cópia da estrutura de produção, sem diferença do esperado |
| Telas | 197 telas com 14 cargos, antes e depois das migrações, sem erro de servidor |
| Largura | todas as telas dentro da janela em 360, 390, 768, 1024, 1280, 1366, 1440 e 1920 px |
| Gravações de ponta a ponta | chamado com foto, ponto, salário, sangria e documento, antes e depois das migrações |

Depois da publicação entrou o teste da conta desativada na tela de login (`porta-login.test.ts`), conferido também no navegador com o mesmo tipo de assinatura de login da produção. Rodada final, já com ele: 1.261 de regra, 147 de tela e 167 de banco, todos passando.

## Segunda auditoria (23/12/2026)

1.582 testes de regra e tela e 195 de banco passaram. Detalhe por parte em [AUDITORIA_SEGUNDA_RODADA.md](AUDITORIA_SEGUNDA_RODADA.md). A bateria de banco pode ser dividida com `--shard`, desde que cada parte use a sua cópia do banco em `TESTES_BANCO`.

## O que falta

- Testes de ponta a ponta automáticos no navegador (hoje a conferência usa roteiros locais).
- Acessibilidade medida por ferramenta e teste de carga.
- Uso real de cada fluxo pelo dono do processo.
