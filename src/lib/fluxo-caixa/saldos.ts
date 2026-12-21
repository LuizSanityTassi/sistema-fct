/** Contas cujo saldo se lança por dia (campo em fin_fluxo_diario). */
const SALDOS_BASE = [
  ["saldo_omiecash", "OmieCash"],
  ["saldo_sicredi", "Sicredi"],
  ["saldo_itau", "Itaú"],
  ["saldo_santander", "Santander"],
] as const;

/** Contas a mais que só a NAZÁRIO tem. */
const SALDOS_NAZARIO = [
  ["saldo_acresol", "Acresol"],
  ["saldo_bb", "Banco do Brasil"],
] as const;

/** Lista de contas de uma empresa (a NAZÁRIO tem também Acresol e Banco do Brasil). */
export function saldosDaEmpresa(empresa: string): readonly (readonly [string, string])[] {
  return empresa === "NAZÁRIO" ? [...SALDOS_BASE, ...SALDOS_NAZARIO] : SALDOS_BASE;
}
