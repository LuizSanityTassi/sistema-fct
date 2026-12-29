// Como a rodada da conciliação automática fica registrada na saúde dos robôs (cron conciliacao e conciliacao-continua).
import type { ResultadoRodada } from "@/lib/robos/execucao";
import type { ResultadoAutomatica } from "./automatica";
import { situacaoDaRodada } from "./rodada";

/** Rodada sem retorno do banco não é "deu certo": fica como parcial, aguardando o arquivo. */
export function registroDaRodada(r: ResultadoAutomatica, trierLigado: boolean): ResultadoRodada {
  const s = situacaoDaRodada(r);
  const porFaixa = r.faixas.map((f) => `${f.faixa}: ${f.erro ?? f.semDados ?? "conciliada"}`).join(" · ");
  const base = { resumo: [r.erro ?? r.pulado ?? s.titulo, porFaixa].filter(Boolean).join(". "), registros: { processados: r.faixas.filter((f) => f.id).length, erros: r.faixas.filter((f) => f.erro).length } };
  if (r.pulado) return !trierLigado ? { ...base, situacao: "pulada", motivo: "desligada" } : r.dda ? { ...base, situacao: "pulada" } : { ...base, situacao: "parcial", motivo: "aguardando" };
  if (s.situacao === "falhou") return { ...base, situacao: "erro" };
  if (s.situacao === "concluida") return { ...base, situacao: "ok" };
  return { ...base, situacao: "parcial", motivo: s.situacao === "incompleta" || s.situacao === "em_andamento" ? undefined : "aguardando" };
}
