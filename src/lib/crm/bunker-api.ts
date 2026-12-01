// CRM pela API do Bunker (ConsultaVendasLote): as vendas de um dia, de 100 em 100, somadas por loja × vendedor no mesmo
// formato do CSV "Exportar Vendedores" (crm_fidelizacao_dia). Só os totais são gravados: CPF, nome, e-mail e telefone
// do cliente que vêm na API não saem desta função.
//   COD_AVULSO 2 = venda com cliente identificado (fidelizada); 1 = avulsa (cliente genérico).
// Conferido em 24/11/2026: 5.842 vendas, por loja quase igual aos atendimentos do Trier (o CSV exportado tinha 5.591).
import type { SupabaseClient } from "@supabase/supabase-js";
import { filialDoBunker, type LinhaCrm } from "@/lib/crm/bunker-csv";
import type { Database, Json } from "@/lib/supabase/types";

type Cliente = SupabaseClient<Database>;

const URL_API = "https://soap.bunker.mk/api/ConsultaVendasLote.php";
const POR_PAGINA = 100; // o máximo que a API aceita
const DATA = /^\d{4}-\d{2}-\d{2}$/;

type VendaApi = {
  COD_UNIVEND: number;
  NOM_FANTASI: string;
  COD_VENDA: number;
  COD_VENDEDOR: number;
  COD_AVULSO: number;
  VAL_TOTVENDA: number | string | null;
  VAL_RESGATE: number | string | null;
  VAL_CREDITO: number | string | null;
};
type RespostaApi = { coderro?: number | string; msgerro?: string; quantidaregistrototal?: number; paginacao?: string; Vendas?: VendaApi[]; errors?: { message?: string } };

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const cent = (n: number) => Math.round(n * 100) / 100;

