// Agenda de compras: as contas de data (próxima compra, a seguinte, atraso) e do pedido sugerido. Sem banco: a tela, as
// ações e a planilha usam as mesmas regras.

export const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

export type AcaoAgenda = "comprei" | "pulei" | "adiei";
export const ACOES_AGENDA: Record<AcaoAgenda, string> = { comprei: "Comprei", pulei: "Pulei", adiei: "Adiei" };
export const ehAcaoAgenda = (v: string): v is AcaoAgenda => v === "comprei" || v === "pulei" || v === "adiei";

export type SituacaoAgenda = "atrasada" | "hoje" | "proximos" | "depois";
export const SITUACOES_AGENDA: Record<SituacaoAgenda, { rotulo: string; dica: string; tom: "perigo" | "atencao" | "info" | "neutro" }> = {
  atrasada: { rotulo: "Atrasadas", dica: "O dia da compra já passou e ninguém lançou comprei, pulei ou adiei.", tom: "perigo" },
  hoje: { rotulo: "Hoje", dica: "Dia de comprar.", tom: "atencao" },
  proximos: { rotulo: "Próximos 7 dias", dica: "Compras marcadas para a próxima semana.", tom: "info" },
  depois: { rotulo: "Mais adiante", dica: "Depois dos próximos 7 dias.", tom: "neutro" },
};

export type RegraAgenda = { dias_semana: number[]; a_cada_semanas: number; inicio: string; entrega_dias: number; seguranca_dias: number };
export type RegistroAgenda = { acao: string; data: string; nova_data: string | null; criado_em: string };

const meioDia = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
export const somarDias = (iso: string, dias: number) => new Date(meioDia(iso) + dias * 86_400_000).toISOString().slice(0, 10);
export const diaDaSemana = (iso: string) => new Date(meioDia(iso)).getUTCDay();
export const diasEntre = (de: string, ate: string) => Math.round((meioDia(ate) - meioDia(de)) / 86_400_000);

/** O primeiro dia de compra a partir de `desde` (inclusive). */
export function primeiroDiaDeCompra(dias: number[], desde: string) {
  for (let i = 0; i < 7; i++) {
    const d = somarDias(desde, i);
    if (dias.includes(diaDaSemana(d))) return d;
  }
  return desde;
}

/** A compra marcada depois de uma compra em `data` (de quantas em quantas semanas: pula as semanas do meio). */
export const compraSeguinte = (r: Pick<RegraAgenda, "dias_semana" | "a_cada_semanas">, data: string) =>
  primeiroDiaDeCompra(r.dias_semana, somarDias(data, 1 + (Math.max(1, r.a_cada_semanas) - 1) * 7));

/**
 * Onde a agenda está hoje. A próxima compra é: a data do último "adiei" (se veio depois da última compra ou pulo); a
 * compra marcada depois do último "comprei"/"pulei"; ou, sem nada lançado, o primeiro dia de compra desde o início.
 * O pedido cobre até a compra seguinte (contada de hoje, se a compra está atrasada) + entrega + segurança.
 */
export function situacaoDaAgenda(r: RegraAgenda, registros: RegistroAgenda[], hoje: string) {
  const ordenados = [...registros].sort((a, b) => b.criado_em.localeCompare(a.criado_em));
  const feita = ordenados.find((x) => x.acao === "comprei" || x.acao === "pulei") ?? null;
  const adiado = ordenados.find((x) => x.acao === "adiei" && x.nova_data && (!feita || x.criado_em > feita.criado_em)) ?? null;
  const proxima = adiado?.nova_data ?? (feita ? compraSeguinte(r, feita.data) : primeiroDiaDeCompra(r.dias_semana, r.inicio));
  const base = proxima < hoje ? hoje : proxima;
  const seguinte = compraSeguinte(r, base);
  const ciclo = diasEntre(base, seguinte);
  const falta = diasEntre(hoje, proxima);
  const situacao: SituacaoAgenda = falta < 0 ? "atrasada" : falta === 0 ? "hoje" : falta <= 7 ? "proximos" : "depois";
  return {
    proxima,
    seguinte,
    ciclo,
    /** dias que o pedido de agora precisa cobrir */
    cobertura: ciclo + r.entrega_dias + r.seguranca_dias,
    atraso: Math.max(0, -falta),
    emDias: Math.max(0, falta),
    situacao,
    ultimaCompra: ordenados.find((x) => x.acao === "comprei")?.data ?? null,
    adiada: !!adiado,
  };
}
export type SituacaoCalculada = ReturnType<typeof situacaoDaAgenda>;

/** Dias de cobertura pedidos na tela (para simular); fora de 1–180 vale o da agenda. */
export function lerCobertura(v: string, padrao: number) {
  const n = Number(v);
  return v && Number.isInteger(n) && n >= 1 && n <= 180 ? n : padrao;
}

/** "Seg e Qui", "toda semana" / "a cada 2 semanas". */
export function descreverRegra(r: Pick<RegraAgenda, "dias_semana" | "a_cada_semanas">) {
  const dias = [...r.dias_semana].sort((a, b) => a - b).map((d) => DIAS_SEMANA[d]);
  const lista = dias.length > 1 ? `${dias.slice(0, -1).join(", ")} e ${dias.at(-1)}` : (dias[0] ?? "—");
  return `${lista}${r.a_cada_semanas > 1 ? `, a cada ${r.a_cada_semanas} semanas` : ""}`;
}
