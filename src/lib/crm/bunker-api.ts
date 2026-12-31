// CRM pela API do Bunker (ConsultaVendasLote): as vendas de um dia, de 100 em 100, somadas por loja × vendedor no mesmo
// formato do CSV "Exportar Vendedores" (crm_fidelizacao_dia). Só os totais são gravados: CPF, nome, e-mail e telefone
// do cliente que vêm na API não saem desta função.
//   COD_AVULSO 2 = venda com cliente identificado (fidelizada); 1 = avulsa (cliente genérico).
// Conferido em 24/11/2026: 5.842 vendas, por loja quase igual aos atendimentos do Trier (o CSV exportado tinha 5.591).
import type { SupabaseClient } from "@supabase/supabase-js";
import { filialDoBunker, type LinhaCrm } from "@/lib/crm/bunker-csv";
import { lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import type { Database, Json } from "@/lib/supabase/types";
import { ehData } from "@/lib/validacao/datas";

type Cliente = SupabaseClient<Database>;

const URL_API = "https://soap.bunker.mk/api/ConsultaVendasLote.php";
const POR_PAGINA = 100; // o máximo que a API aceita

type Numero = number | string | null | undefined;
type ItemApi = {
  COD_PRODUTO?: Numero;
  COD_EXTERNO?: Numero;
  EAN?: Numero;
  DES_PRODUTO?: string | null;
  DES_CATEGOR?: string | null;
  DES_SUBCATE?: string | null;
  des_parametro1?: string | null; // grupo
  des_parametro2?: string | null; // curva ABC
  des_parametro5?: string | null; // laboratório
  QTD_PRODUTO?: Numero;
  VAL_UNITARIO?: Numero;
  VAL_DESCONTO?: Numero;
  VAL_LIQUIDO?: Numero;
  VAL_TOTITEM?: Numero;
};
// A API manda também CPF, NOM_CLIENTE, NUM_CELULAR, DES_EMAIL e DATA_NASCIMENTO: de propósito não estão aqui e
// nunca são lidos. O COD_CLIENTE só segue para o banco, que grava o código embaralhado (crm_cesta_gravar).
type VendaApi = {
  COD_UNIVEND: number;
  NOM_FANTASI: string;
  COD_VENDA: number;
  COD_VENDEDOR: number;
  COD_AVULSO: number;
  VAL_TOTVENDA: Numero;
  VAL_RESGATE: Numero;
  VAL_CREDITO: Numero;
  VAL_TOTPRODU?: Numero;
  VAL_DESCONTO?: Numero;
  COD_CUPOM?: Numero;
  COD_VENDAPDV?: string | null;
  COD_CLIENTE?: Numero;
  DAT_CADASTR_WS?: string | null;
  ITENS?: ItemApi[] | null;
};

/** Venda da cesta como vai para crm_cesta_gravar (sem nenhum dado pessoal do cliente). */
export type VendaCesta = {
  cod_venda: number;
  data_hora: string | null;
  cod_univend: number;
  filial_codigo: string;
  vendedor_bunker: number;
  cod_cupom: number | null;
  venda_pdv: string | null;
  fidelizada: boolean;
  cod_cliente: number | null;
  val_produtos: number;
  val_desconto: number;
  val_venda: number;
  val_resgate: number;
  val_credito: number;
  itens: { cod_produto: number; quantidade: number; val_unitario: number; val_desconto: number; val_liquido: number; val_total: number }[];
};
export type ProdutoCesta = {
  cod_produto: number;
  cod_externo: string | null;
  ean: string | null;
  descricao: string | null;
  categoria: string | null;
  subcategoria: string | null;
  grupo: string | null;
  curva: string | null;
  laboratorio: string | null;
};
const texto = (v: unknown) => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, " ").trim();
  return s || null;
};
const DATA_HORA = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;

