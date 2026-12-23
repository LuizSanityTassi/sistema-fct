import { mensagemDoErro } from "@/lib/data/consulta";
import { rpcPaginado } from "@/lib/data/dre";
import { listarCategorias, listarUnidadesFinanceiro } from "@/lib/data/financeiro";
import { EMPRESAS_CAIXA } from "@/lib/financeiro/rotulos";
import type { Regra } from "@/lib/fluxo-caixa/classes";
import type { EmpresaFluxo } from "@/lib/fluxo-caixa/omie-pivot";
import { fimDeSemana, somaDias } from "@/lib/fluxo-caixa/periodos";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const ROTA_FLUXO = "/financeiro/fluxo-caixa";

/** Um dia do fluxo, somado nas empresas pedidas. `receber`/`cartao` null = ninguém digitou. */
export type DiaFluxo = {
  data: string;
  receber: number | null;
  cartao: number | null;
  pagar: number;
  /** a pagar do dia por grupo + categoria do Omie */
  pagarCats: { grupo: string; categoria: string; valor: number }[];
  motivo: string | null;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * A receber, cartão, a pagar e motivos de `de` a `ate`, por dia. Com as duas empresas, soma e junta os motivos.
 * Como na planilha do fluxo semanal, o a pagar de sábado, domingo e feriado vai para o próximo dia útil
 * (por isso busca alguns dias antes de `de`: o fim de semana anterior cai na primeira segunda do período).
 */
export async function fluxoDoPeriodo(empresas: readonly EmpresaFluxo[], de: string, ate: string) {
  const supabase = await createClient();
  const deBusca = somaDias(de, -10);
  const [pagar, previsoes, motivos, feriados] = await Promise.all([
    rpcPaginado((a, b) => supabase.rpc("fin_fluxo_pagar_somas", { p_de: deBusca, p_ate: ate }).range(a, b)),
    rpcPaginado((a, b) => supabase.from("fin_fluxo_previsoes").select("empresa, data, campo, valor").gte("data", de).lte("data", ate).in("empresa", [...empresas]).order("data").order("empresa").order("campo").range(a, b)),
    rpcPaginado((a, b) => supabase.from("fin_fluxo_motivos").select("empresa, data, texto").gte("data", de).lte("data", ate).in("empresa", [...empresas]).order("data").order("empresa").range(a, b)),
    feriadosDoPeriodo(deBusca, somaDias(ate, 10)),
  ]);
  const proximoDiaUtil = (d: string) => {
    while (fimDeSemana(d) || feriados.has(d)) d = somaDias(d, 1);
    return d;
  };
  const dias = new Map<string, DiaFluxo>();
  const dia = (d: string) => {
    let x = dias.get(d);
    if (!x) dias.set(d, (x = { data: d, receber: null, cartao: null, pagar: 0, pagarCats: [], motivo: null }));
    return x;
  };
  for (const p of pagar) {
    if (!empresas.includes(p.empresa as EmpresaFluxo)) continue;
    const d = proximoDiaUtil(p.data);
    if (d < de || d > ate) continue;
    const x = dia(d);
    const v = Number(p.valor);
    x.pagar = r2(x.pagar + v);
    const c = x.pagarCats.find((y) => y.grupo === p.grupo && y.categoria === p.categoria);
    if (c) c.valor = r2(c.valor + v);
    else x.pagarCats.push({ grupo: p.grupo, categoria: p.categoria, valor: v });
  }
  for (const p of previsoes) {
    const x = dia(p.data);
    const campo = p.campo === "cartao" ? "cartao" : "receber";
    x[campo] = r2((x[campo] ?? 0) + Number(p.valor));
  }
  for (const m of motivos) {
    const x = dia(m.data);
    const texto = empresas.length > 1 ? `${m.empresa}: ${m.texto}` : m.texto;
    x.motivo = x.motivo ? `${x.motivo} · ${texto}` : texto;
  }
  return dias;
}

/** Feriados nacionais (cadastro do ponto) do período: data → nome. */
export async function feriadosDoPeriodo(de: string, ate: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("ponto_feriados").select("data, nome").is("branch_id", null).gte("data", de).lte("data", ate);
  return new Map((data ?? []).map((f) => [f.data, f.nome]));
}

/** Pode editar o fluxo? Admin e financeiro sempre; quem recebeu a tela compartilhada, se marcado "pode editar". */
export async function acessoFluxo(userId: string, papel: string) {
  if (papel === "admin" || papel === "financeiro") return { editar: true, compartilhar: true };
  const supabase = await createClient();
  const { data } = await supabase.from("acesso_telas").select("pode_editar").eq("user_id", userId).eq("rota", ROTA_FLUXO).maybeSingle();
  return { editar: !!data?.pode_editar, compartilhar: false };
}

export type NotaFluxo = {
  id: string;
  empresa: string | null;
  referencia: string | null;
  texto: string;
  importante: boolean;
  autorId: string;
  autor: string;
  criadoEm: string;
  resolvidaEm: string | null;
  resolvidaPor: string | null;
};

/** Anotações da empresa (e as das duas empresas), abertas primeiro. */
export async function notasFluxo(empresas: readonly EmpresaFluxo[]): Promise<NotaFluxo[]> {
  const supabase = await createClient();
  const notas = () =>
    supabase
      .from("fin_fluxo_notas")
      .select("id, empresa, referencia, texto, importante, autor, criado_em, resolvida_em, autor_p:profiles!fin_fluxo_notas_autor_fkey(nome), resolvida_p:profiles!fin_fluxo_notas_resolvida_por_fkey(nome)")
      .or(`empresa.is.null,empresa.in.(${empresas.map((e) => `"${e}"`).join(",")})`);
  // o limite é só das resolvidas: uma aberta antiga não some do quadro porque vieram muitas depois dela
  const [abertas, resolvidas] = await Promise.all([
    notas().is("resolvida_em", null).order("criado_em", { ascending: false }),
    notas().not("resolvida_em", "is", null).order("resolvida_em", { ascending: false }).limit(200),
  ]);
  if (abertas.error) throw new Error(abertas.error.message);
  if (resolvidas.error) throw new Error(resolvidas.error.message);
  return [...abertas.data, ...resolvidas.data]
    .map((n) => ({
      id: n.id,
      empresa: n.empresa,
      referencia: n.referencia,
      texto: n.texto,
      importante: n.importante,
      autorId: n.autor,
      autor: n.autor_p?.nome ?? "—",
      criadoEm: n.criado_em,
      resolvidaEm: n.resolvida_em,
      resolvidaPor: n.resolvida_p?.nome ?? null,
    }))
    .sort((a, b) => Number(!!a.resolvidaEm) - Number(!!b.resolvidaEm) || Number(b.importante) - Number(a.importante) || b.criadoEm.localeCompare(a.criadoEm));
}

/** Empresas que já tiveram alguma importação do a pagar do Omie. */
export async function empresasComPagarImportado() {
  const supabase = await createClient();
  const { data } = await supabase.from("fin_fluxo_pagar_importacoes").select("empresa").limit(500);
  return new Set((data ?? []).map((i) => i.empresa));
}

export async function ultimasImportacoesPagar() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("fin_fluxo_pagar_importacoes")
    .select("id, empresa, arquivo, gerado, de, ate, linhas, total, criado_em, quem:profiles!fin_fluxo_pagar_importacoes_criado_por_fkey(nome)")
    .order("criado_em", { ascending: false })
    .limit(6);
  return (data ?? []).map((i) => ({ ...i, total: Number(i.total), quem: i.quem?.nome ?? "—" }));
}

