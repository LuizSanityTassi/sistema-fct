// Meses fechados do ponto: o espelho guardado no fechamento, o saldo que ele lançou e os meses que uma mudança alcança.
import { dados, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import { recursoLigado } from "@/lib/data/recursos";
import type { ApuracaoDia } from "@/lib/ponto/calculo";
import { lerEspelhoGuardado } from "@/lib/ponto/espelho-guardado";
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
