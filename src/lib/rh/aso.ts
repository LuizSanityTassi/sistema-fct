// Situação do ASO (exame ocupacional) de cada funcionário. O cartão, a lista, os relatórios, as fichas, o painel e a central de
// pendências usam esta conta: o número de um cartão é sempre o tamanho da lista que ele abre. Módulo puro.
//
// Regra: vale o ASO com a validade mais longa (a que os relatórios e a ficha da filial já seguiam). Sem nenhuma validade
// preenchida, vale o exame mais recente, como "sem validade informada": não dá para dizer se está em dia.
import type { Tom } from "@/lib/tons";
import { diasEntre, hojeBrasil } from "@/lib/validacao/datas";

/** A partir de quantos dias antes do vencimento o sistema avisa. */
export const DIAS_AVISO_ASO = 30;

export type SituacaoAso = "vencido" | "sem_aso" | "vencendo" | "sem_validade" | "valido";

/** Do que mais pede ação para o que está em dia. */
export const ORDEM_ASO: SituacaoAso[] = ["vencido", "sem_aso", "vencendo", "sem_validade", "valido"];

/** `filtro` é o valor em /rh/aso?situacao=… */
export const SITUACAO_ASO: Record<SituacaoAso, { rotulo: string; filtro: string; tom: Tom }> = {
  vencido: { rotulo: "ASO vencido", filtro: "vencidos", tom: "perigo" },
  sem_aso: { rotulo: "Sem ASO registrado", filtro: "sem_aso", tom: "alerta" },
  vencendo: { rotulo: `Vence em até ${DIAS_AVISO_ASO} dias`, filtro: "proximos", tom: "atencao" },
  sem_validade: { rotulo: "Sem validade informada", filtro: "sem_validade", tom: "neutro" },
  valido: { rotulo: "ASO válido", filtro: "validos", tom: "sucesso" },
};

export const linkAso = (s: SituacaoAso) => `/rh/aso?situacao=${SITUACAO_ASO[s].filtro}`;
export const lerSituacaoAso = (filtro: string): SituacaoAso | "todos" => ORDEM_ASO.find((s) => SITUACAO_ASO[s].filtro === filtro) ?? "todos";

/** Situação de um exame pela data de validade. */
export function situacaoAso(validade: string | null | undefined, hoje = hojeBrasil()): { codigo: Exclude<SituacaoAso, "sem_aso">; rotulo: string; dias: number | null } {
  if (!validade) return { codigo: "sem_validade", rotulo: "Sem validade", dias: null };
  const dias = diasEntre(hoje, validade.slice(0, 10));
  const d = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;
  if (dias < 0) return { codigo: "vencido", rotulo: `Vencido há ${d(-dias)}`, dias };
  if (dias === 0) return { codigo: "vencendo", rotulo: "Vence hoje", dias };
  if (dias <= DIAS_AVISO_ASO) return { codigo: "vencendo", rotulo: `Vence em ${d(dias)}`, dias };
  return { codigo: "valido", rotulo: "Válido", dias };
}

export type ExameAso = { data_realizacao: string | null; data_validade: string | null; created_at?: string };

const chave = (a: ExameAso) => `${a.data_validade ?? "0000-00-00"}|${a.data_realizacao ?? "0000-00-00"}|${a.created_at ?? ""}`;

/** O exame que define a situação do funcionário. */
export function asoQueVale<A extends ExameAso>(exames: readonly A[]): A | null {
  let escolhido: A | null = null;
  for (const a of exames) if (!escolhido || chave(a) > chave(escolhido)) escolhido = a;
  return escolhido;
}

/** Situação do funcionário, a partir de todos os exames ativos dele. */
export function asoDoFuncionario<A extends ExameAso>(exames: readonly A[], hoje = hojeBrasil()): { codigo: SituacaoAso; rotulo: string; dias: number | null; exame: A | null } {
  const exame = asoQueVale(exames);
  if (!exame) return { codigo: "sem_aso", rotulo: "Sem ASO", dias: null, exame: null };
  return { ...situacaoAso(exame.data_validade, hoje), exame };
}
