// Coleta do Click para o portal (só servidor): mês a mês, a venda por dia e loja, o aproveitamento e o mix por linha;
// depois a foto do estoque. Grava pelas funções click_gravar_* (service_role) e anota a rodada em click_coletas.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/types";
import { consultarClick, dataDoClick, entrarClick, mesDoClick, numClick, tokenDoPainel, type CredenciaisClick, type TokenPainel } from "./api";

type Cliente = SupabaseClient<Database>;

/** Quantos meses a tela mostra (24 + o atual): o robô completa o que faltar desse período. */
export const MESES_CLICK = 25;

const hojeBrasil = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const inicioDoMes = (iso: string) => `${iso.slice(0, 7)}-01`;
const mesesAntes = (mesIso: string, k: number) => {
  const t = Number(mesIso.slice(0, 4)) * 12 + Number(mesIso.slice(5, 7)) - 1 - k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
};
const filialDe = (v: unknown) => {
  const n = Number(String(v ?? "").trim());
  return Number.isInteger(n) && n > 0 ? n : null;
};
const cent = (n: number) => Math.round(n * 100) / 100;

type DiaClick = { data: string; filial: number; venda: number; margem: number; desconto: number; clientes: number; itens: number; aprov_num: number | null };

/** Um mês: venda por dia × loja (CMV e MB), aproveitamento por dia × loja (Painel de Bordo) e mix por loja × linha. */
async function coletarMes(cmv: TokenPainel, bordo: TokenPainel, mes: string) {
  const filtro = { mes_atual: false, f_ano_mes: [mesDoClick(mes)] };
  const [dias, aprov, linhas] = await Promise.all([
    consultarClick(cmv, ["dt_movimento", "filial"], ["venda_liquida", "margem_bruta_rs", "valor_desconto", "qtd_clientes", "qtd_itens"], filtro),
    consultarClick(bordo, ["dia", "filial"], ["bordo_aproveitamento", "bordo_qtde_clientes"], filtro),
    consultarClick(cmv, ["filial", "linha"], ["venda_liquida", "margem_bruta_rs", "valor_desconto", "qtd_itens"], filtro),
  ]);
  // aproveitamento é % (0–1) do dia na loja: guarda % × clientes para a tela somar e dividir pelos clientes
  const aprovPor = new Map<string, number>();
  for (const a of aprov) {
    const d = dataDoClick(a.dia);
    const f = filialDe(a.filial);
    if (!d || !f || a.bordo_aproveitamento === null || a.bordo_aproveitamento === undefined) continue;
    aprovPor.set(`${d}|${f}`, numClick(a.bordo_aproveitamento) * numClick(a.bordo_qtde_clientes));
  }
  const porDia: DiaClick[] = [];
  for (const l of dias) {
    const d = dataDoClick(l.dt_movimento);
    const f = filialDe(l.filial);
    if (!d || !f || !d.startsWith(mes.slice(0, 7))) continue;
    const ap = aprovPor.get(`${d}|${f}`);
    porDia.push({
      data: d,
      filial: f,
      venda: cent(numClick(l.venda_liquida)),
      margem: cent(numClick(l.margem_bruta_rs)),
      desconto: cent(numClick(l.valor_desconto)),
      clientes: Math.round(numClick(l.qtd_clientes)),
      itens: numClick(l.qtd_itens),
      aprov_num: ap === undefined ? null : Math.round(ap * 10_000) / 10_000,
    });
  }
  const porLinha = linhas
    .map((l) => ({ filial: filialDe(l.filial), linha: String(l.linha ?? "").trim(), venda: cent(numClick(l.venda_liquida)), margem: cent(numClick(l.margem_bruta_rs)), desconto: cent(numClick(l.valor_desconto)), itens: numClick(l.qtd_itens) }))
    .filter((l) => l.filial !== null);
  return { porDia, porLinha };
}

/** A foto mais recente do estoque (painel Excesso), por loja × linha × curva × tempo parado. */
async function coletarEstoque(excesso: TokenPainel) {
  const [linhas, dias] = await Promise.all([
    consultarClick(excesso, ["filial", "linha", "curva", "periodo_parado"], ["est_valor", "mediaf_valor", "perda", "exc_filial_valor", "qt_estoque"]),
    consultarClick(excesso, ["exc_data_dia"], ["est_valor"]),
  ]);
  const datas = dias.map((d) => dataDoClick(d.exc_data_dia)).filter((d): d is string => !!d).sort();
  const dataFoto = datas.at(-1) ?? hojeBrasil();
  const foto = linhas
    .map((l) => ({
      filial: filialDe(l.filial),
      linha: String(l.linha ?? "").trim(),
      curva: String(l.curva ?? "").trim(),
      faixa_parado: String(l.periodo_parado ?? "").trim(),
      estoque: cent(numClick(l.est_valor)),
      demanda: cent(numClick(l.mediaf_valor)),
      perda: cent(numClick(l.perda)),
      excesso: cent(numClick(l.exc_filial_valor)),
      qtd: numClick(l.qt_estoque),
    }))
    .filter((l) => l.filial !== null && (l.estoque || l.demanda || l.perda || l.excesso || l.qtd));
  return { dataFoto, foto };
}

