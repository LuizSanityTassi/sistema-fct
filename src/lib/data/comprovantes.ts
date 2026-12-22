// Consultas dos comprovantes de venda (servidor). O RLS decide o que cada um vê: a loja vê os dela; financeiro,
// contador e administrador veem todos; o coordenador, os da regional.
import { ehConferencia, ehSituacaoComprovante, ehTipoVenda, type Conferencia, type SituacaoComprovante, type TipoVenda } from "@/lib/comprovantes/rotulos";
import { dados, lerLista, lerTudo } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";
import { hojeBrasil, lerPeriodo } from "@/lib/validacao/datas";
import { lerPagina, termoDeBusca, textoDe, type Parametros } from "@/lib/validacao/parametros";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const TAMANHO_PAGINA_COMPROVANTES = 50;
/** Limite da planilha (o período longo demais vira aviso na tela). */
export const MAX_LINHAS_PLANILHA = 20000;

export type FiltrosComprovantes = {
  rede?: string;
  filial?: string;
  de: string;
  ate: string;
  /** O que da URL não valeu no período (data que não existe, início depois do fim). */
  aviso: string | null;
  tipo?: TipoVenda;
  /** ausente = todos (ativos e cancelados) */
  situacao?: SituacaoComprovante;
  /** como a pessoa escreveu; o filtro sai de `padraoDaBusca` */
  busca?: string;
  /** ausente = todas */
  conferencia?: Conferencia;
  pagina: number;
};

/** Texto da busca do jeito que o banco procura: a pontuação não conta e entre as palavras cabe qualquer coisa. */
const padraoDaBusca = (busca: string | undefined) => termoDeBusca(busca).replace(/ /g, "%");

export function lerFiltrosComprovantes(sp: Parametros, padrao: { de?: string; conferencia?: Conferencia } = {}): FiltrosComprovantes {
  const hoje = hojeBrasil();
  const [rede, filial, tipo, situacao] = ["rede", "filial", "tipo", "situacao"].map((k) => textoDe(sp, k));
  const conferencia = textoDe(sp, "conferencia") || padrao.conferencia;
  const busca = textoDe(sp, "busca").slice(0, 60);
  return {
    rede: UUID.test(rede) ? rede : undefined,
    filial: UUID.test(filial) ? filial : undefined,
    // padrão: do dia 1 do mês até hoje, pela data da compra
    ...lerPeriodo(textoDe(sp, "de"), textoDe(sp, "ate"), { de: padrao.de ?? `${hoje.slice(0, 8)}01`, ate: hoje }),
    tipo: ehTipoVenda(tipo) ? tipo : undefined,
    // padrão: só os ativos; "todos" mostra os cancelados junto
    situacao: situacao === "todos" ? undefined : ehSituacaoComprovante(situacao) ? situacao : "ativo",
    busca: padraoDaBusca(busca).length >= 2 ? busca : undefined,
    conferencia: ehConferencia(conferencia) ? conferencia : undefined,
    pagina: lerPagina(sp.pagina),
  };
}

/** Parâmetros da URL dos filtros (para paginação, cartões e planilha). */
export function paramsDosFiltros(f: FiltrosComprovantes): Record<string, string | undefined> {
  return { rede: f.rede, filial: f.filial, de: f.de, ate: f.ate, tipo: f.tipo, situacao: f.situacao ?? "todos", busca: f.busca, conferencia: f.conferencia ?? "todas" };
}

/** Os mesmos parâmetros já escritos para a URL. `extra` troca ou tira algum. */
export const urlDosFiltros = (f: FiltrosComprovantes, extra: Record<string, string | undefined> = {}) =>
  new URLSearchParams(Object.entries({ ...paramsDosFiltros(f), ...extra }).filter((e): e is [string, string] => !!e[1])).toString();

const COLUNAS =
  "id, branch_id, tipo, empresa, cliente, valor, parcelas, data_compra, numero_venda, observacao, situacao, criada_por, criada_por_nome, criada_em, cancelada_por_nome, cancelada_em, motivo_cancelamento, conferencia, conferido_por_nome, conferido_em, conferencia_obs, filial:branches!inner(codigo, nome, cnpj, organization_id, rede:organizations(nome_fantasia))";

