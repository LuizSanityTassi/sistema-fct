// Produtos do Click (só servidor). A foto do estoque por loja × produto (painel Excesso) e a venda do mês por produto
// (painel CMV e MB), loja por loja, para as listas da tela de Indicadores (em falta, parados, excesso, margem negativa,
// mais vendidos) e para a Agenda de compras. Consultas conferidas no Click em 04/12/2026: uma loja = ~7.800 produtos
// em ~1,5 s (3 MB); a venda do mês por produto da rede = ~11 mil linhas em 1 s.
// Vai loja por loja e anota em click_produtos_status: se o tempo acabar, a próxima rodada continua de onde parou.
import type { SupabaseClient } from "@supabase/supabase-js";
import { dados, mensagemDoErro } from "@/lib/data/consulta";
import type { Database, Json } from "@/lib/supabase/types";
import { hojeBrasil } from "@/lib/validacao/datas";
import { consultarClick, dataDoClick, entrarClick, mesDoClick, numClick, tokenDoPainel, type CredenciaisClick, type LinhaClick, type TokenPainel } from "./api";

type Cliente = SupabaseClient<Database>;

const BLOCO = 2500;
/** Por loja, guarda os mais vendidos do mês (a rede guarda tudo). */
export const TOP_VENDIDOS_LOJA = 200;
/** Margem acima disso (fração da venda) = custo suspeito (zerado ou baixo demais). */
export const MARGEM_SUSPEITA = 0.9;
const PARALELO = 3;

const mesAnterior = (mes: string) => {
  const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 2;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
};
const texto = (v: unknown) => String(v ?? "").trim();
const cent = (n: number) => Math.round(n * 100) / 100;
/** Data do Click; "1970-01-01" (o Click usa para "nunca") vira nula. */
const data = (v: unknown) => {
  const d = dataDoClick(v);
  return d && d > "1990-01-01" ? d : null;
};
const filialDe = (v: unknown) => {
  const n = Number(texto(v));
  return Number.isInteger(n) && n > 0 ? n : null;
};

const DIM_ESTOQUE = ["cdprod", "descricao", "fabricante", "linha", "curva", "ean", "comprador"];
const MET_ESTOQUE = ["qt_estoque", "est_valor", "mediaf_un", "mediaf_valor", "perda", "exc_filial_valor", "qt_excesso", "dias_parado", "ult_venda", "ult_entrada", "pend_loja", "qt_seguranca", "qt_maxima"];
const DIM_VENDA = ["cdprod", "descricao_prod", "fabricante", "linha"];
const MET_VENDA = ["venda_liquida", "margem_bruta_rs", "qtd_itens", "custo_un"];

function linhaEstoque(l: LinhaClick) {
  const qtd = numClick(l.qt_estoque);
  return {
    cdprod: texto(l.cdprod),
    ean: texto(l.ean) || null,
    descricao: texto(l.descricao),
    fabricante: texto(l.fabricante),
    linha: texto(l.linha),
    curva: texto(l.curva),
    comprador: texto(l.comprador),
    qtd,
    estoque: cent(numClick(l.est_valor)),
    demanda_un: Math.round(numClick(l.mediaf_un) * 1000) / 1000,
    demanda: cent(numClick(l.mediaf_valor)),
    perda: cent(numClick(l.perda)),
    excesso: cent(numClick(l.exc_filial_valor)),
    qtd_excesso: numClick(l.qt_excesso),
    pendente: numClick(l.pend_loja),
    qtd_seguranca: l.qt_seguranca === null || l.qt_seguranca === undefined ? null : numClick(l.qt_seguranca),
    qtd_maxima: l.qt_maxima === null || l.qt_maxima === undefined ? null : numClick(l.qt_maxima),
    dias_parado: l.dias_parado === null || l.dias_parado === undefined ? null : Math.round(numClick(l.dias_parado)),
    ult_venda: data(l.ult_venda),
    ult_entrada: data(l.ult_entrada),
  };
}

