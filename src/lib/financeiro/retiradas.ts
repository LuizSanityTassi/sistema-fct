// Retiradas de caixa: em que dia o dinheiro pode ser depositado. Módulo puro.
import { somarDias } from "@/lib/validacao/datas";

/** Primeiro dia de banco aberto depois deste: pula sábado, domingo e os feriados nacionais do cadastro do ponto. */
export function proximoDiaUtil(dia: string, feriados: readonly string[]): string {
  let d = somarDias(dia, 1);
  for (;;) {
    const semana = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6 && !feriados.includes(d)) return d;
    d = somarDias(d, 1);
  }
}