/** Uma venda da API no formato da cesta, juntando os produtos novos em `produtos`. */
export function vendaCesta(v: VendaApi, filial: string, produtos: Map<number, ProdutoCesta>): VendaCesta {
  const itens: VendaCesta["itens"] = [];
  for (const it of v.ITENS ?? []) {
    const cod = num(it.COD_PRODUTO);
    if (!cod) continue;
    if (!produtos.has(cod))
      produtos.set(cod, {
        cod_produto: cod,
        cod_externo: texto(it.COD_EXTERNO),
        ean: texto(it.EAN),
        descricao: texto(it.DES_PRODUTO),
        categoria: texto(it.DES_CATEGOR),
        subcategoria: texto(it.DES_SUBCATE),
        grupo: texto(it.des_parametro1),
        curva: texto(it.des_parametro2),
        laboratorio: texto(it.des_parametro5),
      });
    itens.push({ cod_produto: cod, quantidade: num(it.QTD_PRODUTO), val_unitario: cent(num(it.VAL_UNITARIO)), val_desconto: cent(num(it.VAL_DESCONTO)), val_liquido: cent(num(it.VAL_LIQUIDO)), val_total: cent(num(it.VAL_TOTITEM)) });
  }
  const dh = texto(v.DAT_CADASTR_WS);
  const fidelizada = Number(v.COD_AVULSO) === 2;
  return {
    cod_venda: Number(v.COD_VENDA),
    data_hora: dh && DATA_HORA.test(dh) ? dh : null,
    cod_univend: Number(v.COD_UNIVEND),
    filial_codigo: filial,
    vendedor_bunker: Number(v.COD_VENDEDOR) || 0,
    cod_cupom: num(v.COD_CUPOM) || null,
    venda_pdv: texto(v.COD_VENDAPDV),
    fidelizada,
    cod_cliente: fidelizada ? num(v.COD_CLIENTE) || null : null,
    val_produtos: cent(num(v.VAL_TOTPRODU)),
    val_desconto: cent(num(v.VAL_DESCONTO)),
    val_venda: cent(num(v.VAL_TOTVENDA)),
    val_resgate: cent(num(v.VAL_RESGATE)),
    val_credito: cent(num(v.VAL_CREDITO)),
    itens,
  };
}
type RespostaApi = { coderro?: number | string; msgerro?: string; quantidaregistrototal?: number; paginacao?: string; Vendas?: VendaApi[]; errors?: { message?: string } };

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const cent = (n: number) => Math.round(n * 100) / 100;

const inteiro = (n: number) => n.toLocaleString("pt-BR");
const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Quanto tempo a leitura pode levar quando a função do servidor tem 300 s: sobra para gravar o dia e a cesta. Passou disso, a busca
 * para e diz; antes, a função era cortada no meio e ninguém ficava sabendo.
 */
export const PRAZO_BUSCA_MS = 255_000;
const LIMITE_CONSULTA_MS = 30_000;

/** O prazo acabou antes de o dia chegar inteiro. */
class SemTempo extends Error {}

const motivoDaFalha = (e: unknown) => {
  if (e instanceof Error && e.name === "TimeoutError") return `o Bunker demorou mais de ${LIMITE_CONSULTA_MS / 1000} segundos para responder`;
  if (e instanceof TypeError) return "não consegui falar com o Bunker"; // falha de rede no fetch
  return mensagemDoErro(e);
};

/** Uma página de vendas. `prazo`: instante (ms) em que a leitura do dia tem de parar. */
async function pagina(chave: string, dia: string, n: number, { tentativas = 3, prazo = Infinity } = {}): Promise<RespostaApi> {
  let ultimoErro: unknown;
  for (let t = 0; t < tentativas; t++) {
    const resta = prazo - Date.now();
    if (resta <= 0) throw new SemTempo();
    try {
      const r = await fetch(URL_API, {
        method: "POST",
        headers: { authorizationCode: chave, "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ dataHoraInicial: `${dia} 00:00:00`, dataHoraFinal: `${dia} 23:59:59`, cupom: "", codCliente: "", cpf: "", vendasFid: "", quantidadeLista: String(POR_PAGINA), proximaPagina: String(n) }),
        signal: AbortSignal.timeout(Math.min(LIMITE_CONSULTA_MS, resta)),
        cache: "no-store",
      });
      const j = (await r.json().catch(() => null)) as RespostaApi | null;
      if (!j) throw new Error(`o Bunker respondeu ${r.status} sem dados`);
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error("o Bunker recusou a chave (authorizationCode)"), { definitivo: true });
      if (!r.ok || (j.coderro && Number(j.coderro) !== 200)) throw new Error(j.errors?.message || j.msgerro || `o Bunker respondeu ${r.status}`);
      return j;
    } catch (e) {
      ultimoErro = e;
      if ((e as { definitivo?: boolean }).definitivo) break;
      if (t + 1 < tentativas) await esperar(Math.max(0, Math.min(1500 * (t + 1), prazo - Date.now())));
    }
  }
  if (Date.now() >= prazo) throw new SemTempo();
  throw new Error(motivoDaFalha(ultimoErro), { cause: ultimoErro });
}

