import { Banknote, ClipboardCheck, FileUp, HandCoins, KeyRound, LifeBuoy, ListChecks, MonitorCog, Scale, UserPlus, type LucideIcon } from "lucide-react";
import type { Sessao } from "@/lib/auth/session";
import { podeAcessar } from "@/lib/nav";
import type { Pendencia } from "@/lib/pendencias/central";
import type { AppRole } from "@/lib/roles";

type Acao = { rotulo: string; href: string; icone: LucideIcon; papeis?: AppRole[]; pendencias?: string[] };

/** Atalhos para o que cada perfil faz todo dia (só aparecem os que o papel abre), na ordem de uso; o que tem pendência
 * esperando sobe para o topo e mostra quantas. */
const ACOES: Acao[] = [
  { rotulo: "Justificar quebras", href: "/caixa", icone: Banknote, papeis: ["gerente"], pendencias: ["caixa-justificar"] },
  { rotulo: "Quebras da regional", href: "/caixa", icone: Banknote, papeis: ["coordenador"], pendencias: ["caixa-regional"] },
  { rotulo: "Lançar sangria", href: "/sangrias/nova", icone: HandCoins, papeis: ["gerente", "usuario"] },
  { rotulo: "Buscar caixas no Trier", href: "/financeiro/diferenca-caixa", icone: Banknote, pendencias: ["caixa-ontem"] },
  { rotulo: "Conferir sangrias", href: "/financeiro/sangrias", icone: ClipboardCheck, papeis: ["admin", "financeiro"], pendencias: ["sangrias-conferir"] },
  { rotulo: "Nova conciliação", href: "/conciliacao/nova", icone: Scale, papeis: ["admin", "financeiro"] },
  { rotulo: "Enviar arquivos do banco", href: "/conciliacao/arquivos", icone: FileUp, papeis: ["admin", "financeiro"] },
  { rotulo: "Lançar quebra manual", href: "/financeiro/diferenca-caixa/nova", icone: Banknote },
  { rotulo: "Lançamentos da folha", href: "/rh/lancamentos", icone: ListChecks, pendencias: ["folha-obs-anterior", "folha-obs-atual"] },
  { rotulo: "Novo funcionário", href: "/rh/funcionarios/novo", icone: UserPlus, papeis: ["admin", "rh"] },
  { rotulo: "Novo equipamento", href: "/ti/ativos/novo", icone: MonitorCog },
  { rotulo: "Pedir acesso a sistema", href: "/ti/acessos/novo", icone: KeyRound, papeis: ["gerente", "usuario", "rh", "financeiro", "contador", "coordenador", "manutencao", "compras", "marketing"] },
  { rotulo: "Abrir chamado", href: "/chamados/novo", icone: LifeBuoy },
];

/** As ações que a pessoa pode abrir, com quantas pendências esperam em cada uma. */
export function acoesDaPessoa(sessao: Pick<Sessao, "papel" | "telasExtras" | "bloqueios">, pendencias: readonly Pick<Pendencia, "id" | "quantidade">[], maximo = 6) {
  const esperando = (ids: string[] = []) => ids.reduce((s, id) => s + (pendencias.find((p) => p.id === id)?.quantidade ?? 0), 0);
  return ACOES.filter((a) => (!a.papeis || a.papeis.includes(sessao.papel)) && podeAcessar(sessao.papel, a.href, sessao.telasExtras, sessao.bloqueios))
    .map((a) => ({ ...a, esperando: esperando(a.pendencias) }))
    .sort((a, b) => Number(b.esperando > 0) - Number(a.esperando > 0))
    .slice(0, maximo);
}
