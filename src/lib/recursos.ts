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
  /** Quem sente a mudança no dia a dia, e como. */
  impacto: string;
  /** Empresas e filiais alcançadas. */
  alcance: string;
  /** Do que precisa para funcionar. */
  depende: string;
  /** O que acontece com o que já foi feito quando se desliga. */
  voltar: string;
  /** Mexe em regra financeira ou trabalhista: só muda com o nome de quem aprovou e o motivo. */
  aprovacao?: "RH" | "Financeiro";
  /** O banco sabe valer só em algumas filiais: dá para testar antes de ligar para todas. */
  porFilial?: boolean;
  /** Tela que mostra o efeito antes de ligar. */
  previa?: { href: string; rotulo: string };
};

const DEFINICOES = {
  ponto_aprovar_leitor: {
    area: "Ponto Eletrônico",
    nome: "Aprovar computador novo no leitor de digital",
    ligado: "O relógio só ativa sozinho o primeiro computador de cada filial. Nos seguintes, Administrador, RH ou TI abre o relógio uma vez para liberar.",
    desligado: "Qualquer computador com o relógio aberto ativa o leitor sozinho. O administrador confere depois, na tela do relógio.",
    antes: "Combinar com o RH e a TI quem atende a loja quando um computador é trocado.",
    impacto: "Loja que trocar de computador espera alguém do RH ou da TI liberar o leitor. Até lá, o ponto é batido com matrícula e PIN.",
    alcance: "Todas as filiais que usam o relógio de ponto.",
    depende: "Alguém do RH ou da TI disponível no horário da loja.",
    voltar: "Desligar volta a ativar sozinho na hora. Os computadores já liberados continuam valendo.",
    porFilial: true,
    previa: { href: "/ponto/relogio", rotulo: "Ver os leitores de cada filial" },
  },
  ponto_espelho_congelado: {
    area: "Ponto Eletrônico",
    nome: "Espelho de mês fechado fica como estava",
    ligado: "Espelho, folha e relatórios de um mês fechado mostram a cópia guardada no fechamento, mesmo que a jornada, um feriado ou o cadastro mude depois. Correção do administrador num mês fechado só aparece depois de reabrir e fechar de novo.",
    desligado: "O espelho é calculado na hora com as jornadas e os feriados de hoje, também nos meses fechados. A tela avisa quando uma mudança alcança um mês fechado e quando o saldo calculado ficou diferente do lançado no banco de horas.",
    antes: "Decidir com o RH se a folha já assinada deve ficar congelada. Em Ponto → Fechamento, escolha o mês e veja o que mudaria antes de ligar.",
    impacto: "O RH e os gerentes passam a ver, nos meses fechados, o que valia no dia do fechamento.",
    alcance: "Todas as filiais que fecham o ponto.",
    depende: "Mês fechado com cópia guardada. Mês fechado antes de a cópia existir continua calculado na hora, com aviso.",
    voltar: "Desligar volta a calcular na hora. As cópias continuam guardadas.",
    aprovacao: "RH",
    previa: { href: "/ponto/fechamento", rotulo: "Ver o que mudaria no fechamento" },
  },
  retiradas_banco_so_depositos: {
    area: "Financeiro",
    nome: "Retiradas de caixa: com um banco escolhido, só os depósitos",
    ligado: "Com um banco escolhido, a tela mostra os depósitos daquele banco, sem a diferença, e não aceita conferência. Para conferir a loja, é preciso escolher “Todos”.",
    desligado: "Com um banco escolhido, a tela mostra os depósitos daquele banco e a diferença da loja com todos os bancos. A conferência continua gravando a diferença só daquele banco, e a tela avisa antes de salvar.",
    antes: "Confirmar com o financeiro se alguém confere as lojas com um banco escolhido.",
    impacto: "O financeiro deixa de conferir a loja com um banco escolhido.",
    alcance: "Todas as filiais, nas empresas com retirada de caixa.",
    depende: "Nada além da tela de retiradas.",
    voltar: "Desligar volta a aceitar a conferência por banco. As conferências já feitas não mudam.",
    aprovacao: "Financeiro",
    previa: { href: "/financeiro/retiradas", rotulo: "Ver as retiradas" },
  },
  dre_digitado_vale_sobre_trier: {
    area: "Financeiro",
    nome: "DRE: o que foi digitado vale mais que o Trier",
    ligado: "Venda, custo ou devolução digitada à mão numa filial fica como está quando o robô do Trier grava o mês. As outras filiais recebem o número do Trier.",
    desligado: "O robô do Trier troca o que foi digitado em vendas, custo e devoluções do mês. O valor de antes fica guardado em Auditoria.",
    antes: "Decidir com o contador qual número vale quando os dois existem.",
    impacto: "Muda o resultado da DRE nas filiais com valor digitado, a partir da próxima gravação do robô.",
    alcance: "Todas as empresas da DRE que recebem números do Trier.",
    depende: "Robô do Trier. A comparação fica em DRE → Digitado × Trier.",
    voltar: "Desligar não troca nada na hora: o robô volta a trocar o digitado na próxima gravação do mês. O valor de antes fica no histórico.",
    aprovacao: "Financeiro",
    previa: { href: "/financeiro/dre", rotulo: "Comparar o digitado com o Trier" },
  },
  anexo_so_quem_enviou: {
    area: "Operações",
    nome: "Sangria e comprovante de venda: só quem enviou o anexo pode apagar",
    ligado: "Antes da conferência, o anexo só pode ser apagado por quem enviou, pelo financeiro ou pelo administrador.",
    desligado: "Antes da conferência, qualquer pessoa da loja que pode anexar também pode apagar o anexo de um colega. A auditoria guarda quem apagou.",
    antes: "Decidir se um colega da loja pode tirar o comprovante que outro enviou.",
    impacto: "Se quem enviou não estiver na loja, a troca do anexo passa pelo financeiro.",
    alcance: "Todas as filiais que lançam sangria ou comprovante de venda.",
    depende: "Nada além das telas de sangria e de comprovantes.",
    voltar: "Desligar devolve a permissão aos colegas na hora. Nenhum anexo é apagado.",
    porFilial: true,
  },
} as const satisfies Record<string, DefinicaoRecurso>;

