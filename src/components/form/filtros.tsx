import type { ComponentProps } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Barra de filtros de uma lista. Formulário GET: funciona sem JavaScript e o filtro fica no endereço (dá para salvar e mandar).
 * Os campos ficam lado a lado enquanto cabem e passam para a linha de baixo quando não cabem: nunca empurram a página para o lado.
 * `limpar`: endereço sem filtros; sem ele o botão não aparece.
 */
export function BarraFiltros({ limpar, className, children, ...props }: ComponentProps<"form"> & { limpar?: string | false | null }) {
  return (
    <form method="get" role="search" className={cn("mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3", className)} {...props}>
      {children}
      <Button type="submit" variant="outline" className="max-sm:flex-1">
        Filtrar
      </Button>
      {limpar && (
        <Button type="button" variant="ghost" nativeButton={false} render={<Link href={limpar} />}>
          Limpar
        </Button>
      )}
    </form>
  );
}

/** Campo de busca da barra: ocupa o espaço que sobra. */
export function BuscaFiltro({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <div className={cn("relative min-w-0 flex-1 basis-60", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input name="q" type="search" enterKeyHint="search" className="pl-8" {...props} />
    </div>
  );
}
