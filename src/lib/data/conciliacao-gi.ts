// Leituras da Conciliação GI (cópia de src/lib/data/conciliacao.ts sobre as tabelas gi_conc_*; nunca lê as conc_*).
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ehUuid } from "@/lib/data/filiais";
import type { Database } from "@/lib/supabase/types";
import {
  ehProblema,
  ehStatusPendencia,
  pendenciaAberta,
  prioridadePendencia,
  type GrupoItem,
  type Prioridade,
  type StatusPendencia,
  type TipoArquivoConc,
} from "@/lib/conciliacao/rotulos";
import { lerLista, lerTudo } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";
import { lerPagina, termoDeBusca } from "@/lib/validacao/parametros";

export const TAMANHO_PAGINA_ITENS = 100;
const LOTE = 1000;

// ---------- filiais da GI (código no Trier ↔ nome e CNPJ) ----------
// A GI é outra empresa: as filiais dela não são unidades do sistema (branches); ficam em gi_conc_filiais. O id fica
// vazio (branch_id dos itens e pendências da GI é sempre nulo).

/** Filiais cadastradas da GI, para ligar boleto/título à filial pelo código do Trier ou pelo CNPJ. */
export const mapaFiliais = cache(async () => montarMapaFiliais(await createClient()));

/** Mesmo mapa, com um client qualquer. */
export async function montarMapaFiliais(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.from("gi_conc_filiais").select("codigo, nome, cnpj, departamento_omie").order("codigo");
  if (error) throw error;
  const porFilial = new Map<number, { id: string | null; codigo: string; nome: string; departamentoOmie: string | null }>();
  const porCnpj = new Map<string, number>();
  for (const f of data) {
    porFilial.set(f.codigo, { id: null, codigo: codigoFilialGi(f.codigo), nome: f.nome, departamentoOmie: f.departamento_omie });
    if (f.cnpj?.length === 14) porCnpj.set(f.cnpj, f.codigo);
  }
  return { porFilial, porCnpj, codigos: [...porFilial.keys()].sort((a, b) => a - b) };
}

/** Código de exibição da filial da GI: 1 → F001 (como as nossas). */
export const codigoFilialGi = (n: number) => `F${String(n).padStart(3, "0")}`;

/** Cadastro completo das filiais da GI (tela Filiais da GI). */
export async function listarFiliaisGi() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("gi_conc_filiais")
    .select("codigo, nome, cnpj, departamento_omie, ativo, atualizado_em, quem:profiles!gi_conc_filiais_atualizado_por_fkey(nome)")
    .order("codigo");
  if (error) throw error;
  return data;
}
export type FilialGi = Awaited<ReturnType<typeof listarFiliaisGi>>[number];

// ---------- arquivos ----------

/** Arquivos por página da lista. */
export const TAMANHO_PAGINA_ARQUIVOS = 50;

export type FiltrosArquivos = { tipo?: TipoArquivoConc; q?: string; filial?: number; arquivados: boolean; pagina: number };

export function lerFiltrosArquivos(sp: Record<string, string | string[] | undefined>): FiltrosArquivos {
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const tipo = s("tipo");
  const filial = Number.parseInt(s("filial"), 10);
  return {
    tipo: tipo === "dda_ret" || tipo === "dda_planilha" || tipo === "trier" || tipo === "omie" ? tipo : undefined,
    q: s("q") || undefined,
    filial: Number.isFinite(filial) ? filial : undefined,
    arquivados: s("arquivados") === "1",
    pagina: lerPagina(s("pagina")),
  };
}

export async function listarArquivos(f: FiltrosArquivos) {
  const supabase = await createClient();
  const termo = termoDeBusca(f.q);
  return lerLista((de, ate) => {
    let consulta = supabase
      .from("gi_conc_arquivos")
      .select("id, tipo, nome, extensao, tamanho, meta, filial, origem, enviado_em, vezes, arquivado_em, motivo_arquivo, quem:profiles!gi_conc_arquivos_enviado_por_fkey(nome)", { count: "exact" })
      .order("enviado_em", { ascending: false })
      .order("id");
    consulta = f.arquivados ? consulta.not("arquivado_em", "is", null) : consulta.is("arquivado_em", null);
    if (f.tipo) consulta = consulta.eq("tipo", f.tipo);
    if (f.filial !== undefined) consulta = consulta.eq("filial", f.filial);
    if (termo) consulta = consulta.ilike("nome", `%${termo}%`);
    return consulta.range(de, ate);
  }, f.pagina, TAMANHO_PAGINA_ARQUIVOS);
}
export type ArquivoLista = Awaited<ReturnType<typeof listarArquivos>>["linhas"][number];

