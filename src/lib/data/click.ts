// Indicadores do Click (Comercial → Indicadores): somas por loja, mês, linha e a foto do estoque, gravadas pelo robô do
// Click. As razões (ticket, margem %, desconto %, cobertura…) são sempre soma ÷ soma. A regra das tabelas click_* vale
// (administrador, financeiro e contador tudo; coordenador só a regional dele, desde a 0203; gerente só a loja dele).
// Desde a 0206 a venda do televendas sai da loja e aparece como a central do tele (901, 902, 903; ver click/tele.ts).
import { CENTRAIS_TELE_CLICK } from "@/lib/click/tele";
import { dados } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";

export type SomaClick = { venda: number; margem: number; desconto: number; clientes: number; itens: number; aprovNum: number; aprovClientes: number };
export type LojaClick = SomaClick & { filial: number; branchId: string | null; dias: number; ultimoDia: string | null };
export type MesClick = SomaClick & { mes: string; ultimoDia: string | null };
export type LinhaMixClick = { linha: string; venda: number; margem: number; desconto: number; itens: number };
export type EstoqueClick = { chave: string; filial: number | null; estoque: number; demanda: number; perda: number; excesso: number; qtd: number; dataFoto: string | null };
export type PorEstoque = "filial" | "linha" | "curva" | "faixa";

const n = (v: unknown) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

export const SOMA_ZERO: SomaClick = { venda: 0, margem: 0, desconto: 0, clientes: 0, itens: 0, aprovNum: 0, aprovClientes: 0 };

export function somarClick(linhas: SomaClick[]): SomaClick {
  const t = { ...SOMA_ZERO };
  for (const l of linhas) {
    t.venda += l.venda;
    t.margem += l.margem;
    t.desconto += l.desconto;
    t.clientes += l.clientes;
    t.itens += l.itens;
    t.aprovNum += l.aprovNum;
    t.aprovClientes += l.aprovClientes;
  }
  return t;
}

/** Os 7 números da tela (null quando não há base). */
export function razoesClick(s: SomaClick) {
  return {
    venda: s.venda,
    clientes: s.clientes,
    ticket: s.clientes > 0 ? s.venda / s.clientes : null,
    margemPct: s.venda > 0 ? (s.margem / s.venda) * 100 : null,
    itensCliente: s.clientes > 0 ? s.itens / s.clientes : null,
    /** aproveitamento do Click (0–1) ponderado pelos clientes do dia, em % */
    aprovPct: s.aprovClientes > 0 ? (s.aprovNum / s.aprovClientes) * 100 : null,
    /** desconto sobre o preço cheio (PMC = venda + desconto), em % */
    descontoPct: s.venda + s.desconto > 0 ? (s.desconto / (s.venda + s.desconto)) * 100 : null,
  };
}
export type RazoesClick = ReturnType<typeof razoesClick>;

/** Venda de um período, por loja. */
export async function clickPorLoja(de: string, ate: string): Promise<LojaClick[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("click_vendas_periodo", { p_de: de, p_ate: ate });
  if (error) throw new Error(`Não consegui ler os indicadores do Click: ${error.message}`);
  return (data ?? []).map((r) => ({
    filial: r.filial,
    branchId: r.branch_id,
    venda: n(r.venda),
    margem: n(r.margem),
    desconto: n(r.desconto),
    clientes: n(r.clientes),
    itens: n(r.itens),
    aprovNum: n(r.aprov_num),
    aprovClientes: n(r.aprov_clientes),
    dias: n(r.dias),
    ultimoDia: r.ultimo_dia ?? null,
  }));
}

/** Mês a mês (a rede ou uma loja). */
export async function clickSerie(de: string, ate: string, filial: number | null): Promise<MesClick[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("click_vendas_serie", { p_de: de, p_ate: ate, p_filial: filial });
  if (error) throw new Error(`Não consegui ler a evolução do Click: ${error.message}`);
  return (data ?? []).map((r) => ({
    mes: String(r.mes).slice(0, 10),
    venda: n(r.venda),
    margem: n(r.margem),
    desconto: n(r.desconto),
    clientes: n(r.clientes),
    itens: n(r.itens),
    aprovNum: n(r.aprov_num),
    aprovClientes: n(r.aprov_clientes),
    ultimoDia: r.ultimo_dia ?? null,
  }));
}

