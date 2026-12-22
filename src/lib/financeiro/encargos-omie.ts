// Juros, multas e descontos do Omie no Caixa contábil (pedido do Luiz em 10/12/2026).
// A planilha do Fluxo de Caixa do Omie traz o valor do TÍTULO: sem os juros e a multa pagos e sem abater o desconto
// obtido (conferido em nov/2026: ICMS da Nazário pago 188.738,05 com 8.644,49 de multa entrou 180.093,56; aluguel da
// F101 pago 12.828,87 com 292,67 de desconto entrou 13.121,54). Esses valores nascem na baixa do título.
//
// 1) O robô do caixa (madrugada) lê, dia a dia, as baixas de contas a pagar (BXCP) pela data de pagamento e guarda cada
//    juro, multa e desconto em fin_encargos_omie, por baixa e filial (divisão da baixa; sem ela, a do título). O dia só é
//    gravado se o número de baixas lidas bater com o total do Omie. Só leitura no Omie.
// 2) Nada entra no Caixa contábil sozinho: na aba "Importar novo mês", com o mês inteiro lido, a pessoa lança tudo de
//    uma vez (um lote, desfazível). A descrição do lançamento é a trava contra duplicidade.
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarAuditoria } from "@/lib/auditoria";
import { baixasPagarDoDia, departamentosDoTitulo, EMPRESAS_OMIE, listarDepartamentosOmie, OmieErro, type BaixaPagarOmie, type Chaves, type EmpresaOmie } from "@/lib/conciliacao/omie-api";
import { chavesOmieServico } from "@/lib/integracoes/segredos";
import type { Database } from "@/lib/supabase/types";
import { instanteBrasil } from "@/lib/validacao/datas";
import { br, diaBrasil, DIAS_RELIDOS, resolvedorFilial, somarDias, TempoEsgotado } from "./caixa-omie";
import { CATEGORIA_ENCARGO, idBaixa, montarEncargos, TIPOS_ENCARGO, valoresDa, type Cadastros, type Departamentos, type TipoEncargo } from "./encargos-omie-regras";

export { CATEGORIA_ENCARGO, montarEncargos, repartirCentavos, TIPOS_ENCARGO, type TipoEncargo } from "./encargos-omie-regras";

type Cliente = SupabaseClient<Database>;

/** Primeiro dia lido (novembro/2026 foi lançado à mão em 10/12/2026, com a mesma descrição: não duplica). */
export const INICIO_ENCARGOS_OMIE = "2026-11-01";
const EMPRESAS: EmpresaOmie[] = ["varela", "nazario"];

/** Lê o dia inteiro de uma empresa no Omie e troca o que estava guardado. Devolve quantas baixas. */
async function coletarDia(admin: Cliente, ch: Chaves, emp: EmpresaOmie, dia: string, cad: Cadastros, prazo: number) {
  const baixas: BaixaPagarOmie[] = [];
  let total = 0;
  for (let pagina = 1, paginas = 1; pagina <= paginas; pagina++) {
    if (Date.now() > prazo) throw new TempoEsgotado();
    const r = await baixasPagarDoDia(ch, emp, br(dia), pagina);
    paginas = r.paginas;
    total = r.total;
    baixas.push(...r.baixas);
  }
  // conferência: alguém mexendo no Omie durante a leitura desloca as páginas (baixa pulada ou repetida)
  const ids = new Set(baixas.map(idBaixa));
  if (baixas.length !== total || ids.size !== baixas.length) throw new OmieErro(`${EMPRESAS_OMIE[emp]} ${br(dia)}: li ${baixas.length} baixas (${ids.size} diferentes) e o Omie informa ${total}; o dia fica para a próxima rodada.`);
  // baixa com juros/multa/desconto e sem departamentos (o desconto costuma vir assim): usa a divisão do título
  const depsDoTitulo = new Map<string, Departamentos>();
  for (const b of baixas) {
    const cod = b.detalhes?.nCodTitulo;
    if (!cod || (b.departamentos?.length ?? 0) > 0 || !valoresDa(b).length || depsDoTitulo.has(String(cod))) continue;
    if (Date.now() > prazo) throw new TempoEsgotado();
    depsDoTitulo.set(String(cod), await departamentosDoTitulo(ch, emp, cod));
  }
  const linhas = montarEncargos(emp, dia, baixas, depsDoTitulo, cad);
  const { error: e1 } = await admin.from("fin_encargos_omie").delete().eq("empresa", emp).eq("data", dia);
  if (e1) throw new Error(e1.message);
  if (linhas.length) {
    const { error } = await admin.from("fin_encargos_omie").insert(linhas);
    if (error) {
      await admin.from("fin_encargos_omie").delete().eq("empresa", emp).eq("data", dia);
      throw new Error(error.message);
    }
  }
  const comEncargo = baixas.filter((b) => valoresDa(b).length > 0).length;
  const { error: e2 } = await admin.from("fin_encargos_omie_dias").upsert({ empresa: emp, data: dia, baixas: baixas.length, com_encargo: comEncargo, coletado_em: new Date().toISOString() }, { onConflict: "empresa,data" });
  if (e2) throw new Error(e2.message);
  return baixas.length;
}

