import { contar, dados } from "@/lib/data/consulta";
import { ehUuid } from "@/lib/data/filiais";
import { createClient } from "@/lib/supabase/server";
import { PRIORIDADE_LABEL, type CategoriaChamado, type PrioridadeChamado } from "@/lib/chamados/rotulos";
import { ehFiltroSituacao, filtrarSituacao, type FiltroSituacao, type Situacao } from "@/lib/chamados/situacoes";
import { ehChaveDe, lerPagina, termoDeBusca } from "@/lib/validacao/parametros";

export const TAMANHO_PAGINA = 25;

export type VisaoChamados = "todos" | "meus" | "atendo";
export type FiltrosChamados = {
  q?: string;
  visao: VisaoChamados;
  /** Situação ou grupo de situações (src/lib/chamados/situacoes.ts). */
  status: FiltroSituacao;
  /** Setores que atendem (vários ao mesmo tempo). */
  categoria: CategoriaChamado[];
  /** tipos do chamado (tickets.subcategoria), ex.: "ferias" (vários ao mesmo tempo). */
  tipo: string[];
  /** Prioridades (várias ao mesmo tempo). */
  prioridade: PrioridadeChamado[];
  /** Unidades (vários ao mesmo tempo). */
  filial: string[];
  pagina: number;
};

/** Lê um parâmetro que pode vir repetido (?a=1&a=2) ou separado por vírgula (?a=1,2). */
function lerLista(sp: Record<string, string | string[] | undefined>, k: string): string[] {
  const bruto = sp[k];
  const partes = (Array.isArray(bruto) ? bruto : [bruto ?? ""]).flatMap((v) => v.split(","));
  return [...new Set(partes.map((v) => v.trim()).filter(Boolean))];
}

export function lerFiltrosChamados(sp: Record<string, string | string[] | undefined>): FiltrosChamados {
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const visao = s("visao");
  // ?sla=estourado é o endereço antigo do cartão de SLA (links salvos continuam valendo)
  const status = s("sla") === "estourado" ? "sla_estourado" : s("status");
  return {
    q: s("q") || undefined,
    visao: visao === "meus" || visao === "atendo" ? visao : "todos",
    status: ehFiltroSituacao(status) ? status : "abertos",
    categoria: lerLista(sp, "categoria").filter((c) => /^[a-z_]{2,40}$/.test(c)) as CategoriaChamado[],
    tipo: lerLista(sp, "tipo").filter((t) => /^[a-z_]{2,40}$/.test(t)),
    prioridade: lerLista(sp, "prioridade").filter((p) => ehChaveDe(PRIORIDADE_LABEL, p)),
    filial: lerLista(sp, "filial").filter(ehUuid),
    pagina: lerPagina(sp.pagina),
  };
}

const SELECAO_LISTA =
  "id, numero, titulo, categoria, subcategoria, prioridade, status, created_at, updated_at, resolved_at, primeira_resposta_em, branch_id, solicitante, responsavel, unidade:branches(id, codigo, nome), quem_abriu:profiles!tickets_solicitante_fkey(id, nome), quem_atende:profiles!tickets_responsavel_fkey(id, nome)";

