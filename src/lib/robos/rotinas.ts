// As rotinas que rodam sozinhas (vercel.json e pg_cron). Uma entrada por rota de /api/cron: o registro das rodadas e a tela de
// saúde das integrações saem daqui.

export type DefinicaoRotina = {
  nome: string;
  /** O que ela faz, para quem não é da TI. */
  faz: string;
  /** Quando roda, no horário de Brasília. */
  quando: string;
  /** Sem dar certo há mais horas do que isto, está atrasada. Considera o fim de semana de quem só roda em dia útil. */
  maximoHoras: number;
  /** Tela do portal que mostra o resultado. */
  tela: string;
  /** Os horários do vercel.json e do pg_cron, em UTC: daqui saem a próxima rodada e a que não aconteceu. */
  agenda: readonly string[];
  /** De onde vem ou para onde vai o dado. */
  sistema: "Trier" | "Omie" | "Itaú" | "Click" | "Bunker" | "Portal";
  /** Setor que sente a falta do dado: é avisado junto com a TI. */
  area: AreaIntegracao;
  /** Rodada que diz "deu certo" com o último dado gravado há mais horas do que isto não vale como certa. Sem o campo, não dá para cobrar. */
  maximoDadoHoras?: number;
  /** Desliga sozinha quando acaba o que tem para fazer: ficar sem rodar não é defeito. */
  podeParar?: boolean;
};

export type AreaIntegracao = "ti" | "financeiro" | "compras" | "comercial";

