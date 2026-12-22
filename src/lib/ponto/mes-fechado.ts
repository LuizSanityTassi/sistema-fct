// O que ainda muda num mês fechado e como dizer isso. Marcações, ajustes, escalas e ausências ficam travadas no banco; jornada, feriado
// e configuração da filial recalculam o espelho também dos meses fechados, até a empresa decidir (recurso ponto_espelho_congelado).
// O saldo lançado no banco de horas nunca muda sozinho.

export type MesFechado = { competencia: string; branch_id: string };
/** Período de uma mudança. Sem fim, vale dali em diante; sem filial, vale para todas. */
export type Alcance = { desde: string; ate?: string | null; filial?: string | null };

/** Meses fechados que algum dos períodos alcança, em ordem. */
export function mesesAlcancados(fechados: MesFechado[], alcances: Alcance[]) {
  const mes = (data: string) => data.slice(0, 7);
  const alcanca = (f: MesFechado) => alcances.some((a) => (!a.filial || a.filial === f.branch_id) && mes(f.competencia) >= mes(a.desde) && (!a.ate || mes(f.competencia) <= mes(a.ate)));
  return [...new Set(fechados.filter(alcanca).map((f) => f.competencia))].sort();
}

const lista = new Intl.ListFormat("pt-BR", { type: "conjunction" });
const MAX_MESES = 4;

/** "10/2026 e 11/2026"; com muitos meses, os mais recentes e quantos faltam. */
function mesesPorExtenso(competencias: string[]) {
  const nomes = [...competencias].sort().reverse().map((c) => `${c.slice(5, 7)}/${c.slice(0, 4)}`);
  return lista.format(nomes.length > MAX_MESES ? [...nomes.slice(0, MAX_MESES), `mais ${nomes.length - MAX_MESES}`] : nomes);
}

export const efeitoNoMesFechado = (congelado: boolean) =>
  congelado
    ? "O espelho guardado no fechamento não muda; só é recalculado o de mês fechado que não tem essa cópia. O saldo lançado no banco de horas não muda."
    : "O espelho de mês fechado também é recalculado; o saldo lançado no banco de horas não muda.";

/** Aviso de que a mudança alcança mês fechado; vazio quando não alcança nenhum. */
export function avisoMesFechado(competencias: string[], congelado: boolean) {
  return competencias.length ? `Alcança mês já fechado (${mesesPorExtenso(competencias)}). ${efeitoNoMesFechado(congelado)}` : "";
}
