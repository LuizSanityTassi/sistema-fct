// Quais filiais entram no fechamento do ponto do mês, em que passo cada uma está e por quê.
//
// Regra (a mesma do aviso da Central, função ponto_filiais_a_fechar no banco): a filial entra quando alguém dela marcou ponto no mês.
// Filial com funcionário mas sem nenhuma marcação ainda não usa o ponto eletrônico naquele mês: aparece à parte, com o motivo, e o
// saldo dela não se mistura com o das que fecham. Nada aqui muda marcação, jornada ou saldo de ninguém.
// Módulo puro (servidor e navegador).

export type SituacaoFechamento = "fechada" | "aguardando" | "inconsistencias" | "sem_jornada" | "pronta" | "sem_marcacao" | "fora";

export type FilialNoMes = {
  /** Pessoas da filial que estavam no quadro no mês. */
  pessoas: number;
  /** Alguém dela marcou ponto no mês (marcação anulada não conta). */
  marcou: boolean;
  fechamento: "fechado" | "reaberto" | null;
  ajustesPendentes: number;
  inconsistencias: number;
  /** Quem marcou ponto e não tem jornada nem escala: o saldo dessas pessoas não é apurado. */
  marcaramSemJornada: number;
  /** Quem tem jornada ou escala e não marcou nenhum dia: cada dia previsto vira falta. */
  previstosSemMarcar: number;
};

export type Classificacao = {
  situacao: SituacaoFechamento;
  /** Entra na conta de "X de Y filiais fechadas". */
  entra: boolean;
  reaberta: boolean;
  motivo: string;
};

const pessoas = (n: number) => `${n} ${n === 1 ? "pessoa" : "pessoas"}`;

export function classificarFilial(f: FilialNoMes): Classificacao {
  const reaberta = f.fechamento === "reaberto";
  const r = (situacao: SituacaoFechamento, entra: boolean, motivo: string): Classificacao => ({ situacao, entra, reaberta, motivo: reaberta ? `Reaberta. ${motivo}` : motivo });
  if (f.fechamento === "fechado") return r("fechada", true, "Mês fechado, com o saldo no banco de horas.");
  if (!f.marcou) {
    if (!f.pessoas) return r("fora", false, "Ninguém no quadro dela neste mês.");
    return r(
      "sem_marcacao",
      false,
      f.previstosSemMarcar ? `Ninguém marcou ponto no mês, mas ${pessoas(f.previstosSemMarcar)} com jornada ou escala: os dias previstos contam como falta.` : "Ninguém marcou ponto no mês nem tem jornada ou escala.",
    );
  }
  if (f.ajustesPendentes) return r("aguardando", true, `${f.ajustesPendentes} ${f.ajustesPendentes === 1 ? "pedido de ajuste espera" : "pedidos de ajuste esperam"} decisão.`);
  if (f.inconsistencias) return r("inconsistencias", true, `${f.inconsistencias} ${f.inconsistencias === 1 ? "dia com inconsistência" : "dias com inconsistência"} a conferir.`);
  if (f.marcaramSemJornada) return r("sem_jornada", true, `${pessoas(f.marcaramSemJornada)} marcou ponto sem jornada: o saldo não é apurado.`.replace(/^(\d+ pessoas) marcou/, "$1 marcaram"));
  return r("pronta", true, "Sem ajuste pendente e sem inconsistência.");
}

export const ROTULO_SITUACAO_FECHAMENTO: Record<SituacaoFechamento, { rotulo: string; tom: "info" | "atencao" | "alerta" | "sucesso" | "neutro" }> = {
  aguardando: { rotulo: "Aguardando aprovação", tom: "atencao" },
  inconsistencias: { rotulo: "Com inconsistências", tom: "alerta" },
  sem_jornada: { rotulo: "Marcou sem jornada", tom: "atencao" },
  pronta: { rotulo: "Pronta para fechar", tom: "sucesso" },
  fechada: { rotulo: "Fechada", tom: "info" },
  sem_marcacao: { rotulo: "Sem marcação no mês", tom: "neutro" },
  fora: { rotulo: "Fora da competência", tom: "neutro" },
};

/** Os recortes da tela: o número do botão e as linhas que ele deixa na tabela saem do mesmo teste. */
export const RECORTES = {
  entram: { rotulo: "Entram no fechamento", testa: (c: Classificacao) => c.entra },
  a_fechar: { rotulo: "A fechar", testa: (c: Classificacao) => c.entra && c.situacao !== "fechada" },
  aguardando: { rotulo: "Aguardando aprovação", testa: (c: Classificacao, f: FilialNoMes) => c.entra && f.ajustesPendentes > 0 },
  inconsistencias: { rotulo: "Com inconsistências", testa: (c: Classificacao, f: FilialNoMes) => c.entra && f.inconsistencias > 0 },
  sem_jornada: { rotulo: "Marcaram sem jornada", testa: (c: Classificacao, f: FilialNoMes) => c.entra && f.marcaramSemJornada > 0 },
  prontas: { rotulo: "Prontas para fechar", testa: (c: Classificacao) => c.situacao === "pronta" },
  fechadas: { rotulo: "Fechadas", testa: (c: Classificacao) => c.situacao === "fechada" },
  reabertas: { rotulo: "Reabertas", testa: (c: Classificacao) => c.reaberta },
  sem_marcacao: { rotulo: "Sem marcação no mês", testa: (c: Classificacao) => c.situacao === "sem_marcacao" },
  fora: { rotulo: "Fora da competência", testa: (c: Classificacao) => c.situacao === "fora" },
  todas: { rotulo: "Cadastradas", testa: () => true },
} satisfies Record<string, { rotulo: string; testa: (c: Classificacao, f: FilialNoMes) => boolean }>;

export type Recorte = keyof typeof RECORTES;
export const ehRecorte = (v: unknown): v is Recorte => typeof v === "string" && Object.hasOwn(RECORTES, v);
