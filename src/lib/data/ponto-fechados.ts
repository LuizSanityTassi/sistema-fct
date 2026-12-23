// Meses fechados do ponto: o espelho guardado no fechamento, o saldo que ele lançou e os meses que uma mudança alcança.
import { dados, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import { recursoLigado } from "@/lib/data/recursos";
import type { ApuracaoDia } from "@/lib/ponto/calculo";
import { compararEspelho, lerEspelhoGuardado } from "@/lib/ponto/espelho-guardado";
import { avisoMesFechado, mesesAlcancados, type Alcance } from "@/lib/ponto/mes-fechado";
import { createClient } from "@/lib/supabase/server";

/** Tabela que o banco ainda não tem (migração 0261 não aplicada). */
const TABELA_NAO_EXISTE = "PGRST205";
const LOTE = 100;

export const espelhoCongelado = () => recursoLigado("ponto_espelho_congelado");

/** Com o espelho congelado: os dias guardados no fechamento, por pessoa e data, dos meses fechados que tocam o período. */
export async function espelhosDoFechamento(ids: string[], de: string, ate: string) {
  const mapa = new Map<string, Map<string, ApuracaoDia>>();
  if (!(await espelhoCongelado())) return mapa;
  const supabase = await createClient();
  for (let i = 0; i < ids.length; i += LOTE) {
    const { data, error } = await supabase
      .from("ponto_fechamento_espelhos")
      .select("employee_id, dados")
      .in("employee_id", ids.slice(i, i + LOTE))
      .gte("competencia", `${de.slice(0, 7)}-01`)
      .lte("competencia", ate)
      .order("gravado_em");
    if (error?.code === TABELA_NAO_EXISTE) return mapa;
    if (error) throw new Error(error.message, { cause: error });
    for (const l of data ?? []) {
      const dias = mapa.get(l.employee_id) ?? new Map<string, ApuracaoDia>();
      for (const d of lerEspelhoGuardado(l.dados) ?? []) dias.set(d.data, d);
      mapa.set(l.employee_id, dias);
    }
  }
  return mapa;
}

/** Destes fechamentos, os que têm a cópia do espelho de alguém. Os outros foram fechados sem ela e continuam calculados na hora. */
export async function fechamentosComCopia(ids: string[]) {
  if (!ids.length) return new Set<string>();
  const supabase = await createClient();
  const linhas = await lerTudo((de, ate) => supabase.from("ponto_fechamento_espelhos").select("fechamento_id, employee_id").in("fechamento_id", ids).order("fechamento_id").order("employee_id").range(de, ate));
  return new Set(linhas.map((l) => l.fechamento_id));
}

export type MudancaPrevia = { id: string; nome: string; filial: string; guardado: number; hoje: number; dias: string[] };

/**
 * O que muda na tela se o recurso do espelho congelado for ligado: de cada pessoa dos meses fechados, a cópia do fechamento contra o
 * espelho calculado hoje (`apuradosHoje` vem sem a cópia). Só lê.
 */
export async function previaDoCongelado(fechamentos: { id: string; branch_id: string }[], apuradosHoje: { func: { id: string; nome: string; branch_id: string; filialCodigo: string }; dias: ApuracaoDia[]; totais: { saldo: number } }[]) {
  const supabase = await createClient();
  const copias = new Map<string, ApuracaoDia[] | null>();
  for (let i = 0; i < fechamentos.length; i += 5) {
    const ids = fechamentos.slice(i, i + 5).map((f) => f.id);
    const linhas = await lerTudo((de, ate) => supabase.from("ponto_fechamento_espelhos").select("fechamento_id, employee_id, dados").in("fechamento_id", ids).order("fechamento_id").order("employee_id").range(de, ate));
    for (const l of linhas) copias.set(l.employee_id, lerEspelhoGuardado(l.dados));
  }
  const fechadas = new Set(fechamentos.map((f) => f.branch_id));
  const mudam: MudancaPrevia[] = [];
  let iguais = 0;
  let semCopia = 0;
  for (const a of apuradosHoje) {
    if (!fechadas.has(a.func.branch_id)) continue;
    const copia = copias.get(a.func.id);
    if (!copia) {
      semCopia++;
      continue;
    }
    const dias = compararEspelho(copia, a.dias);
    if (dias.length) mudam.push({ id: a.func.id, nome: a.func.nome, filial: a.func.filialCodigo, guardado: copia.reduce((s, d) => s + d.saldo, 0), hoje: a.totais.saldo, dias });
    else iguais++;
  }
  return { mudam: mudam.sort((a, b) => a.filial.localeCompare(b.filial) || a.nome.localeCompare(b.nome)), iguais, semCopia };
}

/** Versões do fechamento que foram reabertas, da mais nova para a mais antiga, com o saldo que cada pessoa tinha (só Administrador e RH). */
export async function versoesDoFechamento(fechamentoId: string) {
  const supabase = await createClient();
  const versoes = await dados(supabase.from("ponto_fechamento_versoes").select("id, versao, fechado_por, fechado_em, reaberto_por, reaberto_em, motivo").eq("fechamento_id", fechamentoId).order("versao", { ascending: false }));
  if (!versoes.length) return [];
  const pessoas = await lerTudo((de, ate) =>
    supabase
      .from("ponto_fechamento_versao_pessoas")
      .select("versao_id, employee_id, minutos")
      .in("versao_id", versoes.map((v) => v.id))
      .order("versao_id")
      .order("employee_id")
      .range(de, ate),
  );
  return versoes.map((v) => ({ ...v, pessoas: pessoas.filter((p) => p.versao_id === v.id) }));
}

/** Minutos do mês que o fechamento lançou no banco de horas da pessoa, na filial dela ou na anterior (sem lançamento = zero). */
export async function saldoLancadoNoFechamento(employeeId: string, de: string, ate: string) {
  const supabase = await createClient();
  const linhas = await dados(supabase.from("ponto_banco_movimentos").select("minutos").eq("employee_id", employeeId).eq("tipo", "fechamento").gte("data", de).lte("data", ate));
  return linhas.reduce((s, l) => s + l.minutos, 0);
}

/** Meses fechados de todas as filiais, a partir do mês desta data. */
export async function fechadosDesde(data: string) {
  const supabase = await createClient();
  return lerTudo((de, ate) => supabase.from("ponto_fechamentos").select("id, competencia, branch_id").eq("status", "fechado").gte("competencia", `${data.slice(0, 7)}-01`).order("id").range(de, ate));
}

/** Frase de aviso quando a mudança alcança mês fechado; vazia quando não alcança. Nunca derruba o que a pessoa acabou de salvar. */
export async function avisoSeAlcancaFechado(alcances: Alcance[]) {
  if (!alcances.length) return "";
  try {
    const meses = mesesAlcancados(await fechadosDesde(alcances.map((a) => a.desde).sort()[0]), alcances);
    return meses.length ? avisoMesFechado(meses, await espelhoCongelado()) : "";
  } catch (e) {
    console.error("[ponto] mês fechado:", mensagemDoErro(e));
    return "Não foi possível conferir se isso alcança mês já fechado.";
  }
}

/** Períodos em que alguém usou esta jornada: por vínculo próprio ou pela jornada padrão da filial. */
export async function alcanceDaJornada(jornadaId: string): Promise<Alcance[]> {
  const supabase = await createClient();
  const [vinculos, filiais] = await Promise.all([
    lerTudo((de, ate) => supabase.from("ponto_vinculos").select("id, inicio, fim, employees(ponto_filial_id)").eq("jornada_id", jornadaId).order("id").range(de, ate)),
    dados(supabase.from("ponto_config_filial").select("branch_id, inicio_controle").eq("jornada_padrao_id", jornadaId)),
  ]);
  return [...vinculos.map((v) => ({ desde: v.inicio, ate: v.fim, filial: v.employees?.ponto_filial_id })), ...filiais.map((c) => ({ desde: c.inicio_controle, filial: c.branch_id }))];
}