export type ResultadoColetaClick = { ok: boolean; mensagem: string; meses: string[]; dias: number; linhas: number; estoque: number; dataFoto: string | null; erros: string[]; ms: number };

/**
 * Busca no Click e grava. Sem `refazerMeses`: o mês atual, o anterior e os meses (dos últimos 25) que ainda não têm
 * dados. Com `refazerMeses` = N: os N últimos meses de novo. Para pelo prazo e deixa o resto para a próxima rodada.
 */
export async function coletarClick(admin: Cliente, cred: CredenciaisClick, o: { refazerMeses?: number; estoque?: boolean; prazoMs?: number } = {}): Promise<ResultadoColetaClick> {
  const t0 = Date.now();
  const prazo = t0 + (o.prazoMs ?? 250_000);
  const { data: coleta } = await admin.from("click_coletas").insert({ resumo: { pedido: { refazerMeses: o.refazerMeses ?? null } } as unknown as Json }).select("id").single();
  const erros: string[] = [];
  const meses: string[] = [];
  let dias = 0;
  let linhas = 0;
  let estoque = 0;
  let dataFoto: string | null = null;
  let carga: string | null = null;
  let mensagem = "";
  try {
    const sessao = await entrarClick(cred);
    const [cmv, bordo, excesso] = await Promise.all([tokenDoPainel(sessao, "cmv"), tokenDoPainel(sessao, "bordo"), tokenDoPainel(sessao, "excesso")]);
    carga = cmv.ultimaCarga;

    const atual = inicioDoMes(hojeBrasil());
    const todos = Array.from({ length: MESES_CLICK }, (_, k) => mesesAntes(atual, k));
    let fila: string[];
    if (o.refazerMeses && o.refazerMeses > 0) fila = todos.slice(0, Math.min(o.refazerMeses, MESES_CLICK));
    else {
      // os meses que já têm dados (um dia basta): pergunta mês a mês, é barato e não esbarra no limite de 1000 linhas
      const comDados = new Set<string>();
      await Promise.all(
        todos.map(async (m) => {
          const fim = mesesAntes(m, -1);
          const { count } = await admin.from("click_vendas_dia").select("data", { count: "exact", head: true }).gte("data", m).lt("data", fim);
          if (count) comDados.add(m);
        }),
      );
      fila = todos.filter((m, i) => i < 2 || !comDados.has(m));
    }

    // a foto do estoque primeiro (é o que muda todo dia e é uma consulta só)
    if (o.estoque !== false) {
      try {
        const e = await coletarEstoque(excesso);
        const { data: n, error } = await admin.rpc("click_gravar_estoque", { p_data: e.dataFoto, p_linhas: e.foto as unknown as Json });
        if (error) throw new Error(error.message);
        estoque = Number(n ?? 0);
        dataFoto = e.dataFoto;
      } catch (e) {
        erros.push(`estoque: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    for (const mes of fila) {
      if (Date.now() > prazo) break;
      try {
        const r = await coletarMes(cmv, bordo, mes);
        const { error } = await admin.rpc("click_gravar_mes", { p_mes: mes, p_dias: r.porDia as unknown as Json, p_linhas: r.porLinha as unknown as Json });
        if (error) throw new Error(error.message);
        meses.push(mes);
        dias += r.porDia.length;
        linhas += r.porLinha.length;
      } catch (e) {
        erros.push(`${mesDoClick(mes)}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const faltaram = fila.length - meses.length - erros.filter((x) => !x.startsWith("estoque")).length;
    mensagem = `${meses.length} mês(es) do Click gravado(s)${estoque ? `, estoque de ${dataFoto?.split("-").reverse().join("/")}` : ""}${faltaram > 0 ? `; faltaram ${faltaram} (o tempo acabou, a próxima rodada continua)` : ""}${erros.length ? `; ${erros.length} erro(s)` : ""}.`;
  } catch (e) {
    erros.push(e instanceof Error ? e.message : String(e));
    mensagem = `Não consegui buscar no Click: ${erros.at(-1)}`;
  }
  const ok = meses.length > 0 || estoque > 0;
  const ms = Date.now() - t0;
  if (coleta?.id)
    await admin
      .from("click_coletas")
      .update({ terminado_em: new Date().toISOString(), ok, mensagem, carga_click: carga, resumo: { meses, dias, linhas, estoque, dataFoto, erros: erros.slice(0, 20), ms } as unknown as Json })
      .eq("id", coleta.id);
  return { ok, mensagem, meses, dias, linhas, estoque, dataFoto, erros, ms };
}
