// Movimentos de caixa do Trier ("Movimentos Caixa Balcão", Rel_0047, saída XLS): leitura e gravação (só servidor).
// O Excel vem assim (amostra F422 27/11/2026):
//   cabeçalho do relatório (filtros) → linha de títulos "Data | Hora | Valor | Tipo | Moeda | Operador Caixa" →
//   "Histórico: | 2 | RETIRADA DE CAIXA P/ DEPOSITO" (abre um grupo) → uma linha por movimento (data e hora como número
//   do Excel, valor, S/E, DINHEIRO, operador) seguida de "Observação: | texto" → "Total Histórico" / "Total Geral".
// Retirada = saída (S) de histórico de retirada de caixa.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buscarMovimentosCaixaTrier, type PedidoCaixaTrier } from "@/lib/conciliacao/trier-robo";
import type { CredenciaisTrier } from "@/lib/integracoes/segredos";
import type { Database, Json } from "@/lib/supabase/types";
import { dataDoExcel } from "./diferencas";
import { filiaisDoTrier, matrizDoXlsx } from "./coleta";

type Cliente = SupabaseClient<Database>;

export type MovimentoCaixa = {
  data: string;
  hora: string | null;
  numero_caixa: number | null;
  valor: number;
  tipo: string;
  moeda: string | null;
  operador: string | null;
  historico_cod: number | null;
  historico: string | null;
  observacao: string | null;
};

const txt = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" ? String(v) : "");
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string") return null;
  let s = v.trim().replace(/\s/g, "").replace(/^R\$/i, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};