/** Dias a ler, em ordem: os últimos dias (relidos uma vez por noite) e depois o que falta, do mais recente para trás. */
export async function diasPendentesEncargos(admin: Cliente, agora = new Date()) {
  const ontem = diaBrasil(agora, 1);
  const feitos = new Map<string, string>();
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await admin.from("fin_encargos_omie_dias").select("empresa, data, coletado_em").gte("data", INICIO_ENCARGOS_OMIE).order("data").range(desde, desde + 999);
    if (error) throw new Error(error.message);
    for (const d of data ?? []) feitos.set(`${d.empresa}|${d.data}`, d.coletado_em);
    if ((data?.length ?? 0) < 1000) break;
  }
  const inicioHoje = instanteBrasil(diaBrasil(agora));
  const out: { empresa: EmpresaOmie; data: string }[] = [];
  for (let d = ontem; d >= INICIO_ENCARGOS_OMIE; d = somarDias(d, -1)) {
    const recente = d > somarDias(ontem, -DIAS_RELIDOS);
    for (const emp of EMPRESAS) {
      const quando = feitos.get(`${emp}|${d}`);
      if (!quando || (recente && quando < inicioHoje)) out.push({ empresa: emp, data: d });
    }
  }
  return out;
}

/** Uma rodada do robô: lê os dias pendentes enquanto houver tempo. */
export async function coletarEncargosOmie(admin: Cliente, prazoMs: number, agora = new Date()) {
  const prazo = Date.now() + prazoMs;
  const pendentes = await diasPendentesEncargos(admin, agora);
  const feitos: string[] = [];
  const erros: string[] = [];
  if (!pendentes.length || prazoMs < 30_000) return { pendentes: pendentes.length, feitos, erros };
  const chaves = new Map<EmpresaOmie, Chaves | null>();
  const departamentos = new Map<EmpresaOmie, Map<string, string>>();
  const filial = await resolvedorFilial(admin);
  const { data: filiais, error: eFil } = await admin.from("branches").select("id, codigo");
  if (eFil) throw new Error(eFil.message);
  const codigoFilial = new Map((filiais ?? []).map((b) => [b.id, b.codigo]));
  const pulada = new Set<EmpresaOmie>();
  for (const p of pendentes) {
    if (Date.now() > prazo - 20_000) break;
    if (pulada.has(p.empresa)) continue;
    try {
      if (!chaves.has(p.empresa)) chaves.set(p.empresa, await chavesOmieServico(admin, p.empresa));
      const ch = chaves.get(p.empresa);
      if (!ch) {
        erros.push(`${EMPRESAS_OMIE[p.empresa]}: chaves da Omie não configuradas`);
        pulada.add(p.empresa);
        continue;
      }
      if (!departamentos.has(p.empresa)) departamentos.set(p.empresa, new Map((await listarDepartamentosOmie(ch, p.empresa, true)).map((d) => [d.codigo, d.descricao])));
      const n = await coletarDia(admin, ch, p.empresa, p.data, { departamentos: departamentos.get(p.empresa)!, filial, codigoFilial }, prazo - 15_000);
      feitos.push(`${p.empresa} ${p.data} (${n})`);
    } catch (e) {
      if (e instanceof TempoEsgotado) break;
      const msg = e instanceof Error ? e.message : String(e);
      erros.push(`${EMPRESAS_OMIE[p.empresa]} ${p.data}: ${msg}`);
      if (/bloqueada|conex|consumo/i.test(msg)) pulada.add(p.empresa);
    }
  }
  return { pendentes: pendentes.length, feitos, erros };
}

