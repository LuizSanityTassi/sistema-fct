import { Abas } from "@/components/layout/abas";

const ABAS = [
  { href: "/escalas", rotulo: "Filiais e equipes" },
  { href: "/escalas/simulador", rotulo: "Simulador e escalas oficiais" },
] as const;

/** Abas do simulador de escala 5x2. */
export function AbasEscala({ ativa }: { ativa: (typeof ABAS)[number]["href"] | null }) {
  return <Abas itens={ABAS.map((a) => ({ href: a.href, rotulo: a.rotulo, ativa: a.href === ativa }))} />;
}
