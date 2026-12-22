// Listas de produtos do Click (Comercial → Indicadores → Produtos), como as da NGV: em falta, parados, excesso (a foto
// mais recente do estoque por produto) e margem negativa / custo suspeito, mais vendidos (a venda do mês por produto).
// Sem limite: paginadas no banco. A regra das tabelas click_* vale (gerente só a loja dele).
import { createClient } from "@/lib/supabase/server";
import { termoDeBusca } from "@/lib/validacao/parametros";

export const ABAS_PRODUTOS = [
  { chave: "falta", rotulo: "Em falta", dica: "Zerados na loja com venda média (demanda) nos últimos 30 dias: o que deixa de vender." },
  { chave: "parados", rotulo: "Parados", dica: "Com estoque e sem venda há mais dias que o escolhido." },
  { chave: "excesso", rotulo: "Excesso", dica: "Estoque acima do necessário para a venda (cálculo do Click)." },
  { chave: "margem", rotulo: "Margem negativa / custo suspeito", dica: "Venda do mês com margem abaixo de zero ou acima de 90% (custo zerado ou baixo demais)." },
  { chave: "vendidos", rotulo: "Mais vendidos", dica: "Venda do mês por produto. Por loja, o portal guarda os 200 mais vendidos." },
] as const;
export type AbaProdutos = (typeof ABAS_PRODUTOS)[number]["chave"];
export const ehAbaProdutos = (v: string): v is AbaProdutos => ABAS_PRODUTOS.some((a) => a.chave === v);

export const ORDENS_PRODUTOS: Record<AbaProdutos, { chave: string; rotulo: string }[]> = {
  falta: [
    { chave: "perda", rotulo: "Maior perda (R$)" },
    { chave: "demanda", rotulo: "Maior demanda" },
    { chave: "zerado", rotulo: "Zerado há mais tempo" },
    { chave: "descricao", rotulo: "Descrição" },
  ],
  parados: [
    { chave: "estoque", rotulo: "Maior estoque (R$)" },
    { chave: "dias", rotulo: "Mais dias parado" },
    { chave: "descricao", rotulo: "Descrição" },
  ],
  excesso: [
    { chave: "excesso", rotulo: "Maior excesso (R$)" },
    { chave: "qtd", rotulo: "Mais unidades em excesso" },
    { chave: "descricao", rotulo: "Descrição" },
  ],
  margem: [
    { chave: "margem", rotulo: "Margem mais negativa" },
    { chave: "venda", rotulo: "Maior venda" },
    { chave: "descricao", rotulo: "Descrição" },
  ],
  vendidos: [
    { chave: "venda", rotulo: "Maior venda" },
    { chave: "itens", rotulo: "Mais unidades" },
    { chave: "margem", rotulo: "Maior margem (R$)" },
  ],
};

export type ProdutoFoto = {
  filial: number;
  cdprod: string;
  ean: string | null;
  descricao: string;
  fabricante: string;
  linha: string;
  curva: string;
  comprador: string;
  qtd: number;
  estoque: number;
  demandaUn: number;
  demanda: number;
  perda: number;
  excesso: number;
  qtdExcesso: number;
  pendente: number;
  diasParado: number | null;
  ultVenda: string | null;
  ultEntrada: string | null;
  zeradoVistoEm: string | null;
  dataFoto: string;
};
export type ProdutoMes = { filial: number; cdprod: string; descricao: string; fabricante: string; linha: string; venda: number; margem: number; itens: number; custoUn: number | null };

export type FiltroProdutos = {
  aba: AbaProdutos;
  /** número da loja no Click (19 = F019); null = todas */
  filial: number | null;
  busca: string;
  ordem: string;
  mes: string;
  diasParado: number;
  /** aba margem: todos, só negativa ou só custo suspeito */
  tipoMargem: "todos" | "negativa" | "suspeito";
};

const n = (v: unknown) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

const COLS_FOTO =
  "filial, cdprod, ean, descricao, fabricante, linha, curva, comprador, qtd, estoque, demanda_un, demanda, perda, excesso, qtd_excesso, pendente, dias_parado, ult_venda, ult_entrada, zerado_visto_em, data_foto";
