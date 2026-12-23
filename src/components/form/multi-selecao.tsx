"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type Opcao = { valor: string; rotulo: string };

type Props = {
  /** Nome do campo no formulário GET: cada opção marcada vai como um parâmetro repetido. */
  name: string;
  /** Texto quando nada está marcado (ex.: "Toda unidade"). */
  vazio: string;
  /** Texto no plural para várias marcadas (ex.: "unidades"). */
  plural: string;
  opcoes: Opcao[];
  defaultValue?: string[];
  className?: string;
  "aria-label"?: string;
};

/**
 * Lista de seleção múltipla para filtros em formulário GET.
 * Funciona sem JavaScript (os checkboxes seguem no formulário mesmo fechados);
 * o JS só atualiza o texto do botão e fecha ao clicar fora.
 * Quando o filtro muda por outro caminho ("Limpar", um cartão), a lista recomeça com as marcas novas.
 */
export function MultiSelecao(props: Props) {
  return <Lista key={JSON.stringify(props.defaultValue ?? [])} {...props} />;
}

function Lista({ name, vazio, plural, opcoes, defaultValue = [], className, "aria-label": ariaLabel }: Props) {
  const [marcados, setMarcados] = useState<string[]>(defaultValue);
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const fechar = (e: Event) => {
      const el = ref.current;
      if (el?.open && e.target instanceof Node && !el.contains(e.target)) el.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.open) ref.current.open = false;
    };
    document.addEventListener("pointerdown", fechar);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fechar);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  const texto =
    marcados.length === 0
      ? vazio
      : marcados.length === 1
        ? (opcoes.find((o) => o.valor === marcados[0])?.rotulo ?? vazio)
        : `${marcados.length} ${plural}`;

  return (
    <details ref={ref} className={cn("relative", className)}>
      <summary
        aria-label={ariaLabel}
        className="flex h-9 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-input bg-transparent py-1 pr-2.5 pl-2.5 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden"
      >
        <span className="truncate">{texto}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </summary>
      <div className="absolute z-30 mt-1 max-h-72 w-max min-w-full max-w-xs overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
        {marcados.length > 0 && (
          <button type="button" onClick={() => setMarcados([])} className="w-full rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground underline hover:bg-muted">
            Limpar seleção
          </button>
        )}
        {opcoes.map((o) => {
          const ligado = marcados.includes(o.valor);
          return (
            <label key={o.valor} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
              <input
                type="checkbox"
                name={name}
                value={o.valor}
                checked={ligado}
                onChange={() => setMarcados((atual) => (ligado ? atual.filter((v) => v !== o.valor) : [...atual, o.valor]))}
                className="size-4 shrink-0 accent-[var(--primary)]"
              />
              <span>{o.rotulo}</span>
            </label>
          );
        })}
      </div>
    </details>
  );
}
