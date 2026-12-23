import type { ReactNode } from "react";
import { Status } from "@/components/layout/status";

/** A frase de "como está a operação agora", ao lado da saudação. */
export type SituacaoFaixa = { tom: "perigo" | "atencao" | "sucesso"; rotulo: string; texto?: string };

/** Abertura do painel: saudação, data e a situação da operação numa linha. */
export function BoasVindas({ data, titulo, situacao, children }: { data: string; titulo: string; situacao?: SituacaoFaixa; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-col gap-3 border-l-[3px] border-fct-red pl-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <h1 className="text-[1.375rem] leading-7 sm:text-2xl sm:leading-8">{titulo}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {data}
          {children && <> · {children}</>}
        </p>
      </div>
      {situacao && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Status tom={situacao.tom}>{situacao.rotulo}</Status>
          {situacao.texto && <span className="text-muted-foreground">{situacao.texto}</span>}
        </p>
      )}
    </header>
  );
}
