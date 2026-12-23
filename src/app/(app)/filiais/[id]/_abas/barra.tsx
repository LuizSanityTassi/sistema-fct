"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";

/** As abas da ficha. Em tela estreita a barra rola para o lado: a aba aberta é trazida para a vista. */
export function BarraAbas({ abas, atual }: { abas: { chave: string; rotulo: string; href: string }[]; atual: string }) {
  const barra = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = barra.current;
    const ativa = el?.querySelector<HTMLElement>("[aria-current=page]");
    if (el && ativa) el.scrollLeft = ativa.offsetLeft - (el.clientWidth - ativa.offsetWidth) / 2;
  }, [atual]);
  return (
    <nav ref={barra} aria-label="Seções da unidade" className="relative mb-4 flex overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--border)]">
      {abas.map((a) => (
        <Link
          key={a.chave}
          href={a.href}
          aria-current={atual === a.chave ? "page" : undefined}
          className={`border-b-2 px-2.5 py-2 text-sm whitespace-nowrap ${atual === a.chave ? "border-primary font-semibold text-fct-tinta" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          {a.rotulo}
        </Link>
      ))}
    </nav>
  );
}
