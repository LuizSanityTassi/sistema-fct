import Link from "next/link";
import type { AppRole } from "@/lib/roles";
import { podeAcessar } from "@/lib/nav";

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
  return (
    <nav aria-label="Abas" className="mb-4 flex flex-wrap gap-2 print:hidden">
      {abas.map((a) => (
        <Link
          key={a.href}
          href={`${a.href}${qs}`}
          aria-current={a.href === ativa ? "page" : undefined}
          className={`rounded-full border px-3 py-1 text-sm ${a.href === ativa ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40"}`}
        >
          {a.rotulo}
        </Link>
      ))}
    </nav>
  );
}
