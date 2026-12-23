import type { AppRole } from "@/lib/roles";
import { podeAcessar } from "@/lib/nav";
import { Abas } from "@/components/layout/abas";

// Telas do ponto que viraram abas de uma tela só no menu (pedido do Luiz, 02/12/2026): os endereços continuam os mesmos.
const GRUPOS = {
  equipe: [
    { href: "/ponto", rotulo: "Painel" },
    { href: "/ponto/equipe", rotulo: "Equipe e jornadas" },
  ],
  escalas: [
    { href: "/ponto/escalas", rotulo: "Escalas" },
    { href: "/ponto/jornadas", rotulo: "Modelos de jornada" },
  ],
  fechamento: [
    { href: "/ponto/fechamento", rotulo: "Fechamento" },
    { href: "/ponto/relatorios", rotulo: "Relatórios" },
    { href: "/ponto/auditoria", rotulo: "Auditoria" },
  ],
} as const;

type Grupo = keyof typeof GRUPOS;

/** Abas de uma tela do ponto (só as que a pessoa abre). Leva junto a filial e o mês escolhidos. */
export function AbasPonto({
  grupo,
  ativa,
  papel,
  extras = [],
  sp = {},
}: {
  grupo: Grupo;
  ativa: string;
  papel: AppRole;
  extras?: readonly string[];
  sp?: Record<string, string | string[] | undefined>;
}) {
  const abas = GRUPOS[grupo].filter((a) => podeAcessar(papel, a.href, extras));
  if (abas.length < 2) return null;
  const manter = new URLSearchParams();
  for (const k of ["filial", "mes"]) {
    const v = sp[k];
    if (typeof v === "string" && v) manter.set(k, v);
  }
  const qs = manter.size ? `?${manter.toString()}` : "";
  return <Abas itens={abas.map((a) => ({ href: `${a.href}${qs}`, rotulo: a.rotulo, ativa: a.href === ativa }))} />;
}