export type FalhaOmie = { id: string; quando: string; texto: string };

/**
 * A última leitura do a pagar no Omie de cada tipo (próximos 45 dias e meses seguintes), se terminou com problema: os números da tela
 * podem estar velhos. O registro dos robôs é só de administrador e TI; daqui sai só a frase, para quem já abriu a tela do fluxo.
 */
export async function falhasLeituraOmie(): Promise<FalhaOmie[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  const { data, error } = await admin.from("robo_execucoes").select("id, iniciada_em, situacao, resumo, detalhes").eq("rotina", "pagar-omie").order("iniciada_em", { ascending: false }).limit(20);
  if (error) {
    console.error("[fluxo de caixa] últimas leituras do Omie:", mensagemDoErro(error)); // antes da migração 0238 não há registro
    return [];
  }
  const rodadas = data.map((r) => ({ ...r, ...(r.detalhes as { modo?: string; erros?: string[] } | null) }));
  // aberta há mais de 10 minutos morreu no meio; menos que isso ainda está lendo
  const morreu = (r: (typeof rodadas)[number]) => r.situacao === "rodando" && Date.parse(r.iniciada_em) < Date.now() - 10 * 60_000;
  const falhas = new Map<string, FalhaOmie>();
  for (const modo of ["proximos", "completo"]) {
    // a que morreu no meio não diz o tipo: vale para os dois
    const ultima = rodadas.find((r) => (r.situacao !== "rodando" || morreu(r)) && (r.modo ?? modo) === modo);
    if (!ultima || ultima.situacao === "ok") continue;
    // nos meses seguintes, acabar o tempo é o normal: a rodada seguinte continua de onde parou
    if (modo === "completo" && ultima.situacao === "parcial" && !ultima.erros?.length) continue;
    falhas.set(ultima.id, { id: ultima.id, quando: ultima.iniciada_em, texto: (ultima.modo && ultima.resumo) || "a leitura parou no meio." });
  }
  return [...falhas.values()];
}

