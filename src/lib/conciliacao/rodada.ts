// Como foi a última rodada da conciliação automática. Uma rodada "sem erro" pode não ter conciliado nada (o banco não mandou
// retorno) ou só uma parte (uma faixa falhou): a tela precisa dizer qual dos casos é, e não pintar tudo de verde.
import type { Tom } from "@/lib/tons";
import { diaBrasil, hojeBrasil, instanteBrasil, somarDias } from "@/lib/validacao/datas";
import type { ResultadoAutomatica } from "./automatica";

/** Faixa só concilia se chegou retorno do banco dela há no máximo isto (com arquivo velho, todo título viraria "só no Trier"). */
export const DIAS_RETORNO_RECENTE = 3;

export type SituacaoRodada = "concluida" | "em_andamento" | "parte_sem_retorno" | "incompleta" | "sem_retorno" | "nao_rodou" | "falhou";
type Rodada = Pick<ResultadoAutomatica, "erro" | "pulado" | "faixas" | "faltam">;

const de = (n: number, total: number) => `${n} de ${total} ${total === 1 ? "faixa" : "faixas"}`;

export function situacaoDaRodada(r: Rodada): { situacao: SituacaoRodada; tom: Tom; titulo: string } {
  if (r.erro) return { situacao: "falhou", tom: "perigo", titulo: "A rodada falhou: nada foi conciliado" };
  if (r.pulado) return { situacao: "nao_rodou", tom: "atencao", titulo: "Não rodou" };
  const faltam = r.faltam ?? [];
  const total = r.faixas.length + faltam.length;
  const feitas = r.faixas.filter((f) => f.id).length;
  if (faltam.length) return { situacao: "em_andamento", tom: "atencao", titulo: `Conciliou ${de(feitas, total)}; ${faltam.length === 1 ? "falta" : "faltam"} ${faltam.join(" e ")}` };
  const comErro = r.faixas.filter((f) => !f.id && f.erro).length;
  if (comErro && !feitas) return { situacao: "falhou", tom: "perigo", titulo: "Nenhuma faixa foi conciliada: deu erro" };
  if (comErro) return { situacao: "incompleta", tom: "atencao", titulo: `Incompleta: conciliou ${de(feitas, total)}; o resto deu erro` };
  if (!feitas) return { situacao: "sem_retorno", tom: "atencao", titulo: "Nada foi conciliado: não há retorno recente do banco" };
  if (feitas < total) return { situacao: "parte_sem_retorno", tom: "atencao", titulo: `Conciliou ${de(feitas, total)}; as outras estão sem retorno recente do banco` };
  return { situacao: "concluida", tom: "sucesso", titulo: "Rodada completa" };
}

/** Dia da última rodada da manhã que já devia ter terminado: 9h10, de segunda a sábado (vercel.json), com folga até as 10h. */
export function diaDaRodadaEsperada(agora: Date): string {
  let dia = hojeBrasil(agora);
  if (agora.getTime() < Date.parse(instanteBrasil(dia, "10:00"))) dia = somarDias(dia, -1);
  while (new Date(`${dia}T12:00:00Z`).getUTCDay() === 0) dia = somarDias(dia, -1);
  return dia;
}

/** A rodada da manhã não deixou resultado: o robô parou no meio (tempo esgotado) ou nem chegou a ser chamado. */
export const rodadaAtrasada = (quando: string, agora: Date) => diaBrasil(new Date(quando)) < diaDaRodadaEsperada(agora);

/** Dias inteiros desde o último retorno do banco (null: nunca chegou nenhum). */
export const diasSemRetorno = (ultimo: string | null, agora: Date) => (ultimo ? Math.floor((agora.getTime() - Date.parse(ultimo)) / 86_400_000) : null);
