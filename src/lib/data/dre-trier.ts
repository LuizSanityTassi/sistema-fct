// DRE: o que vale em vendas, custo e devoluções × o último número que o robô do Trier trouxe, com quem mexeu em cada valor (0376).
// A RLS e a função do histórico deixam ver só Administrador, Financeiro e Contador.
import { dados, lerTudo } from "@/lib/data/consulta";
import { filiaisForaDaDre } from "@/lib/data/dre-contabil";
import { createClient } from "@/lib/supabase/server";

export const LINHAS_TRIER = ["vendas", "custo_mercadoria", "devolucoes"] as const;
export type LinhaTrier = (typeof LINHAS_TRIER)[number];
export const ehLinhaTrier = (v: unknown): v is LinhaTrier => typeof v === "string" && (LINHAS_TRIER as readonly string[]).includes(v);

export type EventoDre = { quando: string; quem: string; tipo: string; antes: number | null; depois: number | null; conta: string | null; motivo: string | null };
export type CelulaTrier = {
  empresa: string;
  filial: string;
  codigo: string;
  nome: string;
  mes: string;
  linha: LinhaTrier;
  /** O que está na DRE; null = a célula não tem valor nenhum. */
  vale: number | null;
  origem: "digitado" | "trier" | "outra" | "vazio";
  trier: number;
  lidoEm: string | null;
  /** igual; diferente do Trier; ou igual porque o robô trocou o que alguém tinha digitado. */
  situacao: "igual" | "diferente" | "trocada";
  /** Do mais novo para o mais antigo. */
  historico: EventoDre[];
};

const chave = (filial: string | null, competencia: string, linha: string) => `${filial ?? ""}|${competencia.slice(0, 7)}|${linha}`;
const agrupar = <T>(lista: T[], de: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of lista) m.set(de(x), [...(m.get(de(x)) ?? []), x]);
  return m;
};

async function daEmpresa(empresa: string, meses: string[], fora: Set<string>): Promise<CelulaTrier[]> {
  const supabase = await createClient();
  const competencias = meses.map((m) => `${m}-01`).sort();
  const [doTrier, naDre, eventos] = await Promise.all([
    lerTudo((de, ate) =>
      supabase.from("dre_trier_valores").select("branch_id, competencia, linha, valor, lido_em, branches(codigo, nome)").eq("empresa", empresa).in("competencia", competencias).order("competencia").order("linha").order("branch_id").range(de, ate),
    ),
    lerTudo((de, ate) =>
      supabase.from("dre_contabil").select("branch_id, competencia, linha, valor, manual, origem").eq("empresa", empresa).in("competencia", competencias).in("linha", [...LINHAS_TRIER]).not("branch_id", "is", null).order("id").range(de, ate),
    ),
    dados(supabase.rpc("dre_historico", { p_empresa: empresa, p_de: competencias[0], p_ate: competencias.at(-1)! })),
  ]);
  const valores = agrupar(naDre, (v) => chave(v.branch_id, v.competencia, v.linha));
  const historicos = agrupar(eventos, (e) => chave(e.branch_id, e.competencia, e.linha));
  return doTrier.flatMap((t) => {
    if (!ehLinhaTrier(t.linha) || fora.has(t.branch_id)) return [];
    const k = chave(t.branch_id, t.competencia, t.linha);
    const v = valores.get(k) ?? [];
    const historico = (historicos.get(k) ?? []).map(({ quando, quem, tipo, antes, depois, conta, motivo }) => ({ quando, quem, tipo, antes, depois, conta, motivo }));
    const vale = v.length ? Math.round(v.reduce((s, x) => s + Number(x.valor), 0) * 100) / 100 : null;
    const trier = Number(t.valor);
    const origem = !v.length ? "vazio" : v.some((x) => x.manual && !x.origem) ? "digitado" : v.every((x) => x.origem === "trier") ? "trier" : "outra";
    const diferente = Math.abs((vale ?? 0) - trier) >= 0.005;
    // só o último acontecimento conta: se depois da troca alguém digitou ou voltou ao Trier, já foi decidido
    const trocada = !diferente && historico[0]?.tipo === "trier" && Math.abs((historico[0].antes ?? 0) - trier) >= 0.005;
    return [{ empresa, filial: t.branch_id, codigo: t.branches?.codigo ?? "?", nome: t.branches?.nome ?? "", mes: t.competencia.slice(0, 7), linha: t.linha, vale, origem, trier, lidoEm: t.lido_em, situacao: diferente ? "diferente" : trocada ? "trocada" : "igual", historico } as const];
  });
}

/** Todas as células que o Trier já leu nestes meses ("aaaa-mm"), de uma ou mais empresas. Filial fora da DRE não recebe valor: não entra. */
export async function conferenciaTrier(empresas: string[], meses: string[]): Promise<CelulaTrier[]> {
  if (!meses.length) return [];
  const fora = await filiaisForaDaDre();
  return (await Promise.all(empresas.map((e) => daEmpresa(e, meses, fora)))).flat();
}