const COLS_MES = "filial, cdprod, descricao, fabricante, linha, venda, margem, itens, custo_un";

type LinhaFoto = {
  filial: number;
  cdprod: string;
  ean: string | null;
  descricao: string;
  fabricante: string;
  linha: string;
  curva: string;
  comprador: string;
  qtd: number;
  estoque: number;
  demanda_un: number;
  demanda: number;
  perda: number;
  excesso: number;
  qtd_excesso: number;
  pendente: number;
  dias_parado: number | null;
  ult_venda: string | null;
  ult_entrada: string | null;
  zerado_visto_em: string | null;
  data_foto: string;
};
const deFoto = (r: LinhaFoto): ProdutoFoto => ({
  filial: r.filial,
  cdprod: r.cdprod,
  ean: r.ean,
  descricao: r.descricao,
  fabricante: r.fabricante,
  linha: r.linha,
  curva: r.curva,
  comprador: r.comprador,
  qtd: n(r.qtd),
  estoque: n(r.estoque),
  demandaUn: n(r.demanda_un),
  demanda: n(r.demanda),
  perda: n(r.perda),
  excesso: n(r.excesso),
  qtdExcesso: n(r.qtd_excesso),
  pendente: n(r.pendente),
  diasParado: r.dias_parado,
  ultVenda: r.ult_venda,
  ultEntrada: r.ult_entrada,
  zeradoVistoEm: r.zerado_visto_em,
  dataFoto: r.data_foto,
});
type LinhaMes = { filial: number; cdprod: string; descricao: string; fabricante: string; linha: string; venda: number; margem: number; itens: number; custo_un: number | null };
const deMes = (r: LinhaMes): ProdutoMes => ({ filial: r.filial, cdprod: r.cdprod, descricao: r.descricao, fabricante: r.fabricante, linha: r.linha, venda: n(r.venda), margem: n(r.margem), itens: n(r.itens), custoUn: r.custo_un === null ? null : n(r.custo_un) });

export const ehListaDaFoto = (aba: AbaProdutos) => aba === "falta" || aba === "parados" || aba === "excesso";

/** Uma página de uma lista (de = 0, 50, 100…) e o total de linhas da lista. */
export async function listarProdutosClick(f: FiltroProdutos, de: number, ate: number): Promise<{ foto: ProdutoFoto[]; mes: ProdutoMes[]; total: number }> {
  const supabase = await createClient();
  const busca = termoDeBusca(f.busca, 60);
  const trecho = `%${busca.replace(/ /g, "%")}%`; // "2,5 mg" acha "2.5MG": o que foi tirado do texto vale qualquer coisa
  if (ehListaDaFoto(f.aba)) {
    let q = supabase.from("click_produtos").select(COLS_FOTO, { count: "exact" });
    if (f.filial !== null) q = q.eq("filial", f.filial);
    if (f.aba === "falta") q = q.lte("qtd", 0).gt("demanda_un", 0);
    else if (f.aba === "parados") q = q.gt("qtd", 0).gt("dias_parado", f.diasParado);
    else q = q.gt("excesso", 0);
    if (busca) q = q.or(`descricao.ilike.${trecho},fabricante.ilike.${trecho},cdprod.eq.${busca},ean.eq.${busca}`);
    const o = f.ordem;
    if (f.aba === "falta") {
      if (o === "demanda") q = q.order("demanda", { ascending: false });
      else if (o === "zerado") q = q.order("zerado_visto_em", { ascending: true, nullsFirst: false });
      else if (o === "descricao") q = q.order("descricao");
      else q = q.order("perda", { ascending: false });
    } else if (f.aba === "parados") {
      if (o === "dias") q = q.order("dias_parado", { ascending: false });
      else if (o === "descricao") q = q.order("descricao");
      else q = q.order("estoque", { ascending: false });
    } else {
      if (o === "qtd") q = q.order("qtd_excesso", { ascending: false });
      else if (o === "descricao") q = q.order("descricao");
      else q = q.order("excesso", { ascending: false });
    }
    const { data, count, error } = await q.order("filial").order("cdprod").range(de, ate);
    if (error) throw new Error(`Não consegui ler os produtos do Click: ${error.message}`);
    return { foto: ((data ?? []) as unknown as LinhaFoto[]).map(deFoto), mes: [], total: count ?? 0 };
  }
  let q = supabase.from("click_produtos_mes").select(COLS_MES, { count: "exact" }).eq("mes", f.mes).eq("filial", f.filial ?? 0);
  if (f.aba === "margem") {
    q = q.eq("problema_margem", true);
    if (f.tipoMargem === "negativa") q = q.lt("margem", 0);
    else if (f.tipoMargem === "suspeito") q = q.gt("margem", 0);
  } else q = q.gt("venda", 0);
  if (busca) q = q.or(`descricao.ilike.${trecho},fabricante.ilike.${trecho},cdprod.eq.${busca}`);
  const o = f.ordem;
  if (f.aba === "margem") {
    if (o === "venda") q = q.order("venda", { ascending: false });
    else if (o === "descricao") q = q.order("descricao");
    else q = q.order("margem", { ascending: true });
  } else {
    if (o === "itens") q = q.order("itens", { ascending: false });
    else if (o === "margem") q = q.order("margem", { ascending: false });
    else q = q.order("venda", { ascending: false });
  }
  const { data, count, error } = await q.order("cdprod").range(de, ate);
  if (error) throw new Error(`Não consegui ler a venda por produto: ${error.message}`);
  return { foto: [], mes: ((data ?? []) as unknown as LinhaMes[]).map(deMes), total: count ?? 0 };
}