/** Teste da chave: quantas vendas o Bunker tem no dia (uma consulta só). */
export async function testarBunker(chave: string, dia: string) {
  const j = await pagina(chave, dia, 1, { tentativas: 1 });
  return { total: Number(j.quantidaregistrototal ?? j.Vendas?.length ?? 0) };
}

export type VendedorBunker = { codigo: string; nome: string };

/**
 * As vendas do dia somadas por loja × vendedor (no formato das linhas do CRM). Com `cesta`, devolve também cada venda
 * com os itens (crm_cesta_gravar) e os produtos que apareceram. Se vier menos do que a API anunciou, passa pelo dia mais uma vez
 * e soma só o que faltava; quem chama compara `lidas` com `total`.
 */
export async function crmDoDiaPelaApi(chave: string, dia: string, vendedores: Map<number, VendedorBunker>, { cesta = false, prazo = Infinity } = {}) {
  if (!ehData(dia)) throw new Error("Dia inválido.");
  const porChave = new Map<string, LinhaCrm>();
  const vendasCesta: VendaCesta[] = [];
  const produtos = new Map<number, ProdutoCesta>();
  const vistas = new Set<number>();
  let total = 0;
  let paginas = 0;
  /** Uma página; devolve se ainda há outra. */
  const ler = async (n: number) => {
    const j = await pagina(chave, dia, n, { prazo });
    paginas++;
    total = Math.max(total, num(j.quantidaregistrototal));
    const vendas = j.Vendas ?? [];
    for (const v of vendas) {
      if (vistas.has(v.COD_VENDA)) continue; // a mesma venda em duas páginas não conta duas vezes
      vistas.add(v.COD_VENDA);
      const codUnivend = Number(v.COD_UNIVEND);
      const vendBunker = Number(v.COD_VENDEDOR) || 0;
      const k = `${codUnivend}|${vendBunker}`;
      let l = porChave.get(k);
      if (!l) {
        const vd = vendedores.get(vendBunker);
        l = {
          data: dia,
          cod_univend: codUnivend,
          vendedor_bunker: vendBunker,
          filial_codigo: filialDoBunker(String(v.NOM_FANTASI ?? "")),
          vendedor_codigo: vd?.codigo ?? "",
          // vendedor novo (ainda sem o código do Trier): aparece pelo código do Bunker, sem juntar com os outros
          vendedor_nome: vd?.nome || (vendBunker ? `Vendedor ${vendBunker} (Bunker)` : ""),
          qtd_vendas: 0,
          qtd_avulsas: 0,
          qtd_fidelizadas: 0,
          valor_vendas: 0,
          valor_fidelizado: 0,
          qtd_funcionario: 0,
          valor_funcionario: 0,
          qtd_inativo: 0,
          valor_inativo: 0,
          valor_vinculado: 0,
          valor_resgate: 0,
          valor_credito_gerado: 0,
        };
        porChave.set(k, l);
      }
      const valor = num(v.VAL_TOTVENDA);
      l.qtd_vendas++;
      l.valor_vendas += valor;
      if (Number(v.COD_AVULSO) === 2) {
        l.qtd_fidelizadas++;
        l.valor_fidelizado += valor;
      } else l.qtd_avulsas++;
      l.valor_resgate += num(v.VAL_RESGATE);
      l.valor_credito_gerado += num(v.VAL_CREDITO);
      if (cesta) vendasCesta.push(vendaCesta(v, l.filial_codigo, produtos));
    }
    // página que veio curta no meio do dia não é a última: a API ainda anuncia mais vendas
    return j.paginacao === "TRUE" && vendas.length > 0 && (vendas.length >= POR_PAGINA || vistas.size < total);
  };
  const passar = async () => {
    for (let n = 1; n <= 2000 && (await ler(n)); n++);
  };
  try {
    await passar();
  } catch (e) {
    if (e instanceof SemTempo) throw new Error(vistas.size ? `não deu tempo de ler o dia inteiro: vieram ${inteiro(vistas.size)} de ${inteiro(total)} vendas até o limite, e o dia não foi gravado` : "não deu tempo de buscar este dia");
    throw e;
  }
  if (vistas.size < total)
    try {
      await passar();
    } catch (e) {
      // o que veio na primeira passada continua valendo (marcado como incompleto por quem grava)
      console.error(`[crm bunker] ${dia}: segunda passada:`, e instanceof SemTempo ? "acabou o tempo" : mensagemDoErro(e));
    }
  const linhas = [...porChave.values()].map((l) => ({ ...l, valor_vendas: cent(l.valor_vendas), valor_fidelizado: cent(l.valor_fidelizado), valor_resgate: cent(l.valor_resgate), valor_credito_gerado: cent(l.valor_credito_gerado) }));
  return { linhas, total, lidas: vistas.size, paginas, vendasCesta, produtos };
}

