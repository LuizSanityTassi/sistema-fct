// Fila de chamados de um setor (TI, Manutenção…): os números do painel e os chamados em aberto por prioridade.
// Tudo pela RLS: cada setor só lê os chamados da categoria que atende (administrador lê todos).
import type { CategoriaChamado } from "@/lib/chamados/rotulos";
import { createClient } from "@/lib/supabase/server";

export async function resumoFilaSetor(categoria: CategoriaChamado) {
  const supabase = await createClient();
  const limite = Date.now() - 30 * 86_400_000;
  // só o que entra na conta: os em aberto e os resolvidos nos últimos 30 dias (o banco devolve no máximo 1000 por vez)
  const lerLote = (de: number) =>
    supabase
      .from("tickets")
      .select("id, status, prioridade, responsavel, subcategoria, created_at, resolved_at, unidade:branches(id, codigo, nome)")
      .eq("categoria", categoria)
      .or(`status.not.in.(resolvido,cancelado),and(status.eq.resolvido,resolved_at.gte.${new Date(limite).toISOString()})`)
      .order("id")
      .range(de, de + 999);
  const data: NonNullable<Awaited<ReturnType<typeof lerLote>>["data"]> = [];
  for (let de = 0; ; de += 1000) {
    const lote = await lerLote(de);
    if (lote.error) throw lote.error;
    data.push(...lote.data);
    if (lote.data.length < 1000) break;
  }
  const r = {
    abertos: 0,
    semResponsavel: 0,
    urgentes: 0,
    criticos: 0,
    aguardando: 0,
    aguardandoTerceiro: 0,
    acessosPendentes: 0,
    resolvidos30: 0,
    horasMedias: null as number | null,
  };
  const porLoja = new Map<string, { id: string | null; codigo: string; nome: string; abertos: number; urgentes: number }>();
  let somaHoras = 0;
  for (const t of data) {
    const encerrado = t.status === "resolvido" || t.status === "cancelado";
    if (!encerrado) {
      const urgente = t.prioridade === "alta" || t.prioridade === "critica";
      r.abertos += 1;
      if (!t.responsavel) r.semResponsavel += 1;
      if (urgente) r.urgentes += 1;
      if (t.prioridade === "critica") r.criticos += 1;
      if (t.status === "aguardando_usuario" || t.status === "aguardando_terceiro") r.aguardando += 1;
      if (t.status === "aguardando_terceiro") r.aguardandoTerceiro += 1;
      if (t.subcategoria === "acesso") r.acessosPendentes += 1;
      const chave = t.unidade?.id ?? "-";
      const loja = porLoja.get(chave) ?? { id: t.unidade?.id ?? null, codigo: t.unidade?.codigo ?? "Sem unidade", nome: t.unidade?.nome ?? "", abertos: 0, urgentes: 0 };
      loja.abertos += 1;
      if (urgente) loja.urgentes += 1;
      porLoja.set(chave, loja);
    }
    if (t.status === "resolvido" && t.resolved_at && Date.parse(t.resolved_at) >= limite) {
      r.resolvidos30 += 1;
      somaHoras += (Date.parse(t.resolved_at) - Date.parse(t.created_at)) / 3_600_000;
    }
  }
  if (r.resolvidos30 > 0) r.horasMedias = Math.round(somaHoras / r.resolvidos30);
  return {
    ...r,
    porLoja: [...porLoja.values()].sort((a, b) => b.abertos - a.abertos || b.urgentes - a.urgentes || a.codigo.localeCompare(b.codigo, "pt-BR")),
  };
}

export async function filaSetor(categoria: CategoriaChamado, limite = 10) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tickets")
    .select("id, numero, titulo, prioridade, status, subcategoria, created_at, unidade:branches(codigo), quem_atende:profiles!tickets_responsavel_fkey(nome)")
    .eq("categoria", categoria)
    .not("status", "in", "(resolvido,cancelado)")
    .order("prioridade", { ascending: false }) // enum: baixa < normal < alta < critica
    .order("created_at", { ascending: true })
    .limit(limite);
  if (error) throw error;
  return data;
}

/** "36 h" até dois dias; depois em dias. */
export const descreverHorasMedias = (horas: number | null) => (horas === null ? null : `tempo médio ${horas < 48 ? `${horas} h` : `${Math.round(horas / 24)} dias`}`);