/** Margem negativa ou custo suspeito (margem acima de 90% da venda). */
export function ehMargemProblema(p: { venda: number; margem: number }, tipo: FiltroProdutos["tipoMargem"] = "todos") {
  const negativa = p.margem < 0;
  const suspeito = p.venda > 0 && p.margem > p.venda * 0.9;
  return tipo === "negativa" ? negativa : tipo === "suspeito" ? suspeito : negativa || suspeito;
}

/** A lista inteira (para a planilha), até 100 mil linhas. */
export async function todosProdutosClick(f: FiltroProdutos) {
  const foto: ProdutoFoto[] = [];
  const mes: ProdutoMes[] = [];
  let total = 0;
  for (let de = 0; de < 100_000; de += 1000) {
    const r = await listarProdutosClick(f, de, de + 999);
    foto.push(...r.foto);
    mes.push(...r.mes);
    total = r.total;
    if (r.foto.length + r.mes.length < 1000) break;
  }
  return { foto, mes, total };
}

export type ContagemProdutos = { falta: number; parados: number; excesso: number; margem: number; vendidos: number; perda: number; estoqueParado: number; valorExcesso: number; dataFoto: string | null };

/** Quantos produtos em cada lista (de uma loja ou de todas). */
export async function contagemProdutosClick(filial: number | null, mes: string, diasParado = 180): Promise<ContagemProdutos | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("click_produtos_contagem", { p_filial: filial, p_mes: mes, p_dias_parado: diasParado });
  if (error) throw new Error(`Não consegui contar os produtos do Click: ${error.message}`);
  const r = data?.[0];
  if (!r) return null;
  return {
    falta: n(r.falta),
    parados: n(r.parados),
    excesso: n(r.excesso),
    margem: n(r.margem),
    vendidos: n(r.vendidos),
    perda: n(r.perda),
    estoqueParado: n(r.estoque_parado),
    valorExcesso: n(r.valor_excesso),
    dataFoto: r.data_foto,
  };
}

/** Lojas que já têm produtos do Click (número do Click), e o mês da venda por produto mais recente. */
export async function lojasComProdutosClick() {
  const supabase = await createClient();
  const { data } = await supabase.from("click_produtos_status").select("filial, data_foto, mes, linhas, atualizado_em").order("filial");
  return data ?? [];
}

/** Número da loja no Click a partir do branch_id (F019 → 19). */
export async function filialClickDoBranch(branchId: string | null) {
  if (!branchId) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("branches").select("codigo").eq("id", branchId).maybeSingle();
  const m = /^F(\d{3})$/i.exec(data?.codigo ?? "");
  return m ? Number(m[1]) : null;
}
