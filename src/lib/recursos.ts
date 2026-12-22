// Recursos que dependem de uma decisão da empresa. Entram desligados e o administrador liga em Administração → Recursos, sem
// publicar o sistema de novo. O banco guarda uma chave por recurso em sistema_config ("recurso_<chave>", migração 0232).
//
// Recurso novo: uma entrada aqui, a verificação na tela com `recursoLigado` (e na função do banco com private.recurso_ligado,
// quando a regra é do banco). Depois que a decisão vira definitiva, a entrada sai daqui e o código fica de um jeito só.

export type DefinicaoRecurso = {
  area: string;
  nome: string;
  /** O que muda para quem usa quando está ligado. */
  ligado: string;
  /** Como fica enquanto está desligado. */
  desligado: string;
  /** O que a empresa precisa decidir ou conferir antes de ligar. */
  antes: string;
};

export const RECURSOS = {
  ponto_aprovar_leitor: {
    area: "Ponto Eletrônico",
    nome: "Aprovar computador novo no leitor de digital",
    ligado: "O relógio só ativa sozinho o primeiro computador de cada filial. Nos seguintes, Administrador, RH ou TI abre o relógio uma vez para liberar.",
    desligado: "Qualquer computador com o relógio aberto ativa o leitor sozinho. O administrador confere depois, na tela do relógio.",
    antes: "Combinar com o RH e a TI quem atende a loja quando um computador é trocado.",
  },
  retiradas_banco_so_depositos: {
    area: "Financeiro",
    nome: "Retiradas de caixa: com um banco escolhido, só os depósitos",
    ligado: "Com um banco escolhido, a tela mostra os depósitos daquele banco, sem a diferença, e não aceita conferência. Para conferir a loja, é preciso escolher “Todos”.",
    desligado: "Com um banco escolhido, a diferença compara todas as retiradas da loja com os depósitos só daquele banco, e a conferência grava esse valor. A tela avisa.",
    antes: "Confirmar com o financeiro se alguém confere as lojas com um banco escolhido.",
  },
  dre_digitado_vale_sobre_trier: {
    area: "Financeiro",
    nome: "DRE: o que foi digitado vale mais que o Trier",
    ligado: "Venda, custo ou devolução digitada à mão numa filial fica como está quando o robô do Trier grava o mês. As outras filiais recebem o número do Trier.",
    desligado: "O robô do Trier troca o que foi digitado em vendas, custo e devoluções do mês. O valor de antes fica guardado em Auditoria.",
    antes: "Decidir com o contador qual número vale quando os dois existem.",
  },
} as const satisfies Record<string, DefinicaoRecurso>;

export type Recurso = keyof typeof RECURSOS;
export const CHAVES_RECURSOS = Object.keys(RECURSOS) as Recurso[];
export const ehRecurso = (v: unknown): v is Recurso => typeof v === "string" && Object.hasOwn(RECURSOS, v);
/** Chave do recurso em sistema_config. */
export const chaveDoRecurso = (r: Recurso) => `recurso_${r}`;