// ---------------------------------------------------------------- lançar no Caixa contábil (pela pessoa, na tela)

type Guardada = { empresa: string; data: string; tipo: string; valor: number; branch_id: string | null; departamento_nome: string | null; descricao: string };

export type ResumoEncargosMes = {
  mes: string;
  diasNoMes: number;
  empresas: { empresa: EmpresaOmie; nome: string; diasLidos: number; ultimaLeitura: string | null; linhas: number; juros: number; multa: number; desconto: number; jaLancadas: number }[];
  semFilial: string[];
  aLancar: number;
  jaLancadas: number;
  completo: boolean;
};

const ultimoDia = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();

async function carregarMes(supabase: Cliente, mes: string) {
  const de = `${mes}-01`;
  const ate = `${mes}-${String(ultimoDia(mes)).padStart(2, "0")}`;
  const guardadas: Guardada[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase.from("fin_encargos_omie").select("empresa, data, tipo, valor, branch_id, departamento_nome, descricao").gte("data", de).lte("data", ate).order("id").range(desde, desde + 999);
    if (error) throw new Error(error.message);
    guardadas.push(...((data ?? []) as Guardada[]));
    if ((data?.length ?? 0) < 1000) break;
  }
  const { data: dias, error: eDias } = await supabase.from("fin_encargos_omie_dias").select("empresa, data, coletado_em").gte("data", de).lte("data", ate);
  if (eDias) throw new Error(eDias.message);
  // o que já está no Caixa contábil (lançado por esta tela ou à mão com a mesma descrição)
  const lancadas = new Set<string>();
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase.from("fin_lancamentos").select("descricao").eq("competencia", mes).eq("origem", "omie").like("descricao", "% Omie % · baixa %").order("id").range(desde, desde + 999);
    if (error) throw new Error(error.message);
    for (const l of data ?? []) if (l.descricao) lancadas.add(l.descricao);
    if ((data?.length ?? 0) < 1000) break;
  }
  return { guardadas, dias: dias ?? [], lancadas };
}

/** O que há para lançar no mês: leitura completa por empresa, totais, já lançado e departamentos sem filial. */
export async function resumoEncargosMes(supabase: Cliente, mes: string): Promise<ResumoEncargosMes> {
  const { guardadas, dias, lancadas } = await carregarMes(supabase, mes);
  const diasNoMes = ultimoDia(mes);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const empresas = EMPRESAS.map((emp) => {
    const minhas = guardadas.filter((g) => g.empresa === emp);
    const meusDias = dias.filter((d) => d.empresa === emp);
    const soma = (t: TipoEncargo) => r2(minhas.filter((g) => g.tipo === t).reduce((s, g) => s + Number(g.valor), 0));
    return {
      empresa: emp,
      nome: EMPRESAS_OMIE[emp],
      diasLidos: meusDias.length,
      ultimaLeitura: meusDias.reduce<string | null>((m, d) => (!m || d.coletado_em > m ? d.coletado_em : m), null),
      linhas: minhas.length,
      juros: soma("juros"),
      multa: soma("multa"),
      desconto: soma("desconto"),
      jaLancadas: minhas.filter((g) => lancadas.has(g.descricao)).length,
    };
  });
  const semFilial = [...new Set(guardadas.filter((g) => !g.branch_id).map((g) => g.departamento_nome || "(sem departamento)"))].sort();
  const jaLancadas = empresas.reduce((s, e) => s + e.jaLancadas, 0);
  return { mes, diasNoMes, empresas, semFilial, jaLancadas, aLancar: guardadas.length - jaLancadas, completo: empresas.every((e) => e.diasLidos === diasNoMes) };
}

