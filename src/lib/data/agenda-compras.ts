// Agenda de compras: as agendas, o histórico e o pedido sugerido (da foto do Click). Lê com a sessão de quem abre a
// tela: o banco filtra (compras, administrador e o diretor de compras).
import { situacaoDaAgenda, type SituacaoCalculada } from "@/lib/compras/agenda";
import type { Database, Json } from "@/lib/supabase/types";
import { createClient } from "@/lib/supabase/server";

export type Agenda = Database["public"]["Tables"]["cmp_agenda"]["Row"];
export type RegistroDaAgenda = Database["public"]["Tables"]["cmp_agenda_registros"]["Row"];
export type ResumoSugestao = { itens: number; unidades: number; valor: number; lojas: number; perda: number; dataFoto: string | null };
export type AgendaNaLista = Agenda & { calc: SituacaoCalculada; sugestao: ResumoSugestao | null };
export type ItemSugerido = Database["public"]["Functions"]["cmp_pedido_sugerido"]["Returns"][number];

const num = (v: unknown) => Number(v ?? 0) || 0;

/** As agendas (ativas ou todas) com a próxima compra e o resumo do pedido sugerido de cada uma. */
export async function listarAgendas(hoje: string, o: { inativas?: boolean } = {}): Promise<AgendaNaLista[]> {
  const supabase = await createClient();
  let q = supabase.from("cmp_agenda").select("*").order("nome");
  if (!o.inativas) q = q.eq("ativo", true);
  const { data: agendas, error } = await q;
  if (error) throw new Error(`Não consegui ler a agenda: ${error.message}`);
  if (!agendas?.length) return [];
  const { data: regs } = await supabase
    .from("cmp_agenda_registros")
    .select("agenda_id, acao, data, nova_data, criado_em")
    .in("agenda_id", agendas.map((a) => a.id))
    .order("criado_em", { ascending: false })
    .limit(20_000);
  const porAgenda = new Map<string, NonNullable<typeof regs>>();
  for (const r of regs ?? []) porAgenda.set(r.agenda_id, [...(porAgenda.get(r.agenda_id) ?? []), r]);
  const comCalc = agendas.map((a) => ({ ...a, calc: situacaoDaAgenda(a, porAgenda.get(a.id) ?? [], hoje) }));

  const ativas = comCalc.filter((a) => a.ativo);
  const sugestoes = new Map<string, ResumoSugestao>();
  if (ativas.length) {
    const { data } = await supabase.rpc("cmp_agenda_resumo", {
      p_pedidos: ativas.map((a) => ({ id: a.id, fabricantes: a.fabricantes, dias: a.calc.cobertura })) as unknown as Json,
    });
    for (const s of data ?? [])
      sugestoes.set(s.agenda_id, { itens: num(s.itens), unidades: num(s.unidades), valor: num(s.valor), lojas: num(s.lojas), perda: num(s.perda), dataFoto: s.data_foto ?? null });
  }
  return comCalc.map((a) => ({ ...a, sugestao: a.ativo ? (sugestoes.get(a.id) ?? { itens: 0, unidades: 0, valor: 0, lojas: 0, perda: 0, dataFoto: null }) : null }));
}

/** Uma agenda com o histórico (mais recente primeiro) e a situação de hoje. */
export async function obterAgenda(id: string, hoje: string) {
  const supabase = await createClient();
  const [{ data: agenda }, { data: registros }] = await Promise.all([
    supabase.from("cmp_agenda").select("*").eq("id", id).maybeSingle(),
    supabase.from("cmp_agenda_registros").select("*").eq("agenda_id", id).order("criado_em", { ascending: false }).limit(500),
  ]);
  if (!agenda) return null;
  return { agenda, registros: registros ?? [], calc: situacaoDaAgenda(agenda, registros ?? [], hoje) };
}

/** O pedido sugerido, loja × produto (o banco calcula: venda do dia × dias − estoque − pendente). */
export async function pedidoSugerido(fabricantes: string[], dias: number, filial: number | null) {
  const supabase = await createClient();
  const linhas: ItemSugerido[] = [];
  // o banco devolve de 1.000 em 1.000
  for (let de = 0; de < 60_000; de += 1000) {
    const { data, error } = await supabase
      .rpc("cmp_pedido_sugerido", { p_fabricantes: fabricantes, p_dias: dias, ...(filial !== null ? { p_filial: filial } : {}) })
      .order("filial")
      .order("cdprod")
      .range(de, de + 999);
    if (error) throw new Error(`Não consegui calcular o pedido sugerido: ${error.message}`);
    linhas.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return linhas.map((l) => ({
    ...l,
    qtd: num(l.qtd),
    pendente: num(l.pendente),
    demanda_un: num(l.demanda_un),
    necessidade: num(l.necessidade),
    sugerido: num(l.sugerido),
    custo_un: l.custo_un === null ? null : num(l.custo_un),
    valor: num(l.valor),
    perda: num(l.perda),
    qtd_maxima: l.qtd_maxima === null ? null : num(l.qtd_maxima),
  }));
}

/** Os fabricantes do Click para o formulário, com a agenda ativa em que cada um já está. */
export async function opcoesDeFabricantes() {
  const supabase = await createClient();
  const [fabs, { data: agendas }] = await Promise.all([fabricantesDoClick(), supabase.from("cmp_agenda").select("nome, fabricantes").eq("ativo", true)]);
  const emAgenda = new Map<string, string>();
  for (const a of agendas ?? []) for (const f of a.fabricantes) emAgenda.set(f, a.nome);
  return fabs.map((f) => ({ fabricante: f.fabricante, produtos: f.produtos, lojas: f.lojas, comprador: f.comprador, agenda: emAgenda.get(f.fabricante) ?? null }));
}

/** Os fabricantes da foto do Click (para montar a agenda), do que mais vende para o que menos vende. */
export async function fabricantesDoClick() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("cmp_fabricantes_click");
  return (data ?? []).map((f) => ({ fabricante: f.fabricante, produtos: num(f.produtos), lojas: num(f.lojas), demanda: num(f.demanda), perda: num(f.perda), comprador: f.comprador ?? "" }));
}
