import { dados } from "@/lib/data/consulta";
import { ehUuid } from "@/lib/data/filiais";
import { createClient } from "@/lib/supabase/server";
import type { CategoriaChamado, PrioridadeChamado, StatusChamado } from "@/lib/chamados/rotulos";
import { CATEGORIA_CHAMADO_LABEL, PRIORIDADE_LABEL, STATUS_CHAMADO_LABEL } from "@/lib/chamados/rotulos";
import { ehAbertura, periodoAbertura } from "@/lib/chamados/situacoes";
import { filtroSlaEstourado } from "@/lib/chamados/sla";

export const TAMANHO_PAGINA = 25;

export type VisaoChamados = "todos" | "meus" | "atendo";
/** "andamento" e "aguardando" juntam situações: são os mesmos grupos dos cartões do topo. */
export type StatusFiltro = "abertos" | "andamento" | "aguardando" | "encerrados" | "todos" | StatusChamado;
export const GRUPOS_STATUS: Record<"abertos" | "andamento" | "aguardando" | "encerrados" | "todos", string> = {
  abertos: "Em aberto",
  andamento: "Em andamento",
  aguardando: "Aguardando (solicitante ou terceiro)",
  encerrados: "Encerrados",
  todos: "Todas as situações",
};
export type FiltrosChamados = {
  q?: string;
  visao: VisaoChamados;
  status: StatusFiltro;
  /** Setores que atendem (vários ao mesmo tempo). */
  categoria: CategoriaChamado[];
  /** tipos do chamado (tickets.subcategoria), ex.: "ferias" (vários ao mesmo tempo). */
  tipo: string[];
  /** "urgente" = alta ou crítica. */
  prioridade?: PrioridadeChamado | "urgente";
  /** Só os sem responsável. */
  responsavel?: "sem";
  /** Só os resolvidos nos últimos N dias. */
  dias?: number;
  /** Aberto nos últimos N dias ("30") ou num mês ("2026-12"). */
  abertura?: string;
  /** Unidades (vários ao mesmo tempo). */
  filial: string[];
  /** Só os abertos sem resposta com o prazo de primeira resposta vencido. */
  sla?: "estourado";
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
  const pagina = Number.parseInt(s("pagina"), 10);
  const visao = s("visao");
  const status = s("status");
  const prioridade = s("prioridade");
  const encerrado = ["encerrados", "resolvido", "cancelado"].includes(status);
  return {
    q: s("q") || undefined,
    visao: visao === "meus" || visao === "atendo" ? visao : "todos",
    status: Object.hasOwn(GRUPOS_STATUS, status) || Object.hasOwn(STATUS_CHAMADO_LABEL, status) ? (status as StatusFiltro) : "abertos",
    categoria: lerLista(sp, "categoria").filter((c) => Object.hasOwn(CATEGORIA_CHAMADO_LABEL, c)) as CategoriaChamado[],
    tipo: lerLista(sp, "tipo").filter((t) => /^[a-z_]{2,40}$/.test(t)),
    prioridade: prioridade === "urgente" || Object.hasOwn(PRIORIDADE_LABEL, prioridade) ? (prioridade as PrioridadeChamado | "urgente") : undefined,
    responsavel: s("responsavel") === "sem" ? "sem" : undefined,
    // recortes que vieram de um cartão: caem quando a pessoa troca para uma situação que os contradiz
    dias: status === "resolvido" && /^[1-9]\d{0,2}$/.test(s("dias")) ? Number(s("dias")) : undefined,
    abertura: ehAbertura(s("abertura")) ? s("abertura") : undefined,
    filial: lerLista(sp, "filial").filter(ehUuid),
    sla: s("sla") === "estourado" && !encerrado ? "estourado" : undefined,
    pagina: Number.isFinite(pagina) && pagina > 0 ? Math.min(pagina, 100_000) : 1,
  };
}

const SELECAO_LISTA =
  "id, numero, titulo, categoria, subcategoria, prioridade, status, created_at, updated_at, resolved_at, primeira_resposta_em, prazo_desde, branch_id, solicitante, responsavel, unidade:branches(id, codigo, nome), quem_abriu:profiles!tickets_solicitante_fkey(id, nome), quem_atende:profiles!tickets_responsavel_fkey(id, nome)";

type Recorte = Omit<FiltrosChamados, "pagina">;