/** Hora do Excel (fração do dia, ex.: 25569.668182 → 16:02:11) ou "hh:mm[:ss]". */
function horaDoExcel(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    const seg = Math.round((v - Math.floor(v)) * 86_400) % 86_400;
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(Math.floor(seg / 3600))}:${p(Math.floor((seg % 3600) / 60))}:${p(seg % 60)}`;
  }
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(txt(v));
  return m ? `${m[1].padStart(2, "0")}:${m[2]}:${m[3] ?? "00"}` : null;
}

/** Lê o Excel do Rel_0047 e devolve os movimentos. Sem a linha de títulos, avisa (o formato mudou). */
export function lerMovimentosCaixa(linhas: unknown[][]): MovimentoCaixa[] {
  const iTitulo = linhas.findIndex((r) => r.some((c) => txt(c) === "Data") && r.some((c) => txt(c) === "Valor") && r.some((c) => /^Hora$/i.test(txt(c))));
  if (iTitulo < 0) {
    if (linhas.some((r) => r.some((c) => /Total Geral/i.test(txt(c))))) return [];
    throw new Error("o relatório Movimentos Caixa Balcão veio num formato que eu não conheço (sem a linha Data / Hora / Valor).");
  }
  const tit = linhas[iTitulo].map(txt);
  const col = (re: RegExp) => tit.findIndex((t) => re.test(t));
  const c = {
    data: col(/^Data$/i),
    hora: col(/^Hora$/i),
    valor: col(/^Valor$/i),
    tipo: col(/^Tipo$/i),
    moeda: col(/^Moeda$/i),
    operador: col(/operador/i),
    caixa: tit.findIndex((t) => /caixa/i.test(t) && !/operador/i.test(t)),
  };
  const out: MovimentoCaixa[] = [];
  let histCod: number | null = null;
  let hist: string | null = null;
  for (let i = iTitulo + 1; i < linhas.length; i++) {
    const r = linhas[i];
    const primeiro = txt(r[0]);
    if (/^Hist[oó]rico:?$/i.test(primeiro)) {
      const resto = r.slice(1);
      histCod = (resto.map(num).find((n) => n !== null) as number | undefined) ?? null;
      hist = resto.map(txt).find((t) => t && num(t) === null) ?? null;
      continue;
    }
    if (/^Total/i.test(primeiro)) continue;
    if (!primeiro && r.some((x) => /^Observa[cç][aã]o:?$/i.test(txt(x)))) {
      const iObs = r.findIndex((x) => /^Observa[cç][aã]o:?$/i.test(txt(x)));
      const obs = r.slice(iObs + 1).map(txt).find((t) => t) ?? null;
      if (out.length && out[out.length - 1].observacao === null) out[out.length - 1].observacao = obs;
      continue;
    }
    const data = dataDoExcel(r[c.data]);
    const valor = num(r[c.valor]);
    if (!data || valor === null) continue;
    out.push({
      data,
      hora: c.hora >= 0 ? horaDoExcel(r[c.hora]) : null,
      numero_caixa: c.caixa >= 0 ? (num(r[c.caixa]) ?? null) : null,
      valor: Math.round(valor * 100) / 100,
      tipo: (c.tipo >= 0 ? txt(r[c.tipo]) : "").toUpperCase().slice(0, 1) || "?",
      moeda: c.moeda >= 0 ? txt(r[c.moeda]) || null : null,
      operador: c.operador >= 0 ? txt(r[c.operador]) || null : null,
      historico_cod: histCod,
      historico: hist,
      observacao: null,
    });
  }
  return out;
}

/** É retirada de caixa para depósito? (saída com histórico de retirada) */
export const ehRetirada = (m: { tipo: string; historico: string | null; historico_cod: number | null }) => m.tipo === "S" && (m.historico_cod === 2 || /RETIRADA/i.test(m.historico ?? ""));

const diaBrasil = (diasAtras = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() - diasAtras * 86_400_000));
const dias = (de: string, ate: string) => {
  const out: string[] = [];
  for (let d = de; d <= ate; d = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) out.push(d);
  return out;
};

/**
 * Busca no Trier os movimentos de caixa de cada filial × dia que falta (ou de novo, com `refazer`), grava cada um
 * assim que chega e devolve o resumo. Sem período: os últimos 3 dias (o de ontem e anteontem podem ter caixa fechando).
 */
export async function coletarMovimentosCaixa(admin: Cliente, cred: CredenciaisTrier, o: { de?: string; ate?: string; refazer?: boolean; prazoMs?: number } = {}) {
  const ate = o.ate ?? diaBrasil(1);
  const de = o.de ?? diaBrasil(3);
  const filiais = await filiaisDoTrier(admin);
  const porNumero = new Map(filiais.map((f) => [f.filial, f]));
  const periodo = dias(de, ate);
  const { data: feitas } = await admin.from("caixa_movimentos_coletas").select("branch_id, dia, erro, coletado_em").gte("dia", de).lte("dia", ate).limit(20000);
  const ok = new Set((feitas ?? []).filter((f) => !f.erro).map((f) => `${f.branch_id}|${f.dia}`));
  // dia recente (até 2 dias atrás) sempre de novo: caixa aberto naquele dia pode ter fechado depois da última busca
  const recente = diaBrasil(2);
  const pedidos: PedidoCaixaTrier[] = [];
  for (const d of [...periodo].reverse()) for (const f of filiais) if (o.refazer || d >= recente || !ok.has(`${f.id}|${d}`)) pedidos.push({ dia: d, filial: f.filial });
  let gravados = 0;
  let movimentos = 0;
  const erros: string[] = [];
  const { restantes, ms } = await buscarMovimentosCaixaTrier(
    cred,
    pedidos,
    async (r) => {
      const f = porNumero.get(r.filial);
      if (!f) return;
      let lista: MovimentoCaixa[] = [];
      let erro = r.erro ?? null;
      if (!erro && r.xlsx) {
        try {
          lista = lerMovimentosCaixa(matrizDoXlsx(r.xlsx));
        } catch (e) {
          erro = e instanceof Error ? e.message : String(e);
        }
      }
      const { error } = await admin.rpc("caixa_movimentos_gravar", { p_branch: f.id, p_dia: r.dia, p_movimentos: lista as unknown as Json, p_erro: erro });
      if (error) erros.push(`${f.codigo} ${r.dia}: ${error.message}`);
      else if (erro) erros.push(`${f.codigo} ${r.dia}: ${erro}`);
      else {
        gravados++;
        movimentos += lista.length;
      }
    },
    o.prazoMs ?? 260_000,
  );
  return { de, ate, pedidos: pedidos.length, gravados, movimentos, faltam: restantes.length, erros: erros.slice(0, 20), ms };
}