/** Vendas por chamada de crm_cesta_gravar (cada lote ≈ 1 MB). */
const LOTE_CESTA = 1000;

/** Como ficou a cesta do dia. "gravando" só sobra na importação se a função caiu no meio. */
type Cesta = { situacao: "gravando" | "completa" | "incompleta" | "desligada"; esperadas: number; gravadas: number; itens: number };

/**
 * Grava a cesta do dia (vendas + itens) em lotes; o primeiro lote apaga o dia antes. Repetir um lote não duplica nada, então erro
 * passageiro ganha mais uma tentativa. Erro que não passa não desfaz o resumo do CRM, que já foi gravado: a cesta volta
 * "incompleta" e a próxima busca do dia refaz tudo.
 */
async function gravarCesta(cliente: Cliente, dia: string, vendas: VendaCesta[], produtos: Map<number, ProdutoCesta>): Promise<Cesta> {
  const cesta: Cesta = { situacao: "completa", esperadas: vendas.length, gravadas: 0, itens: 0 };
  for (let i = 0; i < vendas.length; i += LOTE_CESTA) {
    const lote = vendas.slice(i, i + LOTE_CESTA);
    const codigos = new Set(lote.flatMap((v) => v.itens.map((it) => it.cod_produto)));
    const prods = [...codigos].map((c) => produtos.get(c)).filter((p): p is ProdutoCesta => !!p);
    const gravar = () => cliente.rpc("crm_cesta_gravar", { p_dia: dia, p_inicio: i === 0, p_vendas: lote as unknown as Json, p_produtos: prods as unknown as Json });
    let { data, error } = await gravar();
    if (error) {
      await esperar(1000);
      ({ data, error } = await gravar());
    }
    if (error) {
      console.error(`[crm bunker] ${dia}: cesta parou na venda ${i + 1}:`, mensagemDoErro(error));
      return { ...cesta, situacao: "incompleta" };
    }
    const r = data as { gravado?: boolean; vendas?: number; itens?: number } | null;
    if (!r?.gravado) return { ...cesta, situacao: "desligada" }; // desligada no meio do caminho
    cesta.gravadas += r.vendas ?? 0;
    cesta.itens += r.itens ?? 0;
  }
  return cesta;
}

