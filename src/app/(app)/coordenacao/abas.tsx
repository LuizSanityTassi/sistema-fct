import type { AppRole } from "@/lib/roles";
import { podeAcessar } from "@/lib/nav";
import { Abas } from "@/components/layout/abas";

const ABAS = [
  { href: "/coordenacao", rotulo: "Checklists" },
  { href: "/coordenacao/ranking", rotulo: "Ranking das lojas" },
] as const;

/** Abas da Coordenação (só as que o papel abre). */
export function AbasCoordenacao({ ativa, papel }: { ativa: (typeof ABAS)[number]["href"]; papel: AppRole }) {
  const abas = ABAS.filter((a) => podeAcessar(papel, a.href));
  if (abas.length < 2) return null;
  return <Abas itens={abas.map((a) => ({ href: a.href, rotulo: a.rotulo, ativa: a.href === ativa }))} />;
}
