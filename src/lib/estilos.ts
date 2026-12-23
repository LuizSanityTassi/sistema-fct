import { cn } from "@/lib/utils";

/** Filtro de um clique (situação, regional, ordem). O preto cheio fica só para a ação principal da tela. */
export function chip(ativo: boolean, className?: string) {
  return cn(
    "rounded-lg border px-3 py-1 text-sm transition-colors",
    ativo ? "border-fct-tinta/30 bg-fct-tinta/8 font-medium text-foreground" : "bg-card text-muted-foreground hover:border-borda-forte hover:text-foreground",
    className,
  );
}

/** Opção de um grupo em que só uma vale por vez (Mensal | Diária), dentro de uma moldura. */
export function segmento(ativo: boolean, className?: string) {
  return cn("rounded-md px-3 py-1 transition-colors", ativo ? "bg-fct-tinta/8 font-medium text-foreground" : "text-muted-foreground hover:text-foreground", className);
}