/** Completa o registro da importação com o que só se sabe depois dela. Devolve se conseguiu. */
async function completarImportacao(cliente: Cliente, id: string, novo: Record<string, Json>) {
  const { data, error } = await cliente.from("crm_importacoes").select("resumo").eq("id", id).single();
  const erro = error ?? (await cliente.from("crm_importacoes").update({ resumo: { ...(data.resumo as Record<string, Json>), ...novo } }).eq("id", id)).error;
  if (erro) console.error("[crm bunker] não consegui completar o registro da importação:", mensagemDoErro(erro));
  return !erro;
}

/** Vendas do CRM já gravadas no dia. */
async function vendasGravadas(cliente: Cliente, dia: string) {
  const linhas = await lerTudo((de, ate) => cliente.from("crm_fidelizacao_dia").select("qtd_vendas").eq("data", dia).order("cod_univend").order("vendedor_bunker").range(de, ate));
  return linhas.reduce((s, l) => s + Number(l.qtd_vendas), 0);
}

/** Faixa aceita do Bunker × atendimentos do Trier no dia (fora disso, algo está errado e o dia não é gravado). */
const FAIXA_TRIER = { min: 0.7, max: 1.25 };

/** `ok`: o dia foi gravado. `incompleto`: foi, mas faltou venda ou parte da cesta, e vale buscar de novo. */
export type ResultadoDiaBunker = { dia: string; ok: boolean; incompleto?: boolean; mensagem: string; vendas?: number; fidelizadas?: number };

/**
 * Busca um dia na API e grava (substitui o dia inteiro, como o envio do CSV). `cliente` = o login de quem pediu
 * (admin/financeiro) ou o robô (service_role). Confere com os atendimentos do Trier antes de gravar. `prazo`: instante (ms) em que
 * a leitura tem de parar (ver PRAZO_BUSCA_MS).
 * O dia que veio com menos vendas do que a API anunciou só é gravado se já não houver mais do que isso, e fica marcado
 * ("incompleto" no resumo da importação, com o motivo).
 */
