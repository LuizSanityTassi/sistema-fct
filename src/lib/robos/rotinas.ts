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
};

export const ROTINAS = {
  "avisos-caixa": { nome: "Avisos de quebra de caixa", faz: "Avisa por e-mail o gestor que tem quebra esperando justificativa.", quando: "Segunda a sábado, 7h30", maximoHoras: 50, tela: "/financeiro/diferenca-caixa/avisos" },
  "caixa-omie": { nome: "Caixa no Omie", faz: "Lê no Omie o que foi pago e recebido por dia.", quando: "Todo dia, das 20h às 6h50, a cada 10 minutos", maximoHoras: 26, tela: "/financeiro/caixa" },
  "caixa-trier": { nome: "Caixas do Trier", faz: "Busca os caixas de ontem e anteontem e os dias que faltaram.", quando: "Todo dia, das 3h às 6h", maximoHoras: 26, tela: "/financeiro/diferenca-caixa" },
  "click-indicadores": { nome: "Indicadores do Click", faz: "Busca os indicadores de venda por loja no Click.", quando: "Todo dia, 6h20", maximoHoras: 26, tela: "/vendas/indicadores" },
  "click-produtos": { nome: "Produtos do Click", faz: "Busca estoque e venda por produto no Click.", quando: "Todo dia, das 6h35 às 6h55", maximoHoras: 26, tela: "/vendas/indicadores/produtos" },
  "compras-trier": { nome: "Notas de compra do Trier", faz: "Busca as notas de entrada lançadas no Trier.", quando: "Todo dia, 7h; segunda a sábado, 15h", maximoHoras: 26, tela: "/compras/notas" },
  conciliacao: { nome: "Conciliação DDA × Trier", faz: "Busca as contas no Trier e cruza com os boletos do banco.", quando: "Segunda a sábado, 9h10; segunda a sexta, 13h10", maximoHoras: 50, tela: "/conciliacao/robos" },
  "crm-bunker": { nome: "CRM Bunker do dia", faz: "Busca as vendas com cliente identificado do dia anterior.", quando: "Todo dia, 7h", maximoHoras: 26, tela: "/vendas/crm" },
  "crm-bunker-historico": { nome: "CRM Bunker, dias antigos", faz: "Completa o histórico do CRM, alguns dias por vez.", quando: "A cada 5 minutos, enquanto houver dia para buscar", maximoHoras: 26, tela: "/vendas/crm" },
  "omie-exatos": { nome: "Envio ao Omie", faz: "Lança no Omie as contas que bateram exato.", quando: "Segunda a sábado, 9h40; segunda a sexta, 13h40", maximoHoras: 50, tela: "/conciliacao/omie" },
  "pagar-omie": { nome: "A pagar do Omie", faz: "Lê no Omie as contas a pagar para o fluxo de caixa.", quando: "Todo dia, 6h15 e 12h15; de madrugada, os meses seguintes", maximoHoras: 26, tela: "/financeiro/fluxo-caixa" },
  "retiradas-trier": { nome: "Retiradas do Trier", faz: "Busca as retiradas de caixa lançadas no Trier.", quando: "Todo dia, 6h40 e 8h40", maximoHoras: 26, tela: "/financeiro/retiradas" },
  "vendas-hoje": { nome: "Vendas de hoje", faz: "Busca a venda do dia no Trier.", quando: "A cada 10 minutos, das 7h às 23h50", maximoHoras: 10, tela: "/vendas" },
  "vendas-trier": { nome: "Vendas fechadas do Trier", faz: "Busca os dias fechados e os relatórios do mês.", quando: "Todo dia, 3h30 e 6h30", maximoHoras: 26, tela: "/vendas/robo" },
} as const satisfies Record<string, DefinicaoRotina>;

export type Rotina = keyof typeof ROTINAS;
export const ehRotina = (v: unknown): v is Rotina => typeof v === "string" && Object.hasOwn(ROTINAS, v);
