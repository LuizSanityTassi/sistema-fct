// Gastos dos chamados de manutenção. Tudo pela RLS: só admin, Manutenção e Equipe de manutenção leem.
import { ehUuid } from "@/lib/data/filiais";
import { ehSecaoGasto, limitesDoMes, mesAtual, SECAO_GASTO_LABEL, situacaoGasto, type SecaoGasto, type SituacaoGasto } from "@/lib/chamados/gastos";
import { createClient } from "@/lib/supabase/server";
import { ehMes } from "@/lib/validacao/datas";

export type FiltrosGastos = { mes: string; regional?: string; filial?: string };

function lerMesRegionalFilial(sp: Record<string, string | string[] | undefined>) {
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const mes = s("mes");
  return {
    s,
    base: {
      mes: ehMes(mes) ? mes : mesAtual(),
      regional: s("regional") || undefined,
      filial: ehUuid(s("filial")) ? s("filial") : undefined,
    } satisfies FiltrosGastos,
  };
}

export function lerFiltrosGastos(sp: Record<string, string | string[] | undefined>): FiltrosGastos {
  return lerMesRegionalFilial(sp).base;
}

export const TAMANHO_PAGINA_GASTOS = 25;

export type FiltrosListaGastos = Omit<FiltrosGastos, "mes"> & {
  /** aba: aprovados (os que somam), pendentes (não aprovados) ou cancelados (de chamado cancelado) */
  aba: SituacaoGasto;
  /** vazio = todos os meses (só nas abas que não somam: um gasto parado de meses atrás não pode sumir da lista) */
  mes?: string;
  /** busca livre: descrição, nº ou título do chamado, loja, quem lançou */
  q?: string;
  secao?: SecaoGasto;
  /** id de quem lançou */
  autor?: string;
  pagina: number;
};

export function lerFiltrosListaGastos(sp: Record<string, string | string[] | undefined>): FiltrosListaGastos {
  const { s, base } = lerMesRegionalFilial(sp);
  const pagina = Number.parseInt(s("pagina"), 10);
  const secao = s("secao");
  const aba: SituacaoGasto = s("aba") === "pendentes" ? "pendentes" : s("aba") === "cancelados" ? "cancelados" : "aprovados";
  return {
    ...base,
    aba,
    mes: aba === "aprovados" || base.mes === s("mes") ? base.mes : undefined,
    q: s("q").slice(0, 80) || undefined,
    secao: ehSecaoGasto(secao) ? secao : undefined,
    autor: ehUuid(s("autor")) ? s("autor") : undefined,
    pagina: Number.isFinite(pagina) && pagina > 0 ? pagina : 1,
  };
}

/** Tira do filtro a filial que não é da regional escolhida (e a regional que não existe): senão a tela mostra R$ 0,00 sem explicar. */
export function ajustarLoja<F extends { regional?: string; filial?: string }>(f: F, lojas: { id: string; regional: string | null }[]): F {
  const regional = f.regional && lojas.some((l) => l.regional === f.regional) ? f.regional : undefined;
  const filial = f.filial && lojas.some((l) => l.id === f.filial && (!regional || l.regional === regional)) ? f.filial : undefined;
  return { ...f, regional, filial };
}

export async function listarGastos(ticketId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ticket_gastos")
    .select("id, secao, descricao, valor, data_gasto, created_at, aprovado_em, aprovado_por, autor:profiles!ticket_gastos_created_by_fkey(nome)")
    .eq("ticket_id", ticketId)
    .order("data_gasto", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  // aprovado_por não tem FK (evita embed ambíguo): o nome de quem aprovou vem numa consulta à parte
  const aprovadores = [...new Set(data.map((g) => g.aprovado_por).filter((v): v is string => !!v))];
  const nomes = new Map<string, string>();
  if (aprovadores.length > 0) {
    const { data: perfis, error: erroPerfis } = await supabase.from("profiles").select("id, nome").in("id", aprovadores);
    // sem o nome a tela ainda mostra "Aprovado em ...": registra a falha em vez de derrubar o chamado
    if (erroPerfis) console.error("[gastos] nome de quem aprovou:", erroPerfis.message);
    for (const p of perfis ?? []) nomes.set(p.id, p.nome);
  }
  return data.map((g) => ({
    ...g,
    secao: g.secao as SecaoGasto,
    valor: Number(g.valor),
    aprovadoPor: g.aprovado_por ? (nomes.get(g.aprovado_por) ?? null) : null,
  }));
}

/**
 * Coordenador de vendas que coordena a regional da filial do chamado (profiles.regional = branches.regional).
 * Ele vê os chamados dessas filiais e lança gasto neles; quem edita, aprova e exclui continua sendo outro perfil.
 */
export async function coordenaFilialDoChamado(sessao: { papel: string; regional: string | null }, branchId: string | null) {
  if (sessao.papel !== "coordenador" || !sessao.regional || !branchId) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("branches").select("regional").eq("id", branchId).maybeSingle();
  return data?.regional === sessao.regional;
}

export type GastoChamado = Awaited<ReturnType<typeof listarGastos>>[number];

/** Lojas com a regional, para os filtros do painel. */
export async function listarLojasComRegional() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("branches").select("id, codigo, nome, regional").order("codigo");
  if (error) throw error;
  return data;
}

export type GastoDoMes = {
  id: string;
  ticketId: string;
  numero: number | null;
  titulo: string;
  secao: SecaoGasto;
  descricao: string | null;
  valor: number;
  dataGasto: string;
  autorId: string | null;
  autor: string | null;
  atualizadoEm: string | null;
  situacao: SituacaoGasto;
  aprovado: boolean;
  unidade: { id: string; codigo: string; nome: string; regional: string | null } | null;
};

