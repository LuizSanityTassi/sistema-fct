// Fila de chamados de um setor (TI, Manutenção…): os números do painel e os chamados em aberto por prioridade.
// Tudo pela RLS: cada setor só lê os chamados da categoria que atende (administrador lê todos). Os critérios são os da lista
// de chamados (src/lib/chamados/situacoes.ts): cada número do painel abre a lista com a mesma quantidade.
import type { CategoriaChamado } from "@/lib/chamados/rotulos";
import { ehUrgente, filtrarSituacao, naSituacao, type LinhaChamado } from "@/lib/chamados/situacoes";
import { lerTudo } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";

const COLUNAS = "id, status, prioridade, responsavel, subcategoria, created_at, resolved_at, primeira_resposta_em, prazo_desde, unidade:branches(id, codigo, nome)";
type LinhaFila = LinhaChamado & { id: string; subcategoria: string | null; unidade: { id: string; codigo: string; nome: string } | null };

export async function resumoFilaSetor(categoria: CategoriaChamado) {
  const supabase = await createClient();
  const agora = Date.now();
  // só o que o painel usa: os que estão em aberto e os resolvidos no mês corrido (o histórico inteiro não precisa vir)
  const ler = (situacao: "abertos" | "resolvidos_30") =>
    lerTudo<LinhaFila>((de, ate) => filtrarSituacao(supabase.from("tickets").select(COLUNAS).eq("categoria", categoria), situacao, agora).order("id").range(de, ate));
  const [abertos, resolvidos] = await Promise.all([ler("abertos"), ler("resolvidos_30")]);

  const contar = (cond: (t: LinhaFila) => boolean) => abertos.filter(cond).length;
  const porLoja = new Map<string, { id: string | null; codigo: string; nome: string; abertos: number; urgentes: number }>();
  for (const t of abertos) {
    const chave = t.unidade?.id ?? "-";
    const loja = porLoja.get(chave) ?? { id: t.unidade?.id ?? null, codigo: t.unidade?.codigo ?? "Sem unidade", nome: t.unidade?.nome ?? "", abertos: 0, urgentes: 0 };
    loja.abertos += 1;
    if (ehUrgente(t.prioridade)) loja.urgentes += 1;
    porLoja.set(chave, loja);
  }
  const horas = resolvidos.map((t) => (Date.parse(t.resolved_at!) - Date.parse(t.created_at)) / 3_600_000);
  return {
    abertos: abertos.length,
    semResponsavel: contar((t) => naSituacao("sem_responsavel", t, agora)),
    urgentes: contar((t) => ehUrgente(t.prioridade)),
    criticos: contar((t) => t.prioridade === "critica"),
    aguardando: contar((t) => naSituacao("aguardando", t, agora)),
    aguardandoTerceiro: contar((t) => t.status === "aguardando_terceiro"),
    acessosPendentes: contar((t) => t.subcategoria === "acesso"),
    resolvidos30: resolvidos.length,
    horasMedias: horas.length ? Math.round(horas.reduce((s, h) => s + h, 0) / horas.length) : null,
    porLoja: [...porLoja.values()].sort((a, b) => b.abertos - a.abertos || b.urgentes - a.urgentes || a.codigo.localeCompare(b.codigo, "pt-BR")),
  };
}

export async function filaSetor(categoria: CategoriaChamado, limite = 10) {
  const supabase = await createClient();
  const { data, error } = await filtrarSituacao(
    supabase
      .from("tickets")
      .select("id, numero, titulo, prioridade, status, subcategoria, created_at, unidade:branches(codigo), quem_atende:profiles!tickets_responsavel_fkey(nome)")
      .eq("categoria", categoria),
    "abertos",
  )
    .order("prioridade", { ascending: false }) // enum: baixa < normal < alta < critica
    .order("created_at", { ascending: true })
    .limit(limite);
  if (error) throw error;
  return data;
}

/** "36 h" até dois dias; depois em dias. */
export const descreverHorasMedias = (horas: number | null) => (horas === null ? null : `tempo médio ${horas < 48 ? `${horas} h` : `${Math.round(horas / 24)} dias`}`);
