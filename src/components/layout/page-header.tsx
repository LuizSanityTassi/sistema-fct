import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type PageHeaderProps = {
  titulo: string;
  descricao?: string;
  /** Linha pequena acima do título, só com o que o caminho no alto da tela não diz (número, unidade, data). */
  eyebrow?: string;
  /** Botões/ações alinhados à direita. */
  acoes?: ReactNode;
  className?: string;
};

export function PageHeader({ titulo, descricao, eyebrow, acoes, className }: PageHeaderProps) {
  return (
    <div className={cn("mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-medium text-muted-foreground">{eyebrow}</p>}
        <h1 className="text-[1.375rem] leading-7 text-balance text-foreground sm:text-2xl sm:leading-8">{titulo}</h1>
        {descricao && <p className="mt-1 max-w-3xl text-sm text-pretty text-muted-foreground">{descricao}</p>}
      </div>
      {acoes && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2 sm:max-w-[70%] sm:justify-end">{acoes}</div>}
    </div>
  );
}
