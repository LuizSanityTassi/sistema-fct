# Homologação local

O portal inteiro nesta máquina, com o banco, as regras de acesso (RLS) e as funções de verdade, e dados inventados. Não usa Docker, não fala com a produção e não sai para a internet.

## Usar

```
node homologacao/iniciar.mjs            # banco + API; fica no ar até Ctrl+C
node homologacao/iniciar.mjs --app      # também o portal, em http://127.0.0.1:3100
node homologacao/iniciar.mjs --limpar   # volta tudo para os dados originais (serve com ela já no ar)
node homologacao/parar.mjs              # encerra portal, API e banco
node homologacao/conferir.mjs           # autoteste; pode rodar com ela no ar
node homologacao/banco.mjs --refazer    # remonta o modelo e mostra as migrações adaptadas
```

A primeira vez leva de 20 segundos a 2 minutos, conforme a carga da máquina (cria o Postgres e aplica todas as migrações). Depois, alguns segundos; `--limpar` leva de 1 a 4. Se uma migração ou um arquivo de dados mudar, o próximo `iniciar.mjs` (ou `--limpar`) refaz o que precisar sozinho.

| O quê | Endereço | Trocar com |
|---|---|---|
| Portal | http://127.0.0.1:3100 | `HOMOLOG_PORTA_APP` |
| API (papel do Supabase) | http://127.0.0.1:54321 | `HOMOLOG_PORTA_API` |
| Postgres | 127.0.0.1:55432, banco `homologacao` | `HOMOLOG_PORTA_BANCO` |

**Contas:** a lista e a senha única estão em `usuarios.mjs`. Há uma por cargo (`admin@homologacao.local`, `gerente@…`, `coordenador@…`) e os casos especiais: TI administrador, gerente de outra empresa, coordenador com 3 filiais, bloqueado em módulos, equipe de manutenção e desativado.

**Tudo o que é gerado fica em `.homologacao/`** (fora do Git; pode apagar a pasta com a homologação parada):

- `api.log`: cada pedido, com quem pediu, o tempo e o corpo do erro. Procure por `AVISO corte` para achar tela que passou de 1.000 linhas.
- `portal.log` e `postgres.log`.
- `emails.json`: os e-mails que sairiam (convite, recuperação), com o link pronto para abrir.
- `chaves.json`: chaves geradas nesta máquina.

**SQL direto** (fora do RLS):

```
node --input-type=module -e "import { comBanco } from './homologacao/banco.mjs'; console.table((await comBanco((db) => db.query('select codigo, nome from branches'))).rows)"
```

**Rotinas agendadas** não rodam sozinhas. Chame a rota com a chave `cron` de `chaves.json`: `GET http://127.0.0.1:3100/api/cron/<rotina>`, cabeçalho `Authorization: Bearer <cron>`.

**Vários comandos ao mesmo tempo** (testes, `conferir.mjs`, homologação no ar) dividem o mesmo Postgres. Quem o ligou só desliga quando os outros terminam. Depois de um `--limpar` é preciso entrar de novo no portal.

Outras opções por variável de ambiente:

- `HOMOLOG_HOJE=AAAA-MM-DD`: a data "de hoje" dos dados de teste.
- `HOMOLOG_JWT=es256`: token de login com chave assimétrica (veja Limitações).
- `HOMOLOG_JWT_SEGUNDOS=60`: token que vence rápido, para testar a renovação.
- `HOMOLOG_PASTA=<pasta>` com outras portas: um segundo ambiente, separado do primeiro (o portal só sobe uma vez por checkout).

## Dados de um módulo

Crie `homologacao/dados/<modulo>.mjs`. Os arquivos entram sozinhos, em ordem alfabética, depois da base (3 empresas, 15 filiais, 40 funcionários, contas). Arquivo com `_` no começo é ignorado (serve para código comum).

```js
// Chamados: alguns abertos e resolvidos por filial.
export async function semear(db, ctx) {
  const s = ctx.sorteio("chamados");
  const filiais = Object.values(ctx.filiais).filter((f) => f.ativo);
  await ctx.inserir("tickets", Array.from({ length: 60 }, (_, i) => ({
    id: ctx.id(`chamado:${i}`),
    branch_id: s.escolher(filiais).id,
    titulo: `Chamado de teste ${i + 1}`,
    solicitante: ctx.usuarios.gerente.id,
    created_at: `${ctx.dia(-s.inteiro(0, 90))}T10:00:00-03:00`,
  })));
}
```

`ctx` está descrito em `dados.mjs`, em `criarContexto`. Regras:

- `db` é a conexão do dono do banco: não passa por RLS, mas os gatilhos e as restrições valem. `auth.uid()` é nulo.
- Tudo roda numa transação só. Um erro desfaz tudo, diz qual arquivo falhou e deixa o banco em uso como estava.
- Use sempre `ctx.id(...)` e `ctx.sorteio(...)`, nunca `randomUUID()` nem `Math.random()`: os dados têm de sair iguais toda vez.
- Datas a partir de `ctx.dia(n)` e `ctx.mes(n)`, nunca de `new Date()`.
- Só dado inventado: "Colaborador 012", "Fornecedor de teste 03". Nada copiado da produção.
- Para ver o resultado: `node homologacao/iniciar.mjs --limpar`.

## O que é real e o que é emulado

| Real | Emulado (`api/`, `banco/supabase.sql`) |
|---|---|
| Postgres 17, com pgcrypto, pg_trgm e unaccent | `/rest/v1` (PostgREST): roda SQL no Postgres com o papel, as claims e os limites de tempo do Supabase |
| Todas as migrações de `supabase/migrations` | `/auth/v1` (login, renovação, convite, recuperação, administração de contas) |
| RLS, gatilhos, funções e views | `/storage/v1` (envio, envio com endereço assinado, download, URL assinada, listar, apagar), com o RLS de `storage.objects` |
| O portal e o `@supabase/supabase-js` | `cron.*` e `net.*`: só anotam em tabela, nunca executam nem usam a rede |
| Corte de 1.000 linhas por resposta | `vault.*`: guarda os segredos cifrados com uma chave local |

O que não é coberto responde **501** com o motivo, nunca um resultado inventado: Realtime, Edge Functions, GraphQL, resposta em CSV, envio retomável (TUS), copiar/mover arquivo, transformar imagem, login por telefone, por rede social e em duas etapas.

## Limitações

- **Token de login.** O padrão é HS256. Nele, o `getClaims()` do portal pergunta ao servidor a cada tela, e uma conta desativada cai na hora. Com chave assimétrica, que é o que os comentários do portal indicam para a produção, o token vale até vencer. Para testar esse caso, use `HOMOLOG_JWT=es256`.
- **`safeupdate`.** O Supabase recusa DELETE e UPDATE sem WHERE em tudo o que vem pela API, inclusive dentro de função. Aqui só o pedido direto é recusado.
- **Ordem alfabética.** O banco usa `C.UTF-8`: maiúsculas antes de minúsculas e letras acentuadas no fim. A lista pode sair em ordem diferente da produção.
- **Tempo.** Serve para comparar uma versão com outra, não para prever o tempo da produção.
- **Integrações desligadas** (Trier, Omie, Bunker, Google Maps, IA): as variáveis vão vazias e qualquer saída do portal para a internet cai numa porta fechada. As fontes do Google viram a fonte padrão.
- **Links de e-mail e do relógio abrem em `localhost`.** O Next troca `127.0.0.1` por `localhost` nas rotas que redirecionam (`/auth/confirm`, `/relogio/entrar/…`), e o navegador trata os dois como sites diferentes. Os links de `emails.json` já saem certos; no link do relógio, troque `127.0.0.1` por `localhost`.
- **Sem limite de envio** de e-mail nem de tentativas de login.
- **Memória.** O portal em modo de desenvolvimento cresce a cada tela nova aberta (cerca de 3 GB depois de 75 telas). Se a máquina ficar lenta, pare e suba de novo.

## Migrações

Os arquivos nunca são alterados. O que precisa mudar é trocado em memória, na lista `ADAPTACOES` de `banco.mjs`; se o trecho sumir do arquivo, a montagem para e avisa.

| Migração | Por quê |
|---|---|
| 0003 | **Achado.** A nota do arquivo diz que as políticas da 0002 passaram a usar `private.*` e que as funções de `public.*` foram apagadas, mas o SQL não está lá. Refeito dos arquivos, o banco ficaria com 32 políticas na regra antiga. |
| 0105 | Ambiente: não há `pg_cron` nem `pg_net` no Postgres embutido. |
| 0141, 0142, 0150 | **Achado.** Correções de dados da produção que param com erro num banco vazio, porque exigem filiais e lançamentos já gravados. |

Algumas migrações gravam dado real. Logo depois da última, a lista `HIGIENE` troca contas bancárias e nomes de pessoas por fictícios e apaga o histórico que elas deixam. Os de-para de fornecedor gravados por migração ficam como estão: não os copie para capturas de tela públicas.