/** Lança no Caixa contábil, num lote só, o que foi lido do mês e ainda não está lá. Recusa mês incompleto, travado
 *  ou fechado (fechado: só o administrador) e departamento sem filial. */
export async function lancarEncargosMes(supabase: Cliente, userId: string, mes: string, admin: boolean) {
  const [{ data: fechado }, { data: travado }, { data: cats, error: eCat }] = await Promise.all([
    supabase.from("fin_meses_fechados").select("competencia").eq("competencia", mes).maybeSingle(),
    supabase.from("contabil_meses_travados").select("competencia").eq("competencia", `${mes}-01`).maybeSingle(),
    supabase.from("fin_categorias").select("id, tipo, grupo, nome, ativo"),
  ]);
  if (eCat) throw new Error(eCat.message);
  if (travado) throw new Error("Este mês está travado pelo contador: nada pode ser lançado nele.");
  if (fechado && !admin) throw new Error("Este mês está fechado: só o administrador lança nele.");
  const categoria = new Map<TipoEncargo, string>();
  for (const t of TIPOS_ENCARGO) {
    const c = CATEGORIA_ENCARGO[t];
    const achada = (cats ?? []).find((x) => x.tipo === c.tipo && x.grupo === c.grupo && x.nome === c.nome);
    if (!achada) throw new Error(`Falta a categoria "${c.grupo} → ${c.nome}" no Caixa contábil.`);
    categoria.set(t, achada.id);
  }
  const resumo = await resumoEncargosMes(supabase, mes);
  if (!resumo.completo) throw new Error("O mês ainda não foi lido inteiro no Omie (o robô lê de madrugada). Tente de novo depois.");
  if (resumo.semFilial.length) throw new Error(`Departamento sem filial no portal: ${resumo.semFilial.join(", ")}. Acerte o cadastro e espere a próxima leitura.`);
  const { guardadas, lancadas } = await carregarMes(supabase, mes);
  const novas = guardadas.filter((g): g is Guardada & { branch_id: string } => !!g.branch_id && !lancadas.has(g.descricao));
  if (!novas.length) return { inseridos: 0, pulados: guardadas.length, lote: null as string | null };
  const lote = crypto.randomUUID();
  const linhas = novas.map((g) => ({
    branch_id: g.branch_id,
    tipo: CATEGORIA_ENCARGO[g.tipo as TipoEncargo].tipo,
    categoria_id: categoria.get(g.tipo as TipoEncargo)!,
    valor: Number(g.valor),
    data: g.data,
    competencia: mes,
    descricao: g.descricao,
    origem: "omie" as const,
    lote_id: lote,
    created_by: userId,
  }));
  let inseridos = 0;
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await supabase.from("fin_lancamentos").insert(linhas.slice(i, i + 500));
    if (error) {
      if (inseridos > 0) await supabase.from("fin_lancamentos").delete().eq("lote_id", lote); // nada pela metade
      throw new Error(error.message);
    }
    inseridos += Math.min(500, linhas.length - i);
  }
  const total = (t: "pagar" | "receber") => Math.round(linhas.filter((l) => l.tipo === t).reduce((s, l) => s + l.valor, 0) * 100) / 100;
  await registrarAuditoria(supabase, {
    userId,
    acao: "importar",
    entidade: "fin_lancamentos",
    registroId: lote,
    novo: { origem: "omie", lote, competencia: mes, descricao: "Juros, multas e descontos das baixas de contas a pagar do Omie", inseridos, pulados: guardadas.length - novas.length, total_pagar: total("pagar"), total_receber: total("receber") },
  });
  return { inseridos, pulados: guardadas.length - novas.length, lote };
}
