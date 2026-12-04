// Metas dos indicadores comerciais (CRM, unidades por sacola, ticket médio e alta rentabilidade), para a rede e por
// filial, mês a mês. A meta da rede vale para a filial que não tem meta própria. Regra da tabela: admin, financeiro e
// coordenador veem tudo; gerente a rede e as lojas dele; só admin e financeiro gravam.
import { crmPorLoja, crmPorVendedor, indiceCrm, somarCrm } from "@/lib/data/crm";
import { ehTele, somar, vendasPorFilial } from "@/lib/data/vendas";
import { createClient } from "@/lib/supabase/server";

export const INDICADORES_META = [
  { chave: "crm", rotulo: "CRM", titulo: "CRM (índice de fidelização)", unidade: "%", casas: 1, max: 100, dica: "vendas fidelizadas ÷ vendas (Bunker)" },
  { chave: "sacola", rotulo: "Unid. por sacola", titulo: "Unidades por sacola", unidade: "un", casas: 2, max: 50, dica: "unidades ÷ atendimentos (Trier)" },
  { chave: "ticket", rotulo: "Ticket médio", titulo: "Ticket médio", unidade: "R$", casas: 2, max: 100_000, dica: "venda ÷ atendimentos (Trier)" },
  { chave: "alta_rent", rotulo: "Alta rentab.", titulo: "Alta rentabilidade (G113)", unidade: "%", casas: 1, max: 100, dica: "% da venda no grupo 113 do Trier" },
] as const;
export type IndicadorMeta = (typeof INDICADORES_META)[number]["chave"];
export const ehIndicadorMeta = (v: string): v is IndicadorMeta => INDICADORES_META.some((i) => i.chave === v);

/** escopo = "rede" ou o branch_id da filial. */
export const chaveMetaInd = (escopo: string, indicador: IndicadorMeta) => `${escopo}|${indicador}`;

/** Metas do mês: "escopo|indicador" → valor. */
export async function metasIndicadoresDoMes(mes: string): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("vendas_metas_indicadores").select("escopo, indicador, valor").eq("mes", mes).range(0, 4999);
  if (error) throw new Error(`Não consegui ler as metas dos indicadores: ${error.message}`);
  return new Map((data ?? []).map((m) => [`${m.escopo}|${m.indicador}`, Number(m.valor)]));
}

/** Meta que vale para a filial: a dela ou, sem meta própria, a da rede. */
export function metaQueVale(metas: Map<string, number>, branchId: string, indicador: IndicadorMeta): { valor: number; daRede: boolean } | null {
  const propria = metas.get(chaveMetaInd(branchId, indicador));
  if (propria !== undefined) return { valor: propria, daRede: false };
  const rede = metas.get(chaveMetaInd("rede", indicador));
  return rede === undefined ? null : { valor: rede, daRede: true };
}

export type RealizadoIndicadores = Record<IndicadorMeta, number | null>;
export type LojaIndicadores = { branchId: string; codigo: string; nome: string; regional: string; real: RealizadoIndicadores };

/**
 * O realizado dos 4 indicadores no período, por filial (sem o televendas) e da rede (as filiais que a pessoa vê,
 * somadas). Venda, sacola, ticket e alta rentabilidade do Trier; CRM do Bunker.
 */
export async function realizadoIndicadores(de: string, ate: string): Promise<{ lojas: LojaIndicadores[]; rede: RealizadoIndicadores }> {
  const [vendas, vendedores] = await Promise.all([vendasPorFilial(de, ate), crmPorVendedor(de, ate)]);
  const crmLojas = await crmPorLoja(vendedores);
  const crmPor = new Map(crmLojas.filter((l) => l.branchId).map((l) => [l.branchId as string, l]));
  const lojasVenda = vendas.filter((l) => !ehTele(l));
  const lojas = lojasVenda.map((l) => {
    const c = crmPor.get(l.branchId);
    return { branchId: l.branchId, codigo: l.codigo, nome: l.nome, regional: l.regional, real: { crm: c ? indiceCrm(c) : null, sacola: l.sacola, ticket: l.ticket, alta_rent: l.pctPremium } };
  });
  const t = somar(lojasVenda);
  const crmRede = indiceCrm(somarCrm(crmLojas));
  return { lojas, rede: { crm: crmRede, sacola: t.sacola, ticket: t.ticket, alta_rent: t.pctPremium } };
}