type Filtravel<Q> = {
  eq: (c: string, v: string) => Q;
  gte: (c: string, v: string) => Q;
  lte: (c: string, v: string) => Q;
  or: (f: string) => Q;
};

function filtrar<Q extends Filtravel<Q>>(q: Q, f: FiltrosComprovantes): Q {
  let c = q.gte("data_compra", f.de).lte("data_compra", f.ate);
  if (f.rede) c = c.eq("filial.organization_id", f.rede);
  if (f.filial) c = c.eq("branch_id", f.filial);
  if (f.tipo) c = c.eq("tipo", f.tipo);
  if (f.situacao) c = c.eq("situacao", f.situacao);
  if (f.conferencia) c = c.eq("conferencia", f.conferencia);
  const busca = padraoDaBusca(f.busca);
  if (busca) c = c.or(`cliente.ilike.%${busca}%,empresa.ilike.%${busca}%,numero_venda.ilike.%${busca}%`);
  return c;
}

type Soma = { qtd: number; valor: number };
export type TotaisComprovantes = Record<TipoVenda, Soma> & { total: Soma; conferencia: Record<Conferencia, Soma> };
const somar = (s: Soma, qtd: number, valor: number) => {
  s.qtd += qtd;
  s.valor = Math.round((s.valor + valor) * 100) / 100;
};

export async function totaisComprovantes(f: FiltrosComprovantes): Promise<TotaisComprovantes> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("comprovantes_totais", {
    p_de: f.de,
    p_ate: f.ate,
    p_rede: f.rede,
    p_filial: f.filial,
    p_tipo: f.tipo,
    p_situacao: f.situacao,
    p_busca: padraoDaBusca(f.busca) || undefined,
    p_conferencia: f.conferencia,
  });
  if (error) throw new Error(error.message);
  const zero = () => ({ qtd: 0, valor: 0 });
  const t: TotaisComprovantes = { convenio: zero(), crediario: zero(), total: zero(), conferencia: { pendente: zero(), divergente: zero(), conferido: zero() } };
  for (const l of data ?? []) {
    const qtd = Number(l.qtd);
    const valor = Number(l.valor);
    if (ehTipoVenda(l.tipo)) somar(t[l.tipo], qtd, valor);
    if (ehConferencia(l.conferencia)) somar(t.conferencia[l.conferencia], qtd, valor);
    somar(t.total, qtd, valor);
  }
  return t;
}

export type AnexoResumo = { id: string; nome: string; mime: string | null };

export async function listarComprovantes(f: FiltrosComprovantes, opcoes: { antigosPrimeiro?: boolean } = {}) {
  const supabase = await createClient();
  const { linhas: itens, ...lista } = await lerLista(
    (de, ate) =>
      filtrar(supabase.from("venda_comprovantes").select(COLUNAS, { count: "exact" }), f)
        // a fila da conferência vai da compra mais antiga para a mais nova (a mesma ordem de proximoAConferir)
        .order("data_compra", { ascending: !!opcoes.antigosPrimeiro })
        .order("criada_em", { ascending: !!opcoes.antigosPrimeiro })
        .order("id")
        .range(de, ate),
    f.pagina,
    TAMANHO_PAGINA_COMPROVANTES,
  );
  return { ...lista, itens, anexos: await anexosDe(itens.map((c) => c.id)) };
}

/** Anexos de cada comprovante (para os ícones de baixar da lista). */
async function anexosDe(ids: string[]) {
  const porComprovante = new Map<string, AnexoResumo[]>();
  if (!ids.length) return porComprovante;
  const supabase = await createClient();
  const anexos = await lerTudo((de, ate) => supabase.from("venda_comprovante_anexos").select("id, comprovante_id, nome, mime").in("comprovante_id", ids).order("criado_em").order("id").range(de, ate));
  for (const a of anexos) {
    const l = porComprovante.get(a.comprovante_id) ?? [];
    l.push({ id: a.id, nome: a.nome, mime: a.mime });
    porComprovante.set(a.comprovante_id, l);
  }
  return porComprovante;
}