export const obterArquivo = cache(async (id: string) => {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("gi_conc_arquivos").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
});

/** Arquivos ativos de DDA e do Trier para montar uma nova conciliação. */
export async function arquivosParaConciliar() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("gi_conc_arquivos")
    .select("id, tipo, nome, meta, filial, enviado_em, origem")
    .is("arquivado_em", null)
    .in("tipo", ["dda_ret", "dda_planilha", "trier"])
    .order("enviado_em", { ascending: false })
    .limit(400);
  if (error) throw error;
  return { dda: data.filter((a) => a.tipo !== "trier"), trier: data.filter((a) => a.tipo === "trier") };
}

// ---------- conciliações ----------

export async function listarConciliacoes(limite = 30) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("gi_conc_conciliacoes")
    .select("id, titulo, criado_em, fil_min, fil_max, qtd_trier, qtd_dda, total_trier, total_dda, total_so_dda, pct_bateu, pct_valor_bateu, venc_ini, venc_fim, resumo, quem:profiles!gi_conc_conciliacoes_criado_por_fkey(nome)")
    .order("criado_em", { ascending: false })
    .limit(limite);
  if (error) throw error;
  return data;
}
export type ConciliacaoLista = Awaited<ReturnType<typeof listarConciliacoes>>[number];

export const obterConciliacao = cache(async (id: string) => {
  if (!ehUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("gi_conc_conciliacoes")
    .select("*, quem:profiles!gi_conc_conciliacoes_criado_por_fkey(nome)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
});

export type FiltrosItens = { grupo: GrupoItem | "descontos"; q?: string; filial?: number; categoria?: string; anomalias?: boolean; pagina: number };

export function lerFiltrosItens(sp: Record<string, string | string[] | undefined>): FiltrosItens {
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const grupo = s("aba");
  const filial = Number.parseInt(s("filial"), 10);
  const pagina = Number.parseInt(s("pagina"), 10);
  return {
    grupo: grupo === "aproximado" || grupo === "so_trier" || grupo === "so_dda" || grupo === "descontos" ? grupo : "exato",
    q: s("q") || undefined,
    filial: Number.isFinite(filial) ? filial : undefined,
    categoria: s("categoria") || undefined,
    anomalias: s("anomalias") === "1" || undefined,
    pagina: Number.isFinite(pagina) && pagina > 0 ? pagina : 1,
  };
}

export async function listarItens(conciliacaoId: string, f: FiltrosItens) {
  const supabase = await createClient();
  const inicio = (f.pagina - 1) * TAMANHO_PAGINA_ITENS;
  let consulta = supabase.from("gi_conc_itens").select("*", { count: "exact" }).eq("conciliacao_id", conciliacaoId);
  if (f.grupo === "descontos") consulta = consulta.not("desconto", "is", null);
  else consulta = consulta.eq("grupo", f.grupo);
  if (f.filial !== undefined) consulta = consulta.eq("filial", f.filial);
  if (f.categoria) consulta = consulta.eq("categoria", f.categoria);
  if (f.anomalias) consulta = consulta.not("dados->anomalias", "is", null);
  if (f.q) {
    const termo = f.q.replace(/[%_,().\\]/g, " ").trim();
    if (termo) {
      const like = `%${termo}%`;
      consulta = consulta.or(`beneficiario.ilike.${like},fornecedor.ilike.${like},documento.ilike.${like},numdoc.ilike.${like},cnpj.ilike.${like}`);
    }
  }
  const { data, error, count } = await consulta
    .order("vencimento", { ascending: true })
    .order("beneficiario", { ascending: true })
    .range(inicio, inicio + TAMANHO_PAGINA_ITENS - 1);
  if (error) throw error;
  const total = count ?? 0;
  return { itens: data, total, pagina: f.pagina, paginas: Math.max(1, Math.ceil(total / TAMANHO_PAGINA_ITENS)) };
}
export type ItemConciliacao = Awaited<ReturnType<typeof listarItens>>["itens"][number];

/** Todas as linhas de uma conciliação (para exportar/agrupar), lidas em lotes. */
export async function todosItens(conciliacaoId: string) {
  const supabase = await createClient();
  const linhas: ItemConciliacao[] = [];
  for (let inicio = 0; ; inicio += LOTE) {
    const { data, error } = await supabase
      .from("gi_conc_itens")
      .select("*")
      .eq("conciliacao_id", conciliacaoId)
      .order("vencimento")
      .order("id")
      .range(inicio, inicio + LOTE - 1);
    if (error) throw error;
    linhas.push(...data);
    if (data.length < LOTE) break;
  }
  return linhas;
}

// ---------- pendências ----------

export type FiltrosPendencias = {
  status: "abertas" | "todas" | StatusPendencia;
  prioridade?: Prioridade;
  problema?: string;
  filial?: number;
  responsavel?: string; // uuid | "sem" | "eu"
  q?: string;
  ordem: "prioridade" | "vencimento" | "valor" | "filial" | "antigas";
};

export function lerFiltrosPendencias(sp: Record<string, string | string[] | undefined>): FiltrosPendencias {
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const status = s("status");
  const pri = Number.parseInt(s("prioridade"), 10);
  const filial = Number.parseInt(s("filial"), 10);
  const ordem = s("ordem");
  const problema = s("problema");
  return {
    status: status === "todas" || ehStatusPendencia(status) ? status : "abertas",
    prioridade: pri === 1 || pri === 2 || pri === 3 ? pri : undefined,
    problema: ehProblema(problema) ? problema : undefined,
    filial: Number.isFinite(filial) ? filial : undefined,
    responsavel: s("responsavel") || undefined,
    q: s("q") || undefined,
    ordem: ordem === "vencimento" || ordem === "valor" || ordem === "filial" || ordem === "antigas" ? ordem : "prioridade",
  };
}

export async function listarPendencias(f: FiltrosPendencias, usuarioId: string) {
  const supabase = await createClient();
  let consulta = supabase
    .from("gi_conc_pendencias")
    .select("*, quem_resp:profiles!gi_conc_pendencias_responsavel_fkey(nome), quem_dec:profiles!gi_conc_pendencias_decidido_por_fkey(nome)")
    .limit(5000);
  if (f.status === "abertas") consulta = consulta.in("status", ["pendente", "em_analise"]);
  else if (f.status !== "todas") consulta = consulta.eq("status", f.status);
  if (f.problema) consulta = consulta.eq("problema", f.problema);
  if (f.filial !== undefined) consulta = consulta.eq("filial", f.filial);
  if (f.responsavel === "sem") consulta = consulta.is("responsavel", null);
  else if (f.responsavel === "eu") consulta = consulta.eq("responsavel", usuarioId);
  else if (f.responsavel && ehUuid(f.responsavel)) consulta = consulta.eq("responsavel", f.responsavel);
  const { data, error } = await consulta;
  if (error) throw error;

  const termo = f.q ? f.q.toUpperCase() : "";
  const lista = data
    .map((p) => ({ ...p, prioridade: prioridadePendencia(p) }))
    .filter((p) => !f.prioridade || p.prioridade === f.prioridade)
    .filter((p) => !termo || [p.beneficiario, p.cnpj, p.documento, p.detalhe, p.motivo, String(p.valor)].join(" ").toUpperCase().includes(termo));
  const venc = (p: { vencimento: string | null }) => p.vencimento ?? "9999-12-31";
  const cmp: Record<FiltrosPendencias["ordem"], (a: (typeof lista)[number], b: (typeof lista)[number]) => number> = {
    prioridade: (a, b) => b.prioridade - a.prioridade || venc(a).localeCompare(venc(b)) || Number(b.valor) - Number(a.valor),
    vencimento: (a, b) => venc(a).localeCompare(venc(b)) || b.prioridade - a.prioridade,
    valor: (a, b) => Number(b.valor) - Number(a.valor),
    filial: (a, b) => (a.filial ?? 9999) - (b.filial ?? 9999) || b.prioridade - a.prioridade,
    antigas: (a, b) => a.criado_em.localeCompare(b.criado_em),
  };
  return lista.sort(cmp[f.ordem]);
}
export type PendenciaLista = Awaited<ReturnType<typeof listarPendencias>>[number];

export async function resumoPendencias() {
  const supabase = await createClient();
  // em lotes: a API corta em 1.000 linhas
  const data = await lerTudo((de, ate) => supabase.from("gi_conc_pendencias").select("chave, status, problema, valor, vencimento, filial").in("status", ["pendente", "em_analise"]).order("chave").range(de, ate));
  const porPrioridade: Record<Prioridade, { qtd: number; valor: number }> = { 3: { qtd: 0, valor: 0 }, 2: { qtd: 0, valor: 0 }, 1: { qtd: 0, valor: 0 } };
  const porFilial = new Map<number | null, { qtd: number; valor: number }>();
  let valorTotal = 0;
  for (const p of data) {
    if (!pendenciaAberta(p.status)) continue;
    const pri = prioridadePendencia(p);
    porPrioridade[pri].qtd += 1;
    porPrioridade[pri].valor += Number(p.valor);
    valorTotal += Number(p.valor);
    const f = porFilial.get(p.filial) ?? { qtd: 0, valor: 0 };
    f.qtd += 1;
    f.valor += Number(p.valor);
    porFilial.set(p.filial, f);
  }
  return {
    abertas: data.length,
    valorTotal,
    porPrioridade,
    porFilial: [...porFilial.entries()].map(([filial, v]) => ({ filial, ...v })).sort((a, b) => b.qtd - a.qtd),
  };
}

/** Quem pode cuidar de pendência (admin e financeiro ativos). */
export async function listarResponsaveis() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("id, nome, papel").eq("ativo", true).or("papel.in.(admin,financeiro),admin_sistema.eq.true").order("nome");
  if (error) throw error;
  return data;
}

// ---------- de-para, aprendizado, config, enviados ----------

export const listarDePara = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("gi_conc_depara").select("*").order("dda");
  if (error) throw error;
  return data;
});