export async function importarDiaBunker(cliente: Cliente, chave: string, dia: string, quem: string, prazo?: number): Promise<ResultadoDiaBunker> {
  const br = dia.split("-").reverse().join("/");
  const { data: vend, error: eVend } = await cliente.rpc("crm_vendedores_bunker");
  if (eVend) return { dia, ok: false, mensagem: `${br}: não consegui ler os vendedores (${eVend.message}).` };
  const vendedores = new Map<number, VendedorBunker>((vend ?? []).map((v) => [v.vendedor_bunker, { codigo: v.vendedor_codigo ?? "", nome: v.vendedor_nome ?? "" }]));

  // cesta (itens + cliente embaralhado): só quando ligada em sistema_config 'crm_cesta' (depois do ok da LGPD)
  const { data: cestaLigada, error: eCesta } = await cliente.rpc("crm_cesta_ligada");
  if (eCesta) return { dia, ok: false, mensagem: `${br}: não consegui conferir se a cesta está ligada (${eCesta.message}).` };

  let r;
  try {
    r = await crmDoDiaPelaApi(chave, dia, vendedores, { cesta: cestaLigada === true, prazo });
  } catch (e) {
    return { dia, ok: false, mensagem: `${br}: ${e instanceof Error ? e.message : String(e)}.` };
  }
  if (!r.linhas.length) return { dia, ok: false, mensagem: `${br}: o Bunker não tem vendas nesse dia.` };
  const vendas = r.linhas.reduce((s, l) => s + l.qtd_vendas, 0);
  const fidelizadas = r.linhas.reduce((s, l) => s + l.qtd_fidelizadas, 0);
  const avisos: string[] = [];
  const faltou = r.lidas < r.total ? `o Bunker anunciou ${inteiro(r.total)} vendas e entregou ${inteiro(r.lidas)}, mesmo pedindo de novo` : null;
  if (faltou) avisos.push(`INCOMPLETO: ${faltou}`);
  const semVendedor = r.linhas.filter((l) => !l.vendedor_codigo).length;
  if (semVendedor) avisos.push(`${semVendedor} vendedor(es) novo(s) sem código do Trier ainda`);

  const { data: trier, error: eTrier } = await cliente.from("vendas_filial_dia").select("atendimentos").eq("data", dia).limit(1000);
  if (eTrier) return { dia, ok: false, mensagem: `${br}: não consegui conferir com o Trier (${eTrier.message}).` };
  const atend = (trier ?? []).reduce((s, t) => s + Number(t.atendimentos ?? 0), 0);
  if (atend) {
    const x = vendas / atend;
    if (x < FAIXA_TRIER.min || x > FAIXA_TRIER.max)
      return { dia, ok: false, mensagem: `${br}: o Bunker tem ${inteiro(vendas)} vendas e o Trier ${inteiro(atend)} atendimentos; diferença grande demais, o dia não foi gravado${faltou ? ` (${faltou})` : ""}.` };
  } else avisos.push("o Trier ainda não tem as vendas desse dia no portal (não deu para conferir)");

  if (faltou)
    try {
      const antes = await vendasGravadas(cliente, dia);
      if (antes >= vendas) return { dia, ok: false, mensagem: `${br}: ${faltou}. O dia já estava gravado com ${inteiro(antes)} vendas e ficou como estava.` };
    } catch (e) {
      return { dia, ok: false, mensagem: `${br}: ${faltou}, e não consegui ver o que já estava gravado (${mensagemDoErro(e)}).` };
    }

  const comCesta = r.vendasCesta.length > 0;
  const { data: importacao, error } = await cliente.rpc("crm_importar", {
    p_arquivo: `API do Bunker (${br})`,
    p_dias: [dia],
    p_linhas: r.linhas as unknown as Json,
    p_nome: quem,
    p_resumo: {
      origem: "api",
      conferencia: { [dia]: { bunker: vendas, trier: atend } },
      paginas: r.paginas,
      anunciadas: r.total,
      lidas: r.lidas,
      avisos,
      // a cesta vem depois: até ela terminar, a importação fica marcada (se a função cair no meio, a marca é o que sobra)
      incompleto: !!faltou || comCesta,
      motivo: faltou ?? (comCesta ? "a cesta do dia não terminou de gravar" : null),
      ...(comCesta && { cesta: { situacao: "gravando", esperadas: r.vendasCesta.length, gravadas: 0, itens: 0 } satisfies Cesta }),
    },
  });
  if (error) return { dia, ok: false, mensagem: `${br}: não consegui gravar (${error.message}).` };
  // o Bunker troca o código do vendedor sem avisar (12/12/2026) e a API não manda o do Trier: liga pela venda igual do dia
  if (semVendedor) {
    const { data: ligados, error: eLigar } = await cliente.rpc("crm_religar_vendedores");
    if (eLigar) {
      console.error("[crm bunker] não consegui ligar os vendedores novos:", mensagemDoErro(eLigar));
      avisos.push("não consegui ligar os vendedores novos ao Trier");
    } else if (ligados) avisos.push(`${ligados} vendedor(es) ligado(s) ao código do Trier pela venda do dia`);
  }
  let motivo = faltou;
  if (comCesta) {
    const c = await gravarCesta(cliente, dia, r.vendasCesta, r.produtos);
    if (c.situacao === "completa") avisos.push(`cesta: ${inteiro(c.gravadas)} vendas e ${inteiro(c.itens)} itens`);
    if (c.situacao === "incompleta") {
      const falta = `a cesta do dia ficou incompleta: ${inteiro(c.gravadas)} de ${inteiro(c.esperadas)} vendas`;
      motivo = [faltou, falta].filter(Boolean).join("; ");
      avisos.push(`INCOMPLETO: ${falta}`);
    }
    if (!(await completarImportacao(cliente, importacao, { cesta: c, avisos, incompleto: !!motivo, motivo }))) avisos.push("não consegui anotar o resultado da cesta na importação");
  }
  const indice = vendas ? ((fidelizadas / vendas) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "0";
  return { dia, ok: true, incompleto: !!motivo, vendas, fidelizadas, mensagem: `${br}: ${inteiro(vendas)} vendas, ${inteiro(fidelizadas)} fidelizadas (${indice}%)${avisos.length ? ` — ${avisos.join("; ")}` : ""}.` };
}