/** Todas as linhas do filtro (sem paginar), de 1.000 em 1.000, para a planilha. */
export async function linhasDaPlanilha(f: FiltrosComprovantes) {
  const supabase = await createClient();
  const linhas = [];
  for (let de = 0; de < MAX_LINHAS_PLANILHA; de += 1000) {
    const { data, error } = await filtrar(supabase.from("venda_comprovantes").select(COLUNAS), f)
      .order("data_compra")
      .order("criada_em")
      .order("id")
      .range(de, de + 999);
    if (error) throw new Error(error.message);
    linhas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const anexos = new Map<string, AnexoResumo[]>();
  for (let i = 0; i < linhas.length; i += 200) {
    for (const [k, v] of await anexosDe(linhas.slice(i, i + 200).map((c) => c.id))) anexos.set(k, v);
  }
  return { linhas, anexos };
}

export async function obterComprovante(id: string) {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const [comprovante, anexos] = await Promise.all([
    dados(supabase.from("venda_comprovantes").select(COLUNAS).eq("id", id).maybeSingle()),
    dados(supabase.from("venda_comprovante_anexos").select("id, nome, mime, tamanho, enviado_por_nome, criado_em, storage_path").eq("comprovante_id", id).order("criado_em")),
  ]);
  return comprovante && { ...comprovante, anexos };
}

/** Redes (empresas do grupo) e filiais para os filtros; a loja escolhe só as dela. */
export async function opcoesDeFiltro(verTodas: boolean) {
  const supabase = await createClient();
  const [redes, filiais, lojas] = await Promise.all([
    dados(supabase.from("organizations").select("id, nome_fantasia").order("nome_fantasia")),
    verTodas ? dados(supabase.from("branches").select("id, codigo, nome, organization_id").eq("ativo", true).order("codigo")) : null,
    dados(supabase.rpc("lojas_para_comprovante")),
  ]);
  return {
    redes: redes.map((r) => ({ id: r.id, nome: r.nome_fantasia ?? "" })),
    filiais: filiais
      ? filiais.map((b) => ({ id: b.id, codigo: b.codigo, nome: b.nome, rede: b.organization_id }))
      : lojas.map((l) => ({ id: l.id, codigo: l.codigo, nome: l.nome, rede: redes.find((r) => r.nome_fantasia === l.rede)?.id ?? null })),
    lojasDeCadastro: lojas,
  };
}

/** Já existe um comprovante ativo igual (mesma loja, data, cliente e valor)? Devolve o id para a pessoa conferir. */
export async function comprovanteParecido(c: { branch_id: string; data_compra: string; cliente: string; valor: number }) {
  const supabase = await createClient();
  const [igual] = await dados(
    supabase
      .from("venda_comprovantes")
      .select("id")
      .eq("branch_id", c.branch_id)
      .eq("data_compra", c.data_compra)
      .eq("valor", c.valor)
      .eq("situacao", "ativo")
      // no lugar da pontuação e dos espaços cabe qualquer coisa: "Maria (filha) Jr." e "maria filha jr." são o mesmo cliente
      .ilike("cliente", c.cliente.replace(/[^\p{L}\p{N}]+/gu, "%"))
      .limit(1),
  );
  return igual?.id ?? null;
}

/**
 * Próximo a conferir depois deste, na ordem da lista (compra mais antiga primeiro), para seguir sem voltar a ela. No fim da fila, volta
 * ao começo. `filtros`: os da lista de onde a pessoa veio; null = a fila inteira.
 */
export async function proximoAConferir(atual: { id: string; data_compra: string; criada_em: string }, filtros: FiltrosComprovantes | null) {
  const supabase = await createClient();
  const { id, data_compra: dia, criada_em: hora } = atual;
  const primeiro = async (depoisDe?: string) => {
    const pendentes = supabase.from("venda_comprovantes").select("id, filial:branches!inner(organization_id)").eq("situacao", "ativo").eq("conferencia", "pendente").neq("id", id);
    const fila = filtros ? filtrar(pendentes, { ...filtros, situacao: undefined, conferencia: undefined }) : pendentes;
    const [achado] = await dados((depoisDe ? fila.or(depoisDe) : fila).order("data_compra").order("criada_em").order("id").limit(1));
    return achado?.id ?? null;
  };
  return (await primeiro(`data_compra.gt.${dia},and(data_compra.eq.${dia},criada_em.gt.${hora}),and(data_compra.eq.${dia},criada_em.eq.${hora},id.gt.${id})`)) ?? (await primeiro());
}