function linhaVenda(l: LinhaClick) {
  return {
    cdprod: texto(l.cdprod),
    descricao: texto(l.descricao_prod),
    fabricante: texto(l.fabricante),
    linha: texto(l.linha),
    venda: cent(numClick(l.venda_liquida)),
    margem: cent(numClick(l.margem_bruta_rs)),
    itens: numClick(l.qtd_itens),
    custo_un: l.custo_un === null || l.custo_un === undefined ? null : Math.round(numClick(l.custo_un) * 10_000) / 10_000,
  };
}
type Venda = ReturnType<typeof linhaVenda>;

/** Da loja, guarda só o que as listas usam: os mais vendidos e os de margem negativa ou custo suspeito. */
export function vendasDaLojaParaGuardar(linhas: Venda[]) {
  const top = new Set([...linhas].sort((a, b) => b.venda - a.venda).slice(0, TOP_VENDIDOS_LOJA).map((l) => l.cdprod));
  return linhas.filter((l) => top.has(l.cdprod) || l.margem < 0 || (l.venda > 0 && l.margem > l.venda * MARGEM_SUSPEITA));
}

/** Um produto por código (o Click pode repetir o produto quando tem dois EANs): fica a primeira linha. */
function semRepetir<T extends { cdprod: string }>(linhas: T[]) {
  const vistos = new Set<string>();
  return linhas.filter((l) => l.cdprod && !vistos.has(l.cdprod) && (vistos.add(l.cdprod), true));
}

async function gravarFotoLoja(admin: Cliente, exc: TokenPainel, filial: number, dataFoto: string) {
  const brutas = await consultarClick(exc, DIM_ESTOQUE, MET_ESTOQUE, { f_filial: [String(filial)] });
  const linhas = semRepetir(brutas.map(linhaEstoque)).filter((l) => l.qtd || l.demanda_un || l.perda || l.excesso || l.pendente);
  for (let i = 0; i < linhas.length; i += BLOCO) {
    const { error } = await admin.rpc("click_gravar_produtos", { p_filial: filial, p_data: dataFoto, p_linhas: linhas.slice(i, i + BLOCO) as unknown as Json });
    if (error) throw new Error(`gravar os produtos: ${error.message}`);
  }
  // só fecha (tira o que sumiu) se a foto veio; foto vazia não apaga a anterior
  if (linhas.length) {
    const { error } = await admin.rpc("click_fechar_produtos", { p_filial: filial, p_data: dataFoto });
    if (error) throw new Error(`fechar a foto: ${error.message}`);
  }
  return linhas.length;
}

async function gravarVendaMes(admin: Cliente, cmv: TokenPainel, filial: number, mes: string) {
  const filtros = { mes_atual: false, f_ano_mes: [mesDoClick(mes)], ...(filial ? { f_filial: [String(filial)] } : {}) };
  const todas = (await consultarClick(cmv, DIM_VENDA, MET_VENDA, filtros)).map(linhaVenda).filter((l) => l.cdprod);
  const guardar = filial ? vendasDaLojaParaGuardar(todas) : todas;
  for (let i = 0; i < Math.max(guardar.length, 1); i += 20_000) {
    // a rede (~11 mil) vai de uma vez: a função troca o mês inteiro da loja
    const { error } = await admin.rpc("click_gravar_produtos_mes", { p_mes: mes, p_filial: filial, p_linhas: guardar.slice(i, i + 20_000) as unknown as Json });
    if (error) throw new Error(`gravar a venda do mês: ${error.message}`);
  }
  return guardar.length;
}

export type ResultadoProdutosClick = { ok: boolean; mensagem: string; lojas: number; faltam: number; produtos: number; dataFoto: string | null; erros: string[]; ms: number };

/**
 * Busca os produtos no Click e grava. Lojas que já têm a foto do dia e a venda do mês atual ficam de fora (a menos que
 * `forcar`). A venda por produto da rede (mês atual e anterior) vem primeiro: é uma consulta só.
 */
