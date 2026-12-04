"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Maximize } from "lucide-react";

const fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const fmtData = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "long" });

// o relógio anda de 15 em 15 segundos (o número do "tique" só muda nessa hora: não renderiza à toa)
const TIQUE = 15_000;
const assinar = (avisar: () => void) => {
  const t = window.setInterval(avisar, TIQUE);
  return () => window.clearInterval(t);
};
const tiqueAtual = () => Math.floor(Date.now() / TIQUE);
const semTique = () => null;

/** Hora e data de Brasília, atualizando sozinhas. */
export function RelogioTv() {
  const tique = useSyncExternalStore(assinar, tiqueAtual, semTique);
  if (tique === null) return null;
  const agora = new Date();
  return (
    <div className="text-right leading-tight">
      <p className="font-heading text-[3.2vw] tabular-nums">{fmtHora.format(agora)}</p>
      <p className="text-[1.1vw] capitalize text-white/60">{fmtData.format(agora)}</p>
    </div>
  );
}

/** Põe a tela inteira (a TV fica sem barra do navegador). Some quando já está em tela cheia. */
export function TelaCheia() {
  const [cheia, setCheia] = useState(false);
  useEffect(() => {
    const mudou = () => setCheia(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", mudou);
    return () => document.removeEventListener("fullscreenchange", mudou);
  }, []);
  if (cheia) return null;
  return (
    <button
      type="button"
      onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}
      className="inline-flex items-center gap-1.5 rounded-md border border-white/20 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10"
    >
      <Maximize className="size-3.5" aria-hidden />
      Tela cheia
    </button>
  );
}
