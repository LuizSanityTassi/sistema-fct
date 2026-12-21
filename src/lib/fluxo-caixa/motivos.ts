// Regras do "Fatores causais" do fluxo semanal (as mesmas do script que atualizava a planilha a partir do Omie):
// dia com a pagar acima do limite da empresa mostra as categorias do Omie acima de R$ 50 mil, da maior para a menor,
// ex.: "Boletos (441k) + Aluguel (130k)".
import type { EmpresaFluxo } from "./omie-pivot";

export const LIMITE_PESADO: Record<EmpresaFluxo, number> = { VARELA: 400_000, NAZÁRIO: 300_000 };
export const MINIMO_CATEGORIA = 50_000;

/** Limite do a pagar do dia; nas duas empresas somadas, a soma dos limites. */
export const limitePesado = (empresa: EmpresaFluxo | null) => (empresa ? LIMITE_PESADO[empresa] : Object.values(LIMITE_PESADO).reduce((t, v) => t + v, 0));

export function motivoAutomatico(cats: { grupo: string; categoria: string; valor: number }[]) {
  const porNome = new Map<string, number>();
  for (const c of cats) {
    const nome = c.categoria || c.grupo || "(sem categoria)";
    porNome.set(nome, (porNome.get(nome) ?? 0) + c.valor);
  }
  const itens = [...porNome].filter(([, v]) => v >= MINIMO_CATEGORIA).sort((a, b) => b[1] - a[1]);
  if (!itens.length) return `Vários itens abaixo de ${MINIMO_CATEGORIA / 1000}k`;
  return itens.map(([nome, v]) => `${nome} (${Math.round(v / 1000).toLocaleString("pt-BR")}k)`).join(" + ");
}