export const listarAprendizado = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("gi_conc_aprendizado").select("*").order("fornecedor");
  if (error) throw error;
  return data;
});

export const obterConfig = cache(async <T,>(chave: string, padrao: T): Promise<T> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("gi_conc_config").select("valor").eq("chave", chave).maybeSingle();
  if (error) throw error;
  return (data?.valor as T | undefined) ?? padrao;
});

/** Chaves já enviadas ao Omie (e não desfeitas). */
export async function chavesEnviadas(chaves: string[]) {
  if (chaves.length === 0) return new Map<string, { enviado_em: string; via: string }>();
  const supabase = await createClient();
  const mapa = new Map<string, { enviado_em: string; via: string }>();
  for (let i = 0; i < chaves.length; i += 500) {
    const { data, error } = await supabase
      .from("gi_conc_enviados_omie")
      .select("chave, enviado_em, via")
      .in("chave", chaves.slice(i, i + 500))
      .is("desfeito_em", null);
    if (error) throw error;
    for (const e of data) mapa.set(e.chave, { enviado_em: e.enviado_em, via: e.via });
  }
  return mapa;
}

// ---------- painel ----------

export async function painelConciliacao() {
  const supabase = await createClient();
  const [ultimas, pendencias, { data: arquivos, error }] = await Promise.all([
    listarConciliacoes(8),
    resumoPendencias(),
    supabase.from("gi_conc_arquivos").select("tipo, enviado_em, origem").is("arquivado_em", null).order("enviado_em", { ascending: false }).limit(1000),
  ]);
  if (error) throw error;
  const porTipo: Record<string, number> = {};
  for (const a of arquivos) porTipo[a.tipo] = (porTipo[a.tipo] ?? 0) + 1;
  return { ultimas, pendencias, arquivos: { total: arquivos.length, porTipo, ultimo: arquivos[0]?.enviado_em ?? null } };
}
