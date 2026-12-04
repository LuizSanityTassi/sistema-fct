// Regras do banco de horas (item 6 de "faz os 6 em ordem", 04/12/2026 — ação "Implantar banco de horas" do plano da
// NGV). CLT art. 59: por acordo individual escrito as horas são compensadas em até 6 meses (§5); por acordo ou
// convenção coletiva, em até 1 ano (§2). Hora não compensada no prazo é paga como extra, com adicional de pelo menos
// 50% (§3); na rescisão, o saldo positivo é pago.
//
// Vencimento: cada saldo positivo (mês, saldo inicial, ajuste) vira um "lote" que vence no prazo. A hora mais antiga
// compensa primeiro. O que vence sem compensar fica "vencido": tem de ser pago em folha com o adicional, e o
// lançamento "Pago em folha" quita primeiro o vencido. Puro (sem banco) para dar para testar.
import { somarDias } from "./calculo";

export type RegrasBanco = {
  tipoAcordo: "individual" | "coletivo";
  prazoMeses: number;
  limitePositivoMin: number;
  limiteNegativoMin: number;
  adicionalPct: number;
  /** Data de implantação: horas de antes dela ganham o prazo inteiro a partir dela (não vencem para trás). */
  vigenteDesde: string | null;
  observacao: string | null;
  atualizadoEm: string | null;
};

export const REGRAS_PADRAO: RegrasBanco = {
  tipoAcordo: "individual",
  prazoMeses: 6,
  limitePositivoMin: 40 * 60,
  limiteNegativoMin: 20 * 60,
  adicionalPct: 50,
  vigenteDesde: null,
  observacao: null,
  atualizadoEm: null,
};

export const PRAZO_MAXIMO = { individual: 6, coletivo: 12 } as const;
export const ACORDO_LABEL = { individual: "Acordo individual escrito (até 6 meses)", coletivo: "Acordo ou convenção coletiva (até 12 meses)" } as const;

export type EventoBanco = { data: string; minutos: number; pagamento?: boolean };
export type Lote = { origem: string; vence: string; minutos: number; original: number };
export type Vencimentos = {
  lotes: Lote[];
  /** Horas que passaram do prazo sem compensar: pagar com o adicional. */
  vencidas: number;
  /** Horas que o funcionário deve (débito maior que as horas guardadas). */
  devendo: number;
  /** Lotes que vencem nos próximos 30 dias. */
  aVencer30: number;
  proximo: Lote | null;
  diasProximo: number | null;
};

const fimDoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** Soma meses a uma data AAAA-MM-DD. Último dia do mês continua último dia (31/01 + 1 = 28/02; 28/02 + 1 = 31/03). */
export function somarMeses(data: string, meses: number): string {
  const [a, m, d] = data.split("-").map(Number);
  const ultimo = d === fimDoMes(a, m);
  const total = a * 12 + (m - 1) + meses;
  const na = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = ultimo ? fimDoMes(na, nm) : Math.min(d, fimDoMes(na, nm));
  return `${na}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

export function diasAte(de: string, ate: string) {
  return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
}

/**
 * Calcula, até `hoje`, quanto do saldo está guardado (por lote e vencimento), quanto já venceu e quanto o
 * funcionário deve. Invariante: soma dos lotes + vencidas − devendo = saldo total.
 */
export function calcularVencimentos(eventos: EventoBanco[], regras: Pick<RegrasBanco, "prazoMeses" | "vigenteDesde">, hoje: string): Vencimentos {
  const ordem = eventos
    .filter((e) => e.minutos !== 0)
    .map((e, i) => ({ ...e, data: e.data > hoje ? hoje : e.data, i }))
    // mesma data: crédito antes do débito (a folga do dia pode usar a hora do mesmo dia)
    .sort((a, b) => a.data.localeCompare(b.data) || Number(a.minutos < 0) - Number(b.minutos < 0) || a.i - b.i);
  let lotes: Lote[] = [];
  let vencidas = 0;
  let devendo = 0;
  const expirar = (ate: string) => {
    const ficam: Lote[] = [];
    for (const l of lotes) {
      if (l.vence < ate) vencidas += l.minutos;
      else ficam.push(l);
    }
    lotes = ficam;
  };
  const consumirLotes = (n: number) => {
    let falta = n;
    for (const l of lotes) {
      if (!falta) break;
      const usa = Math.min(l.minutos, falta);
      l.minutos -= usa;
      falta -= usa;
    }
    lotes = lotes.filter((l) => l.minutos > 0);
    return falta;
  };
  for (const e of ordem) {
    expirar(e.data);
    if (e.minutos > 0) {
      let resto = e.minutos;
      const quita = Math.min(devendo, resto);
      devendo -= quita;
      resto -= quita;
      if (resto > 0) {
        const base = regras.vigenteDesde && regras.vigenteDesde > e.data ? regras.vigenteDesde : e.data;
        lotes.push({ origem: e.data, vence: somarMeses(base, regras.prazoMeses), minutos: resto, original: resto });
        lotes.sort((a, b) => a.vence.localeCompare(b.vence) || a.origem.localeCompare(b.origem));
      }
      continue;
    }
    let falta = -e.minutos;
    if (e.pagamento) {
      const usa = Math.min(vencidas, falta);
      vencidas -= usa;
      falta -= usa;
    }
    falta = consumirLotes(falta);
    devendo += falta;
  }
  expirar(hoje);
  const limite30 = somarDias(hoje, 30);
  const proximo = lotes[0] ?? null;
  return {
    lotes,
    vencidas,
    devendo,
    aVencer30: lotes.filter((l) => l.vence <= limite30).reduce((s, l) => s + l.minutos, 0),
    proximo,
    diasProximo: proximo ? diasAte(hoje, proximo.vence) : null,
  };
}

/** Horas a pagar já com o adicional (ex.: 10h vencidas com 50% = 15h na folha). */
export const comAdicional = (minutos: number, pct: number) => Math.round(minutos * (1 + pct / 100));

export type AlertaBanco = { tom: "perigo" | "atencao" | "info"; texto: string };

export function alertasBanco(p: { total: number; v: Vencimentos; regras: RegrasBanco; acordo: boolean; fmt: (m: number) => string }): AlertaBanco[] {
  const out: AlertaBanco[] = [];
  if (p.v.vencidas > 0) out.push({ tom: "perigo", texto: `${p.fmt(p.v.vencidas)} vencida(s): pagar em folha com ${p.regras.adicionalPct}% (${p.fmt(comAdicional(p.v.vencidas, p.regras.adicionalPct))}).` });
  if (p.regras.limitePositivoMin && p.total > p.regras.limitePositivoMin) out.push({ tom: "atencao", texto: `Saldo acima do limite de ${p.fmt(p.regras.limitePositivoMin)}: programar folgas.` });
  if (p.regras.limiteNegativoMin && p.total < -p.regras.limiteNegativoMin) out.push({ tom: "perigo", texto: `Devendo mais que o limite de ${p.fmt(p.regras.limiteNegativoMin)}.` });
  if (p.v.aVencer30 > 0) out.push({ tom: "atencao", texto: `${p.fmt(p.v.aVencer30)} vence(m) nos próximos 30 dias: compensar antes.` });
  if (!p.acordo && p.total !== 0) out.push({ tom: "info", texto: "Sem acordo de banco de horas assinado registrado." });
  return out;
}
