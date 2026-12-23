import { Esqueleto } from "@/components/ui/skeleton";

/** Enquanto a central carrega: o desenho dela em cinza (título, resumo por prioridade, filtros e lista). */
export default function CarregandoPendencias() {
  return (
    <div role="status" aria-live="polite" aria-label="Carregando as pendências">
      <span className="sr-only">Carregando…</span>
      <div className="mb-6 space-y-2.5">
        <Esqueleto className="h-3 w-16" />
        <Esqueleto className="h-8 w-72 max-w-full" />
        <Esqueleto className="h-4 w-[36rem] max-w-full" />
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Esqueleto key={i} className="h-28" />
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {[0, 1, 2].map((i) => (
          <Esqueleto key={i} className="h-8 w-36 rounded-full" />
        ))}
      </div>
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <Esqueleto key={i} className="h-20 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