async function pagina(chave: string, dia: string, n: number, tentativas = 3): Promise<RespostaApi> {
  let ultimoErro: unknown;
  for (let t = 0; t < tentativas; t++) {
    try {
      const r = await fetch(URL_API, {
        method: "POST",
        headers: { authorizationCode: chave, "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ dataHoraInicial: `${dia} 00:00:00`, dataHoraFinal: `${dia} 23:59:59`, cupom: "", codCliente: "", cpf: "", vendasFid: "", quantidadeLista: String(POR_PAGINA), proximaPagina: String(n) }),
        signal: AbortSignal.timeout(30_000),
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
      await new Promise((ok) => setTimeout(ok, 1500 * (t + 1)));
    }
  }
  throw ultimoErro instanceof Error ? ultimoErro : new Error(String(ultimoErro));
}

/** Teste da chave: quantas vendas o Bunker tem no dia (uma consulta só). */
export async function testarBunker(chave: string, dia: string) {
  const j = await pagina(chave, dia, 1, 1);
  return { total: Number(j.quantidaregistrototal ?? j.Vendas?.length ?? 0) };
}

export type VendedorBunker = { codigo: string; nome: string };

/** As vendas do dia somadas por loja × vendedor (no formato das linhas do CRM). */
export async function crmDoDiaPelaApi(chave: string, dia: string, vendedores: Map<number, VendedorBunker>) {
  if (!DATA.test(dia)) throw new Error("Dia inválido.");
  const porChave = new Map<string, LinhaCrm>();
  const vistas = new Set<number>();
  let total = 0;
  let paginas = 0;
  for (let n = 1; n <= 2000; n++) {
    const j = await pagina(chave, dia, n);
    paginas = n;
    total = Number(j.quantidaregistrototal ?? 0);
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
    }
    if (j.paginacao !== "TRUE" || vendas.length < POR_PAGINA) break;
  }
  const linhas = [...porChave.values()].map((l) => ({ ...l, valor_vendas: cent(l.valor_vendas), valor_fidelizado: cent(l.valor_fidelizado), valor_resgate: cent(l.valor_resgate), valor_credito_gerado: cent(l.valor_credito_gerado) }));
  return { linhas, total, lidas: vistas.size, paginas };
}

/** Faixa aceita do Bunker × atendimentos do Trier no dia (fora disso, algo está errado e o dia não é gravado). */
const FAIXA_TRIER = { min: 0.7, max: 1.25 };

export type ResultadoDiaBunker = { dia: string; ok: boolean; mensagem: string; vendas?: number; fidelizadas?: number };

/**
 * Busca um dia na API e grava (substitui o dia inteiro, como o envio do CSV). `cliente` = o login de quem pediu
 * (admin/financeiro) ou o robô (service_role). Confere com os atendimentos do Trier antes de gravar.
 */
export async function importarDiaBunker(cliente: Cliente, chave: string, dia: string, quem: string): Promise<ResultadoDiaBunker> {
  const br = dia.split("-").reverse().join("/");
  const { data: vend, error: eVend } = await cliente.rpc("crm_vendedores_bunker");
  if (eVend) return { dia, ok: false, mensagem: `${br}: não consegui ler os vendedores (${eVend.message}).` };
  const vendedores = new Map<number, VendedorBunker>((vend ?? []).map((v) => [v.vendedor_bunker, { codigo: v.vendedor_codigo ?? "", nome: v.vendedor_nome ?? "" }]));

  let r;
  try {
    r = await crmDoDiaPelaApi(chave, dia, vendedores);
  } catch (e) {
    return { dia, ok: false, mensagem: `${br}: ${e instanceof Error ? e.message : String(e)}.` };
  }
  if (!r.linhas.length) return { dia, ok: false, mensagem: `${br}: o Bunker não tem vendas nesse dia.` };
  const vendas = r.linhas.reduce((s, l) => s + l.qtd_vendas, 0);
  const fidelizadas = r.linhas.reduce((s, l) => s + l.qtd_fidelizadas, 0);
  const avisos: string[] = [];
  if (r.lidas < r.total) avisos.push(`a API disse ${r.total} vendas e vieram ${r.lidas}`);
  const semVendedor = r.linhas.filter((l) => !l.vendedor_codigo).length;
  if (semVendedor) avisos.push(`${semVendedor} vendedor(es) novo(s) sem código do Trier ainda`);

  const { data: trier, error: eTrier } = await cliente.from("vendas_filial_dia").select("atendimentos").eq("data", dia).limit(1000);
  if (eTrier) return { dia, ok: false, mensagem: `${br}: não consegui conferir com o Trier (${eTrier.message}).` };
  const atend = (trier ?? []).reduce((s, t) => s + Number(t.atendimentos ?? 0), 0);
  if (atend) {
    const x = vendas / atend;
    if (x < FAIXA_TRIER.min || x > FAIXA_TRIER.max)
      return { dia, ok: false, mensagem: `${br}: o Bunker tem ${vendas.toLocaleString("pt-BR")} vendas e o Trier ${atend.toLocaleString("pt-BR")} atendimentos; diferença grande demais, o dia não foi gravado.` };
  } else avisos.push("o Trier ainda não tem as vendas desse dia no portal (não deu para conferir)");

  const { error } = await cliente.rpc("crm_importar", {
    p_arquivo: `API do Bunker (${br})`,
    p_dias: [dia],
    p_linhas: r.linhas as unknown as Json,
    p_nome: quem,
    p_resumo: { origem: "api", conferencia: { [dia]: { bunker: vendas, trier: atend } }, paginas: r.paginas, avisos } as unknown as Json,
  });
  if (error) return { dia, ok: false, mensagem: `${br}: não consegui gravar (${error.message}).` };
  const indice = vendas ? ((fidelizadas / vendas) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "0";
  return { dia, ok: true, vendas, fidelizadas, mensagem: `${br}: ${vendas.toLocaleString("pt-BR")} vendas, ${fidelizadas.toLocaleString("pt-BR")} fidelizadas (${indice}%)${avisos.length ? ` — ${avisos.join("; ")}` : ""}.` };
}
