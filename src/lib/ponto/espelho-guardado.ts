// Espelho como estava no fechamento do mês: o que vai guardado com o fechamento (ponto_fechamento_espelhos) e a leitura de volta.
import type { Json } from "@/lib/supabase/types";
import type { ApuracaoDia, Marcacao, Previsto } from "./calculo";

const VERSAO = 1;
const PREVISTO = { folga: false, horarios: null, minutos: 0, tolerancia: 0, jornada: null, feriado: null, ausencia: null, motivoEscala: null };
const DIA = { trabalhado: 0, intervalo: 0, saldo: 0, extra: 0, extra100: 0, debito: 0, atraso: 0, saidaAntecipada: 0, noturno: 0, falta: false, ocorrencias: [] };

/** Tira o que está vazio, zerado ou falso: na leitura isso volta sozinho. */
const enxuto = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v && !(Array.isArray(v) && !v.length)));

/**
 * Só o que o espelho mostra. IP, aparelho e localização continuam só na marcação, e o texto da ausência só na ausência: a cópia não
 * espalha dado que alguém possa precisar corrigir ou apagar depois.
 */
export function guardarEspelho(dias: ApuracaoDia[]): Json {
  return {
    versao: VERSAO,
    dias: dias.map((d) =>
      enxuto({
        ...d,
        previsto: enxuto({ ...d.previsto, data: null, ausencia: d.previsto.ausencia && { ...d.previsto.ausencia, observacao: null } }),
        marcacoes: d.marcacoes.map(({ id, nsr, momento, tipo, metodo, origem }) => enxuto({ id, nsr, momento, tipo, metodo, origem })),
      }),
    ),
  } as unknown as Json;
}

/** Datas em que a cópia e o cálculo de hoje mostram números ou situação diferentes. */
export function compararEspelho(copia: ApuracaoDia[], hoje: ApuracaoDia[]): string[] {
  const resumo = (d: ApuracaoDia | undefined) => (d ? [d.situacao, d.previsto.minutos, d.trabalhado, d.saldo, d.extra, d.extra100, d.noturno, d.falta].join("|") : "");
  const a = new Map(copia.map((d) => [d.data, d]));
  const b = new Map(hoje.map((d) => [d.data, d]));
  return [...new Set([...a.keys(), ...b.keys()])].filter((data) => resumo(a.get(data)) !== resumo(b.get(data))).sort();
}

type DiaGuardado = Pick<ApuracaoDia, "data" | "situacao"> & Partial<ApuracaoDia> & { previsto: Partial<Previsto> & Pick<Previsto, "origem"> };

/** Os dias guardados, ou null quando a cópia não é de um formato conhecido (aí o espelho é calculado na hora). */
export function lerEspelhoGuardado(dados: unknown): ApuracaoDia[] | null {
  const g = dados as { versao?: unknown; dias?: unknown } | null;
  if (g?.versao !== VERSAO || !Array.isArray(g.dias)) return null;
  return (g.dias as DiaGuardado[]).map((d) => ({
    ...DIA,
    ...d,
    previsto: { ...PREVISTO, ...d.previsto, data: d.data },
    marcacoes: (d.marcacoes ?? []).map((m): Marcacao => ({ ...m, anulada: false })),
  }));
}
