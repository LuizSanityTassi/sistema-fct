# Padrão visual

Retrato do que existe hoje e regras para usar. Um teste (`testes/unidade/visual-padrao.test.ts`) impede a volta do que já foi padronizado.

## Cores

Definidas em `src/app/globals.css`, com tema claro e escuro. Use sempre o nome, nunca o código da cor na tela.

| Nome | Uso |
|---|---|
| `fct-red` | vermelho da FCT: item ativo, indicador, destaque |
| `fct-red-dark` | texto pequeno em vermelho e contorno de foco (contraste 7,4:1) |
| `fct-red-fundo` | faixa vermelha com texto branco (6,4:1) |
| `fct-yellow` | destaque da marca |
| `fct-tinta` | texto forte e botão principal |
| `background`, `superficie`, `card`, `superficie-alta` | página, menu e filtros, cartões e tabelas, menus e modais |
| `muted-foreground` | texto secundário (5,6:1) |
| `border`, `borda-forte`, `input` | divisória, cartão em foco, borda de campo (3:1) |

Situação usa um dos sete tons de `src/lib/tons.ts`: neutro, sucesso, atenção, alerta, perigo, info e destaque. A cor nunca vem sozinha: sempre há texto junto.

## Tipografia, cantos e sombra

- Texto em Geist, títulos em Archivo Black, código e números de documento em Geist Mono.
- Cantos a partir de `--radius` (10 px). Sombra em quatro níveis, só para o que flutua ou pode ser clicado.
- Valores em dinheiro e datas sempre por `src/lib/formatos.ts`.

## Componentes

| Precisa de | Use |
|---|---|
| Título da tela com ações | `PageHeader` |
| Abertura do painel geral | `BoasVindas` |
| Abas de um módulo ou de uma ficha | `Abas` |
| Filtro de um clique; escolha de um entre poucos | `chip()` e `segmento()`, de `src/lib/estilos.ts` |
| Bloco de conteúdo, indicador, lista vazia | `Painel`, `Indicador`, `EstadoVazio` |
| Consulta que falhou | `Indisponivel` no bloco; `Aviso` ou `AvisoFalhas` no topo |
| Erro da tela inteira, endereço inexistente | `TelaErro`, `NaoEncontrado` |
| Formulário | `Formulario` com `Campo`, `SelectNativo`, `CampoArquivo`, `BotaoSalvar` |
| Formulário fora do padrão | `enviarSemLimpar`, para o erro não apagar o que foi digitado |
| Botão que executa algo | `BotaoAcao`; se apaga ou aprova, `ConfirmarAcao` |
| Filtro, busca, páginas | `BarraFiltros`, `BuscaFiltro`, `MultiSelecao`, `Paginacao` |
| Situação | `Status`, `Ponto`, `BadgeStatusFuncionario` |
| Recado rápido depois de gravar | `avisar()` |

Botão: `default` para a ação principal (uma por tela), `outline` e `ghost` para as outras, `destructive` para apagar.

## Regras

1. Falha de consulta nunca aparece como zero, lista vazia ou "em dia".
2. O número do cartão é o tamanho da lista que ele abre.
3. Todo campo tem rótulo visível; o erro aparece embaixo do campo e é lido pelo leitor de tela.
4. Valor digitado mostra embaixo o que será gravado.
5. Nada passa da largura da janela de 360 a 1920 px; tabela larga rola dentro do próprio quadro.
6. Todo botão funciona pelo teclado e trava enquanto grava.
7. O topo da tela tem título, descrição e ações. A linha pequena acima do título só diz o que o caminho não diz (número, unidade, data).
8. Número só tem cor quando é bom ou ruim. Zero e contagem neutra ficam na cor do texto.
9. O preto cheio é só da ação principal; filtro ativo usa fundo suave.
10. Aviso na tela é sempre `Aviso`, nunca uma caixa colorida escrita à mão.
11. Sem degradê e sem bloco grande de cor cheia. VARELA e NAZÁRIO se distinguem pelo filete e pelo nome.
12. Sem emoji como ícone, sem banner grande e sem repetir a mesma informação na tela.