export const ROTINAS = {
  "avisos-caixa": { nome: "Avisos de quebra de caixa", faz: "Avisa por e-mail o gestor que tem quebra esperando justificativa.", quando: "Segunda a sábado, 7h30", maximoHoras: 50, tela: "/financeiro/diferenca-caixa/avisos", agenda: ["30 10 * * 1-6"], sistema: "Portal", area: "financeiro" },
  "caixa-omie": { nome: "Caixa no Omie", faz: "Lê no Omie o que foi pago e recebido por dia.", quando: "Todo dia, das 20h às 6h, a cada 2 horas", maximoHoras: 26, tela: "/financeiro/caixa", agenda: ["0 23,1,3,5,7,9 * * *"], sistema: "Omie", area: "financeiro", maximoDadoHoras: 50 },
  "caixa-trier": { nome: "Caixas do Trier", faz: "Busca os caixas de ontem e anteontem e os dias que faltaram.", quando: "Todo dia, das 3h às 6h", maximoHoras: 26, tela: "/financeiro/diferenca-caixa", agenda: ["0 6 * * *", "0 7 * * *", "0 8 * * *", "0 9 * * *"], sistema: "Trier", area: "financeiro", maximoDadoHoras: 50 },
  "click-indicadores": { nome: "Indicadores do Click", faz: "Busca os indicadores de venda por loja no Click.", quando: "Todo dia, 6h20", maximoHoras: 26, tela: "/vendas/indicadores", agenda: ["20 9 * * *"], sistema: "Click", area: "comercial", maximoDadoHoras: 50 },
  "click-produtos": { nome: "Produtos do Click", faz: "Busca estoque e venda por produto no Click.", quando: "Todo dia, das 6h35 às 6h55", maximoHoras: 26, tela: "/vendas/indicadores/produtos", agenda: ["35 9 * * *", "45 9 * * *", "55 9 * * *"], sistema: "Click", area: "comercial" },
  "compras-trier": { nome: "Notas de compra do Trier", faz: "Busca as notas de entrada lançadas no Trier.", quando: "Todo dia, 7h; segunda a sábado, 15h", maximoHoras: 26, tela: "/compras/notas", agenda: ["0 10 * * *", "0 18 * * 1-6"], sistema: "Trier", area: "compras", maximoDadoHoras: 98 },
  conciliacao: { nome: "Conciliação DDA × Trier", faz: "Busca as contas no Trier e cruza com os boletos do banco.", quando: "Segunda a sábado, 9h10; segunda a sexta, 13h10", maximoHoras: 50, tela: "/conciliacao/robos", agenda: ["10 12 * * 1-6", "10 16 * * 1-5"], sistema: "Trier", area: "financeiro" },
  "conferencia-dados": { nome: "Conferência dos dados", faz: "Compara os números entre os módulos e procura cadastro incompleto ou repetido.", quando: "Todo dia, 7h15", maximoHoras: 26, tela: "/configuracoes/conferencia", agenda: ["15 10 * * *"], sistema: "Portal", area: "ti" },
  "crm-bunker": { nome: "CRM Bunker do dia", faz: "Busca as vendas com cliente identificado do dia anterior.", quando: "Todo dia, 7h", maximoHoras: 26, tela: "/vendas/crm", agenda: ["0 10 * * *"], sistema: "Bunker", area: "comercial", maximoDadoHoras: 74 },
  "crm-bunker-historico": { nome: "CRM Bunker, dias antigos", faz: "Completa o histórico do CRM, alguns dias por vez.", quando: "A cada 5 minutos, enquanto houver dia para buscar", maximoHoras: 26, tela: "/vendas/crm", agenda: ["*/5 * * * *"], sistema: "Bunker", area: "comercial", podeParar: true },
  "omie-exatos": { nome: "Envio ao Omie", faz: "Lança no Omie as contas que bateram exato.", quando: "Segunda a sábado, 9h40; segunda a sexta, 13h40", maximoHoras: 50, tela: "/conciliacao/omie", agenda: ["40 12 * * 1-6", "40 16 * * 1-5"], sistema: "Omie", area: "financeiro" },
  "pagar-omie": { nome: "A pagar do Omie", faz: "Lê no Omie as contas a pagar para o fluxo de caixa.", quando: "Todo dia, 6h15 e 12h15; de madrugada, os meses seguintes", maximoHoras: 26, tela: "/financeiro/fluxo-caixa", agenda: ["15 9,15 * * *", "30 23,1,3,5 * * *"], sistema: "Omie", area: "financeiro", maximoDadoHoras: 50 },
  "retiradas-trier": { nome: "Retiradas do Trier", faz: "Busca as retiradas de caixa lançadas no Trier.", quando: "Todo dia, 6h40 e 8h40", maximoHoras: 26, tela: "/financeiro/retiradas", agenda: ["40 9 * * *", "40 11 * * *"], sistema: "Trier", area: "financeiro", maximoDadoHoras: 74 },
  "saude-integracoes": { nome: "Vigia das integrações", faz: "Confere se os dados chegaram e abre ou encerra os incidentes.", quando: "A cada 30 minutos, das 7h às 20h30", maximoHoras: 14, tela: "/configuracoes/saude", agenda: ["*/30 10-23 * * *"], sistema: "Portal", area: "ti" },
  "vendas-hoje": { nome: "Vendas de hoje", faz: "Busca a venda do dia no Trier.", quando: "A cada 10 minutos, das 7h às 23h50", maximoHoras: 10, tela: "/vendas", agenda: ["*/10 0-2,10-23 * * *"], sistema: "Trier", area: "comercial", maximoDadoHoras: 26 },
  "vendas-trier": { nome: "Vendas fechadas do Trier", faz: "Busca os dias fechados e os relatórios do mês.", quando: "Todo dia, 3h30 e 6h30", maximoHoras: 26, tela: "/vendas/robo", agenda: ["30 6 * * *", "30 9 * * *"], sistema: "Trier", area: "comercial", maximoDadoHoras: 50 },
} as const satisfies Record<string, DefinicaoRotina>;

export type Rotina = keyof typeof ROTINAS;
export const ehRotina = (v: unknown): v is Rotina => typeof v === "string" && Object.hasOwn(ROTINAS, v);
