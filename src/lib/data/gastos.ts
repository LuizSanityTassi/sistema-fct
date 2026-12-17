// Gastos dos chamados de manutenção. Tudo pela RLS: só admin, Manutenção e Equipe de manutenção leem.
import { ehUuid } from "@/lib/data/filiais";
import { limitesDoMes, mesAtual, SECAO_GASTO_LABEL, type SecaoGasto } from "@/lib/chamados/gastos";
import { createClient } from "@/lib/supabase/server";

export type FiltrosGastos = { mes: string; regional?: string; filial?: string };

export function lerFiltrosGastos(sp: Record<string, string | string[] | undefined>): FiltrosGastos {
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const mes = s("mes");
  return {
    mes: /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) ? mes : mesAtual(),
    regional: s("regional") || undefined,
    filial: ehUuid(s("filial")) ? s("filial") : undefined,
  };
}

export async function listarGastos(ticketId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ticket_gastos")
    .select("id, secao, descricao, valor, data_gasto, created_at, autor:profiles(nome)")
    .eq("ticket_id", ticketId)
    .order("data_gasto", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data.map((g) => ({ ...g, secao: g.secao as SecaoGasto, valor: Number(g.valor) }));
}

export type GastoChamado = Awaited<ReturnType<typeof listarGastos>>[number];

/** Lojas com a regional, para os filtros do painel. */
export async function listarLojasComRegional() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("branches").select("id, codigo, nome, regional").order("codigo");
  if (error) throw error;
  return data;
}

/** Total gasto no mês (pela data do gasto), com corte por regional e filial. */
export async function resumoGastosMes(f: FiltrosGastos) {
  const { de, ate } = limitesDoMes(f.mes);
  const supabase = await createClient();
  // o PostgREST devolve no máximo 1000 linhas por chamada: lê o mês em lotes
  const LOTE = 1000;
  const data = [];
  for (let inicio = 0; ; inicio += LOTE) {
    const { data: lote, error } = await supabase
      .from("ticket_gastos")
      .select("valor, secao, ticket:tickets(id, numero, branch_id, unidade:branches(id, codigo, nome, regional))")
      .gte("data_gasto", de)
      .lt("data_gasto", ate)
      .order("created_at")
      .order("id")
      .range(inicio, inicio + LOTE - 1);
    if (error) throw error;
    data.push(...lote);
    if (lote.length < LOTE) break;
  }

  let total = 0;
  let quantidade = 0;
  const porSecao: Record<SecaoGasto, number> = { compra_material: 0, terceirizado: 0, troca_equipamento: 0 };
  const porLoja = new Map<string, { codigo: string; nome: string; total: number }>();
  const chamados = new Set<string>();
  for (const g of data) {
    const un = g.ticket?.unidade ?? null;
    if (f.filial && un?.id !== f.filial) continue;
    if (f.regional && un?.regional !== f.regional) continue;
    const v = Number(g.valor);
    total += v;
    quantidade += 1;
    if (g.ticket) chamados.add(g.ticket.id);
    if (g.secao in SECAO_GASTO_LABEL) porSecao[g.secao as SecaoGasto] += v;
    const chave = un?.id ?? "-";
    const l = porLoja.get(chave) ?? { codigo: un?.codigo ?? "Sem unidade", nome: un?.nome ?? "", total: 0 };
    l.total += v;
    porLoja.set(chave, l);
  }
  return {
    total,
    quantidade,
    chamados: chamados.size,
    porSecao,
    porLoja: [...porLoja.entries()].map(([id, l]) => ({ id, ...l })).sort((a, b) => b.total - a.total),
  };
}
