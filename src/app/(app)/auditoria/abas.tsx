import type { AppRole } from "@/lib/roles";
import { podeAcessar } from "@/lib/nav";
import { Abas } from "@/components/layout/abas";

const ABAS = [
  { href: "/auditoria", rotulo: "Checklist" },
  { href: "/auditoria/precificacao", rotulo: "Precificação" },
  { href: "/auditoria/estoque", rotulo: "Estoque" },
  { href: "/auditoria/precos", rotulo: "Base de preços" },
] as const;

/** Abas da Auditoria de lojas (só as que a pessoa abre). */
export function AbasAuditoria({ ativa, papel, extras = [] }: { ativa: (typeof ABAS)[number]["href"]; papel: AppRole; extras?: readonly string[] }) {
  const abas = ABAS.filter((a) => podeAcessar(papel, a.href, extras));
  if (abas.length < 2) return null;
  return <Abas itens={abas.map((a) => ({ href: a.href, rotulo: a.rotulo, ativa: a.href === ativa }))} />;
}