export type Recurso = keyof typeof DEFINICOES;
export const RECURSOS: Record<Recurso, DefinicaoRecurso> = DEFINICOES;
export const CHAVES_RECURSOS = Object.keys(RECURSOS) as Recurso[];
export const ehRecurso = (v: unknown): v is Recurso => typeof v === "string" && Object.hasOwn(RECURSOS, v);

/** Desligado, valendo só em algumas filiais (teste) ou ligado para todas. */
export type SituacaoRecurso = "desligado" | "teste" | "ligado";
export const ROTULO_SITUACAO: Record<SituacaoRecurso, string> = { desligado: "Desligado", teste: "Em teste", ligado: "Ligado" };
export const ehSituacao = (v: unknown): v is SituacaoRecurso => typeof v === "string" && Object.hasOwn(ROTULO_SITUACAO, v);

/** Lê o que está em sistema_config: {"ligado": bool, "filiais": [ids]}. As filiais só contam com o recurso desligado para as demais. */
export function lerValorRecurso(valor: unknown): { situacao: SituacaoRecurso; filiais: string[] } {
  const v = valor && typeof valor === "object" ? (valor as { ligado?: unknown; filiais?: unknown }) : {};
  if (v.ligado === true || v.ligado === "true") return { situacao: "ligado", filiais: [] };
  const filiais = Array.isArray(v.filiais) ? v.filiais.filter((f): f is string => typeof f === "string") : [];
  return { situacao: filiais.length ? "teste" : "desligado", filiais };
}

/** Chave do recurso em sistema_config. */
export const chaveDoRecurso = (r: Recurso) => `recurso_${r}`;