/** Gastos de uma situação, do mês (pela data do gasto) ou de todos. Lê em lotes: o banco devolve no máximo 1000 linhas por vez. */
async function carregarGastos(situacao: SituacaoGasto, mes?: string): Promise<GastoDoMes[]> {
  const supabase = await createClient();
  const LOTE = 1000;
  const saida: GastoDoMes[] = [];
  for (let inicio = 0; ; inicio += LOTE) {
    let consulta = supabase
      .from("ticket_gastos")
      .select(
        "id, valor, secao, descricao, data_gasto, created_by, updated_at, aprovado_em, autor:profiles!ticket_gastos_created_by_fkey(nome), ticket:tickets(id, numero, titulo, status, branch_id, unidade:branches(id, codigo, nome, regional))",
      );
    if (mes) {
      const { de, ate } = limitesDoMes(mes);
      consulta = consulta.gte("data_gasto", de).lt("data_gasto", ate);
    }
    if (situacao === "aprovados") consulta = consulta.not("aprovado_em", "is", null);
    if (situacao === "pendentes") consulta = consulta.is("aprovado_em", null);
    const { data: lote, error } = await consulta
      .order("data_gasto", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(inicio, inicio + LOTE - 1);
    if (error) throw error;
    for (const g of lote) {
      if (situacaoGasto(g, g.ticket?.status) !== situacao) continue;
      saida.push({
        id: g.id,
        ticketId: g.ticket?.id ?? "",
        numero: g.ticket?.numero ?? null,
        titulo: g.ticket?.titulo ?? "",
        secao: g.secao as SecaoGasto,
        descricao: g.descricao,
        valor: Number(g.valor),
        dataGasto: g.data_gasto,
        autorId: g.created_by,
        autor: g.autor?.nome ?? null,
        atualizadoEm: g.updated_at,
        situacao,
        aprovado: !!g.aprovado_em,
        unidade: g.ticket?.unidade ?? null,
      });
    }
    if (lote.length < LOTE) break;
  }
  return saida;
}

function passaRegionalFilial(g: GastoDoMes, f: Pick<FiltrosGastos, "regional" | "filial">) {
  if (f.filial && g.unidade?.id !== f.filial) return false;
  if (f.regional && g.unidade?.regional !== f.regional) return false;
  return true;
}

function somar(gastos: GastoDoMes[]) {
  let total = 0;
  const porSecao: Record<SecaoGasto, number> = { compra_material: 0, terceirizado: 0, troca_equipamento: 0 };
  const porLoja = new Map<string, { codigo: string; nome: string; total: number }>();
  const chamados = new Set<string>();
  for (const g of gastos) {
    total += g.valor;
    if (g.ticketId) chamados.add(g.ticketId);
    if (g.secao in SECAO_GASTO_LABEL) porSecao[g.secao] += g.valor;
    const chave = g.unidade?.id ?? "-";
    const l = porLoja.get(chave) ?? { codigo: g.unidade?.codigo ?? "Sem unidade", nome: g.unidade?.nome ?? "", total: 0 };
    l.total += g.valor;
    porLoja.set(chave, l);
  }
  return {
    total,
    quantidade: gastos.length,
    chamados: chamados.size,
    porSecao,
    porLoja: [...porLoja.entries()].map(([id, l]) => ({ id, ...l })).sort((a, b) => b.total - a.total),
  };
}

/** Painel: total aprovado no mês (pela data do gasto) e, à parte, o que ainda espera aprovação em qualquer mês. */
export async function resumoGastosMes(f: FiltrosGastos) {
  const [aprovados, pendentes] = await Promise.all([carregarGastos("aprovados", f.mes), carregarGastos("pendentes")]);
  const p = somar(pendentes.filter((g) => passaRegionalFilial(g, f)));
  return { ...somar(aprovados.filter((g) => passaRegionalFilial(g, f))), pendentes: { total: p.total, quantidade: p.quantidade } };
}

function normalizar(t: string) {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Lista de uma aba da tela de gastos: filtros, busca, totais do que está filtrado e página. */
export async function listarGastosDaAba(f: FiltrosListaGastos) {
  const todos = await carregarGastos(f.aba, f.mes);
  const doCorte = todos.filter((g) => passaRegionalFilial(g, f));
  // quem lançou: as opções vêm do corte de loja, sem o filtro de quem lançou, para dar para trocar de pessoa
  const autores = [...new Map(doCorte.filter((g) => g.autorId).map((g) => [g.autorId as string, g.autor ?? "—"])).entries()]
    .map(([id, nome]) => ({ id, nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  const termo = f.q ? normalizar(f.q).replace(/^#/, "").trim() : "";
  const filtrados = doCorte.filter((g) => {
    if (f.secao && g.secao !== f.secao) return false;
    if (f.autor && g.autorId !== f.autor) return false;
    if (!termo) return true;
    if (g.numero !== null && String(g.numero) === termo) return true;
    const palheiro = normalizar(
      [g.descricao, g.titulo, g.unidade?.codigo, g.unidade?.nome, g.autor, SECAO_GASTO_LABEL[g.secao], g.numero !== null ? `#${g.numero}` : ""]
        .filter(Boolean)
        .join(" "),
    );
    return palheiro.includes(termo);
  });

  const total = filtrados.length;
  const paginas = Math.max(1, Math.ceil(total / TAMANHO_PAGINA_GASTOS));
  const pagina = Math.min(f.pagina, paginas);
  const de = (pagina - 1) * TAMANHO_PAGINA_GASTOS;
  return {
    itens: filtrados.slice(de, de + TAMANHO_PAGINA_GASTOS),
    total,
    pagina,
    paginas,
    resumo: somar(filtrados),
    autores,
  };
}