export async function coletarProdutosClick(admin: Cliente, cred: CredenciaisClick, o: { prazoMs?: number; forcar?: boolean } = {}): Promise<ResultadoProdutosClick> {
  const t0 = Date.now();
  const prazo = t0 + (o.prazoMs ?? 250_000);
  const { data: coleta, error: semRegistro } = await admin.from("click_coletas").insert({ resumo: { tipo: "produtos", pedido: { forcar: !!o.forcar } } }).select("id").single();
  if (semRegistro) console.error("[click produtos] não consegui registrar o começo da busca:", mensagemDoErro(semRegistro));
  const erros: string[] = [];
  let lojas = 0;
  let faltam = 0;
  let produtos = 0;
  let dataFoto: string | null = null;
  let carga: string | null = null;
  let mensagem = "";
  try {
    const sessao = await entrarClick(cred);
    const [exc, cmv] = await Promise.all([tokenDoPainel(sessao, "excesso"), tokenDoPainel(sessao, "cmv")]);
    carga = exc.ultimaCarga;
    const mes = `${hojeBrasil().slice(0, 7)}-01`;

    const [dias, filiaisClick, status] = await Promise.all([
      consultarClick(exc, ["exc_data_dia"], ["est_valor"]),
      consultarClick(exc, ["filial"], ["qt_estoque"]),
      dados(admin.from("click_produtos_status").select("filial, data_foto, mes")),
    ]);
    dataFoto = dias.map((d) => dataDoClick(d.exc_data_dia)).filter((d): d is string => !!d).sort().at(-1) ?? hojeBrasil();
    const feito = new Map(status.map((s) => [s.filial, s]));
    const filiais = [...new Set(filiaisClick.map((f) => filialDe(f.filial)).filter((f): f is number => f !== null))].sort((a, b) => a - b);
    const fila = filiais.filter((f) => o.forcar || feito.get(f)?.data_foto !== dataFoto || feito.get(f)?.mes !== mes);

    // a rede: venda por produto do mês atual e do anterior
    for (const m of [mes, mesAnterior(mes)]) {
      try {
        produtos += await gravarVendaMes(admin, cmv, 0, m);
      } catch (e) {
        erros.push(`rede ${mesDoClick(m)}: ${mensagemDoErro(e)}`);
      }
    }

    let proxima = 0;
    const trabalhador = async () => {
      while (proxima < fila.length && Date.now() < prazo) {
        const f = fila[proxima++];
        try {
          produtos += await gravarFotoLoja(admin, exc, f, dataFoto as string);
          produtos += await gravarVendaMes(admin, cmv, f, mes);
          lojas++;
        } catch (e) {
          erros.push(`filial ${f}: ${mensagemDoErro(e)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALELO }, trabalhador));
    faltam = fila.length - lojas - erros.filter((x) => x.startsWith("filial")).length;
    mensagem = `Produtos do Click: ${lojas} loja(s) de ${fila.length} atualizada(s), foto de ${dataFoto.split("-").reverse().join("/")}${faltam > 0 ? `; faltaram ${faltam} (o tempo acabou, a próxima rodada continua)` : ""}${erros.length ? `; ${erros.length} erro(s)` : ""}.`;
    if (!fila.length) mensagem = `Produtos do Click: todas as lojas já estão com a foto de ${dataFoto.split("-").reverse().join("/")}.`;
  } catch (e) {
    erros.push(mensagemDoErro(e));
    mensagem = `Não consegui buscar os produtos no Click: ${erros.at(-1)}`;
  }
  const ok = lojas > 0 || (erros.length === 0 && faltam === 0);
  const ms = Date.now() - t0;
  if (coleta) {
    const { error } = await admin
      .from("click_coletas")
      .update({ terminado_em: new Date().toISOString(), ok, mensagem, carga_click: carga, resumo: { tipo: "produtos", lojas, faltam, produtos, dataFoto, erros: erros.slice(0, 20), ms } })
      .eq("id", coleta.id);
    if (error) console.error("[click produtos] não consegui registrar o fim da busca:", mensagemDoErro(error));
  }
  return { ok, mensagem, lojas, faltam, produtos, dataFoto, erros, ms };
}