/** Mix por linha de um mês (a rede ou uma loja). */
export async function clickLinhas(mes: string, filial: number | null): Promise<LinhaMixClick[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("click_linhas", { p_mes: mes, p_filial: filial });
  if (error) throw new Error(`Não consegui ler o mix por linha do Click: ${error.message}`);
  return (data ?? []).map((r) => ({ linha: r.linha, venda: n(r.venda), margem: n(r.margem), desconto: n(r.desconto), itens: n(r.itens) }));
}

/** A foto do estoque somada por loja, linha, curva ou tempo parado. */
export async function clickEstoque(por: PorEstoque, filial: number | null): Promise<EstoqueClick[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("click_estoque_por", { p_por: por, p_filial: filial });
  if (error) throw new Error(`Não consegui ler o estoque do Click: ${error.message}`);
  return (data ?? []).map((r) => ({
    chave: r.chave ?? "",
    filial: r.filial,
    estoque: n(r.estoque),
    demanda: n(r.demanda),
    perda: n(r.perda),
    excesso: n(r.excesso),
    qtd: n(r.qtd),
    dataFoto: r.data_foto ?? null,
  }));
}

export function somarEstoque(linhas: EstoqueClick[]) {
  const t = { estoque: 0, demanda: 0, perda: 0, excesso: 0, qtd: 0 };
  for (const l of linhas) {
    t.estoque += l.estoque;
    t.demanda += l.demanda;
    t.perda += l.perda;
    t.excesso += l.excesso;
    t.qtd += l.qtd;
  }
  return t;
}

/** Cobertura em dias (estoque ÷ venda média de 30 dias × 30) e falta % (o que deixa de vender ÷ a demanda). */
export const coberturaDias = (e: { estoque: number; demanda: number }) => (e.demanda > 0 ? (e.estoque / e.demanda) * 30 : null);
export const faltaPct = (e: { perda: number; demanda: number }) => (e.demanda > 0 ? (e.perda / e.demanda) * 100 : null);

/** Passou disto sem terminar, a busca caiu no meio (a função do servidor tem 5 minutos). */
const BUSCA_CAIU_MS = 10 * 60_000;

/**
 * A última busca dos indicadores que deu certo (com a hora da carga do Click) e, se a mais nova não deu, quando foi e por quê. O robô
 * dos produtos anota na mesma tabela, com resumo.tipo: não conta aqui.
 */
export async function ultimaColetaClick() {
  const supabase = await createClient();
  const dosIndicadores = () => supabase.from("click_coletas").select("iniciado_em, terminado_em, ok, mensagem, carga_click").is("resumo->>tipo", null).order("iniciado_em", { ascending: false });
  const [novas, boa] = await Promise.all([dados(dosIndicadores().limit(2)), dados(dosIndicadores().eq("ok", true).limit(1).maybeSingle())]);
  // a que ainda está rodando não diz nada: vale a anterior
  const ultima = novas.find((c) => c.terminado_em || Date.now() - Date.parse(c.iniciado_em) > BUSCA_CAIU_MS);
  return { boa, falha: ultima && !ultima.ok ? { em: ultima.iniciado_em, mensagem: ultima.mensagem ?? "a busca começou e não terminou" } : null };
}

/** Nome e regional das filiais, pelo número do Click (19 → F019). */
export async function filiaisClick() {
  const supabase = await createClient();
  const { data } = await supabase.from("branches").select("codigo, nome, regional");
  const m = new Map<number, { codigo: string; nome: string; regional: string | null }>();
  for (const f of data ?? []) {
    const x = /^F(\d{3})$/i.exec(f.codigo ?? "");
    const central = CENTRAIS_TELE_CLICK[(f.codigo ?? "").toUpperCase()];
    if (x) m.set(Number(x[1]), { codigo: f.codigo.toUpperCase(), nome: f.nome, regional: f.regional ?? null });
    else if (central) m.set(central, { codigo: f.codigo.toUpperCase(), nome: f.nome, regional: f.regional ?? null });
  }
  return m;
}