/** Quem recebeu a tela compartilhada + pessoas ativas que ainda não veem (para o administrador/financeiro escolher). */
export async function compartilhamentosFluxo() {
  const supabase = await createClient();
  const [{ data: acessos }, { data: pessoas }] = await Promise.all([
    supabase.from("acesso_telas").select("user_id, pode_editar, criado_em, pessoa:profiles!acesso_telas_user_id_fkey(nome, papel)").eq("rota", ROTA_FLUXO).order("criado_em"),
    supabase.from("profiles").select("id, nome, papel, admin_sistema").eq("ativo", true).order("nome"),
  ]);
  const com = new Set((acessos ?? []).map((a) => a.user_id));
  return {
    acessos: (acessos ?? []).map((a) => ({ userId: a.user_id, nome: a.pessoa?.nome ?? "—", papel: a.pessoa?.papel ?? "usuario", podeEditar: a.pode_editar })),
    // admin e financeiro já veem pelo papel
    disponiveis: (pessoas ?? []).filter((p) => !com.has(p.id) && p.papel !== "admin" && p.papel !== "financeiro" && !p.admin_sistema).map((p) => ({ id: p.id, nome: p.nome, papel: p.papel })),
  };
}

/** Regras de lugar das categorias (fin_fluxo_classes). */
export async function regrasFluxo(): Promise<Regra[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("fin_fluxo_classes").select("grupo, categoria, lugar, ordem");
  if (error) throw new Error(error.message);
  return data;
}

/** Categorias de despesa do Omie que o sistema conhece: as do plano de categorias e as que vieram no a pagar. */
export async function categoriasDespesaOmie() {
  const supabase = await createClient();
  const [{ data: plano }, pagar] = await Promise.all([
    supabase.from("fin_categorias").select("grupo, nome").eq("tipo", "pagar"),
    rpcPaginado((a, b) => supabase.rpc("fin_fluxo_pagar_somas", { p_de: "2000-01-01", p_ate: "2100-12-31" }).range(a, b)),
  ]);
  const vistas = new Map<string, { grupo: string; categoria: string; noAPagar: number }>();
  for (const c of plano ?? []) vistas.set(`${c.grupo}|${c.nome}`, { grupo: c.grupo, categoria: c.nome, noAPagar: 0 });
  for (const p of pagar) {
    if (!p.categoria) continue;
    const k = `${p.grupo}|${p.categoria}`;
    const v = vistas.get(k) ?? { grupo: p.grupo, categoria: p.categoria, noAPagar: 0 };
    v.noAPagar = r2(v.noAPagar + Number(p.valor));
    vistas.set(k, v);
  }
  return [...vistas.values()];
}

/**
 * Realizado (a parte contábil) por mês e categoria, a pagar e a receber: os lançamentos que já estão no sistema (importados do Omie), das
 * unidades da empresa (VARELA inclui Itajaí; NAZÁRIO inclui Blumenau). `de`/`ate` = aaaa-mm.
 */
export async function realizadoPorCategoria(empresas: readonly EmpresaFluxo[], de: string, ate: string) {
  const supabase = await createClient();
  const grupos = EMPRESAS_CAIXA.filter((e) => empresas.includes(e.nome as EmpresaFluxo)).flatMap((e) => [...e.grupos] as string[]);
  const [unidades, categorias] = await Promise.all([listarUnidadesFinanceiro(), listarCategorias()]);
  const branches = unidades.filter((u) => grupos.includes(u.grupo)).map((u) => u.id);
  if (!branches.length) return [];
  const cat = new Map(categorias.map((c) => [c.id, c]));
  const linhas = await rpcPaginado((a, b) => supabase.rpc("fin_dre", { p_de: de, p_ate: ate, p_branches: branches }).range(a, b));
  return linhas
    .filter((l) => l.tipo === "pagar" || l.tipo === "receber")
    .map((l) => ({ tipo: l.tipo as "pagar" | "receber", competencia: l.competencia.trim(), grupo: cat.get(l.categoria_id)?.grupo ?? "", categoria: cat.get(l.categoria_id)?.nome ?? "", valor: Number(l.total) }));
}

/**
 * Valores digitados à mão no quadro mensal (planilha do contador) do ano: chave empresa|mês(0–11)|linha|coluna.
 * `ok: false` = a tabela ainda não existe no banco (o quadro abre só com o que é calculado).
 */
export async function ajustesMensais(ano: string) {
  const manual = new Map<string, number>();
  try {
    const supabase = await createClient();
    const linhas = await rpcPaginado((a, b) =>
      supabase.from("fin_fluxo_planilha").select("empresa, mes, linha, coluna, valor").gte("mes", `${ano}-01-01`).lte("mes", `${ano}-12-01`).order("mes").order("empresa").order("linha").order("coluna").range(a, b),
    );
    for (const l of linhas) manual.set(`${l.empresa}|${Number(l.mes.slice(5, 7)) - 1}|${l.linha}|${l.coluna}`, Number(l.valor));
    return { manual, ok: true };
  } catch {
    return { manual, ok: false };
  }
}
