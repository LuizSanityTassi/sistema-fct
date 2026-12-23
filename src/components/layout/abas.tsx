"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export type ItemAba = { href: string; rotulo: React.ReactNode; ativa: boolean; icone?: React.ReactNode };

/** Abas de um módulo ou de uma ficha. Em tela estreita a barra rola para o lado e a aba aberta é trazida para a vista. */
export function Abas({ itens, rotulo = "Abas", className }: { itens: ItemAba[]; rotulo?: string; className?: string }) {
  const barra = useRef<HTMLElement>(null);
  const atual = itens.find((a) => a.ativa)?.href;
  useEffect(() => {
    const el = barra.current;
    const ativa = el?.querySelector<HTMLElement>("[aria-current=page]");
    if (el && ativa) el.scrollLeft = ativa.offsetLeft - (el.clientWidth - ativa.offsetWidth) / 2;
  }, [atual]);
  return (
    <nav ref={barra} aria-label={rotulo} className={cn("relative mb-4 flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--border)] print:hidden", className)}>
      {itens.map((a) => (
        <Link
          key={a.href}
          href={a.href}
          aria-current={a.ativa ? "page" : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-t-md border-b-2 px-2.5 py-2 text-sm whitespace-nowrap transition-colors",
            a.ativa ? "border-fct-red font-semibold text-foreground" : "border-transparent text-muted-foreground hover:border-borda-forte hover:text-foreground",
          )}
        >
          {a.icone}
          {a.rotulo}
        </Link>
      ))}
    </nav>
  );
}