export async function listarChamados(f: FiltrosChamados, usuarioId: string) {
  const supabase = await createClient();
  const de = (f.pagina - 1) * TAMANHO_PAGINA;
  let consulta = supabase.from("tickets").select(SELECAO_LISTA, { count: "exact" });
  if (f.visao === "meus") consulta = consulta.eq("solicitante", usuarioId);
  if (f.visao === "atendo") consulta = consulta.eq("responsavel", usuarioId);
  consulta = filtrarSituacao(consulta, f.status);
  if (f.categoria.length) consulta = consulta.in("categoria", f.categoria);
  if (f.tipo.length) consulta = consulta.in("subcategoria", f.tipo);
  if (f.prioridade.length) consulta = consulta.in("prioridade", f.prioridade);
  if (f.filial.length) consulta = consulta.in("branch_id", f.filial);
  // "#123" e "123" procuram pelo número do chamado
  const termo = termoDeBusca(f.q).replace(/^#\s*/, "");
  if (/^\d{1,9}$/.test(termo)) consulta = consulta.eq("numero", Number(termo));
  else if (termo) consulta = consulta.ilike("titulo", `%${termo}%`);
  const { data, error, count } = await consulta
    .order("updated_at", { ascending: false })
    .order("numero", { ascending: false })
    .range(de, de + TAMANHO_PAGINA - 1);
  if (error) throw error;
  const total = count ?? 0;
  return { itens: data, total, pagina: f.pagina, paginas: Math.max(1, Math.ceil(total / TAMANHO_PAGINA)) };
}

export type ChamadoLista = Awaited<ReturnType<typeof listarChamados>>["itens"][number];

/** Situações com cartão no topo da lista, na ordem em que aparecem. */
export const CARTOES_CHAMADOS = ["sla_estourado", "sem_responsavel", "em_andamento", "aguardando", "resolvidos_30"] as const satisfies readonly Situacao[];

/**
 * Contadores do topo (só o que o usuário enxerga pelo RLS). Quem conta é o banco, com o mesmo filtro que a lista usa: o
 * número não depende de quantas linhas vieram e é sempre o tamanho da lista que o cartão abre.
 */
export async function resumoChamados() {
  const supabase = await createClient();
  const contagens = await Promise.all(
    CARTOES_CHAMADOS.map(async (situacao) => [situacao, await contar(filtrarSituacao(supabase.from("tickets").select("id", { count: "exact", head: true }), situacao))] as const),
  );
  return Object.fromEntries(contagens) as Record<(typeof CARTOES_CHAMADOS)[number], number>;
}

export async function obterChamado(id: string) {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tickets")
    .select(`${SELECAO_LISTA}, descricao`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export type ChamadoDetalhe = NonNullable<Awaited<ReturnType<typeof obterChamado>>>;

export type ItemLinhaDoTempo = {
  id: string;
  tipo: "comentario" | "historico" | "anexo";
  quando: string;
  autor: string | null;
  texto?: string;
  acao?: string;
  de?: string | null;
  para?: string | null;
  anexo?: { id: string; nome: string };
};

/** Comentários, mudanças e anexos do chamado em ordem cronológica. */
export async function linhaDoTempo(ticketId: string): Promise<ItemLinhaDoTempo[]> {
  const supabase = await createClient();
  const [c, h, a] = await Promise.all([
    supabase
      .from("ticket_comments")
      .select("id, comentario, created_at, autor:profiles(nome)")
      .eq("ticket_id", ticketId),
    supabase
      .from("ticket_history")
      .select("id, acao, de, para, created_at, autor:profiles(nome)")
      .eq("ticket_id", ticketId),
    supabase
      .from("ticket_attachments")
      .select("id, nome, created_at, autor:profiles(nome)")
      .eq("ticket_id", ticketId),
  ]);
  if (c.error) throw c.error;
  if (h.error) throw h.error;
  if (a.error) throw a.error;
  const itens: ItemLinhaDoTempo[] = [
    ...c.data.map((x) => ({ id: x.id, tipo: "comentario" as const, quando: x.created_at, autor: x.autor?.nome ?? null, texto: x.comentario })),
    ...h.data.map((x) => ({ id: x.id, tipo: "historico" as const, quando: x.created_at, autor: x.autor?.nome ?? null, acao: x.acao, de: x.de, para: x.para })),
    ...a.data.map((x) => ({ id: x.id, tipo: "anexo" as const, quando: x.created_at, autor: x.autor?.nome ?? null, anexo: { id: x.id, nome: x.nome } })),
  ];
  return itens.sort((x, y) => x.quando.localeCompare(y.quando));
}

/** Quem pode receber um chamado: conta ativa de administrador (inclusive pela marcação), da TI, dos setores ou da Equipe de manutenção. */
const atendentes = (supabase: Awaited<ReturnType<typeof createClient>>) =>
  supabase
    .from("profiles")
    .select("id, nome, papel")
    .or("papel.in.(admin,ti,rh,financeiro,manutencao,compras,marketing),admin_sistema.eq.true,equipe_manutencao.eq.true")
    .eq("ativo", true);

/** Pessoas para "Atribuir a". Vazio para quem não enxerga os perfis; falha de leitura é exceção. */
export const listarAtendentes = async () => dados(atendentes(await createClient()).order("nome"));

/** A pessoa escolhida, se ainda puder receber chamado (a mesma regra da lista: a tela pode estar aberta há horas). */
export const obterAtendente = async (id: string) => dados(atendentes(await createClient()).eq("id", id).maybeSingle());