/** A mesma consulta serve à lista e à contagem dos cartões: assim o número do cartão é sempre o da lista que ele abre. */
function consultaChamados(supabase: Awaited<ReturnType<typeof createClient>>, f: Recorte, usuarioId: string, soContar = false) {
  let consulta = supabase.from("tickets").select(SELECAO_LISTA, { count: "exact", head: soContar });
  if (f.visao === "meus") consulta = consulta.eq("solicitante", usuarioId);
  if (f.visao === "atendo") consulta = consulta.eq("responsavel", usuarioId);
  if (f.status === "abertos") consulta = consulta.not("status", "in", "(resolvido,cancelado)");
  // reaberto que continua com o responsável também está em andamento
  else if (f.status === "andamento") consulta = consulta.or("status.in.(em_analise,em_atendimento),and(status.eq.aberto,responsavel.not.is.null)");
  else if (f.status === "aguardando") consulta = consulta.in("status", ["aguardando_usuario", "aguardando_terceiro"]);
  else if (f.status === "encerrados") consulta = consulta.in("status", ["resolvido", "cancelado"]);
  else if (f.status !== "todos") consulta = consulta.eq("status", f.status);
  if (f.categoria.length) consulta = consulta.in("categoria", f.categoria);
  if (f.tipo.length) consulta = consulta.in("subcategoria", f.tipo);
  if (f.prioridade === "urgente") consulta = consulta.in("prioridade", ["alta", "critica"]);
  else if (f.prioridade) consulta = consulta.eq("prioridade", f.prioridade);
  if (f.responsavel === "sem") consulta = consulta.is("responsavel", null);
  if (f.dias) consulta = consulta.eq("status", "resolvido").gte("resolved_at", new Date(Date.now() - f.dias * 86_400_000).toISOString());
  if (f.abertura) {
    const { de, antesDe } = periodoAbertura(f.abertura);
    consulta = consulta.gte("created_at", de);
    if (antesDe) consulta = consulta.lt("created_at", antesDe);
  }
  if (f.filial.length) consulta = consulta.in("branch_id", f.filial);
  if (f.sla === "estourado") consulta = consulta.not("status", "in", "(resolvido,cancelado)").is("primeira_resposta_em", null).or(filtroSlaEstourado());
  if (f.q) {
    const termo = f.q.replace(/[%_,().]/g, " ").trim().replace(/^#\s*(?=\d+$)/, "");
    if (termo) {
      // número do chamado: até 9 dígitos (maior que isso não cabe no banco e daria erro)
      consulta = /^\d{1,9}$/.test(termo)
        ? consulta.eq("numero", Number(termo))
        : consulta.ilike("titulo", `%${termo}%`);
    }
  }
  return consulta;
}

export async function listarChamados(f: FiltrosChamados, usuarioId: string) {
  const supabase = await createClient();
  const de = (f.pagina - 1) * TAMANHO_PAGINA;
  const { data, error, count } = await consultaChamados(supabase, f, usuarioId)
    .order("updated_at", { ascending: false })
    .order("id")
    .range(de, de + TAMANHO_PAGINA - 1);
  // página que não existe (endereço antigo ou digitado): volta para a primeira
  if (f.pagina > 1 && (error?.code === "PGRST103" || data?.length === 0)) return listarChamados({ ...f, pagina: 1 }, usuarioId);
  if (error) throw error;
  const total = count ?? 0;
  return { itens: data, total, pagina: f.pagina, paginas: Math.max(1, Math.ceil(total / TAMANHO_PAGINA)) };
}

const TODOS: Recorte = { visao: "todos", status: "abertos", categoria: [], tipo: [], filial: [] };
/** Recorte de cada cartão do topo de /chamados (o link do cartão usa os mesmos parâmetros). */
export const CARTOES_CHAMADOS = {
  slaEstourado: { recorte: { ...TODOS, sla: "estourado" }, href: "/chamados?sla=estourado" },
  semResponsavel: { recorte: { ...TODOS, responsavel: "sem" }, href: "/chamados?responsavel=sem" },
  emAndamento: { recorte: { ...TODOS, status: "andamento" }, href: "/chamados?status=andamento" },
  aguardando: { recorte: { ...TODOS, status: "aguardando" }, href: "/chamados?status=aguardando" },
  resolvidos30: { recorte: { ...TODOS, status: "resolvido", dias: 30 }, href: "/chamados?status=resolvido&dias=30" },
} satisfies Record<string, { recorte: Recorte; href: string }>;

export type ChamadoLista = Awaited<ReturnType<typeof listarChamados>>["itens"][number];

/** Contadores do topo (só o que o usuário enxerga pelo RLS). */
export async function resumoChamados() {
  const supabase = await createClient();
  const contar = async (recorte: Recorte) => {
    const { count, error } = await consultaChamados(supabase, recorte, "", true);
    if (error) throw error;
    return count ?? 0;
  };
  const [slaEstourado, semResponsavel, emAndamento, aguardando, resolvidos30] = await Promise.all([
    contar(CARTOES_CHAMADOS.slaEstourado.recorte),
    contar(CARTOES_CHAMADOS.semResponsavel.recorte),
    contar(CARTOES_CHAMADOS.emAndamento.recorte),
    contar(CARTOES_CHAMADOS.aguardando.recorte),
    contar(CARTOES_CHAMADOS.resolvidos30.recorte),
  ]);
  return { slaEstourado, semResponsavel, emAndamento, aguardando, resolvidos30 };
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

/** Pessoas ativas que atendem este setor (a regra de papelAtende, no banco). Vazio para quem não atende o setor; falha de leitura é exceção. */
export async function listarAtendentes(categoria: CategoriaChamado) {
  const supabase = await createClient();
  return dados(supabase.rpc("chamados_atendentes", { p_categoria: categoria }));
}

export async function obterAnexo(id: string) {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("ticket_attachments").select("id, nome, storage_path").eq("id", id).maybeSingle();
  return data ? { nome: data.nome, storage_path: data.storage_path } : null;
}
