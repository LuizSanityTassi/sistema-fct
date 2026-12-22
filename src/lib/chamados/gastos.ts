// Gastos do reparo nos chamados de manutenção.

export const SECOES_GASTO = [
  { valor: "compra_material", rotulo: "Compra de material" },
  { valor: "terceirizado", rotulo: "Terceirizado" },
  { valor: "troca_equipamento", rotulo: "Troca de equipamento" },
] as const;

export type SecaoGasto = (typeof SECOES_GASTO)[number]["valor"];

export const SECAO_GASTO_LABEL: Record<SecaoGasto, string> = {
  compra_material: "Compra de material",
  terceirizado: "Terceirizado",
  troca_equipamento: "Troca de equipamento",
};

/** Só admin, Manutenção e o subcargo Equipe de manutenção veem e lançam gastos (igual à regra do banco). */
export function podeVerGastos(sessao: { papel: string; equipeManutencao: boolean }) {
  return sessao.papel === "admin" || sessao.papel === "manutencao" || sessao.equipeManutencao;
}

/** Só o subcargo Equipe de manutenção aprova gasto (nem admin nem o papel Manutenção sem o subcargo). Igual à regra do banco. */
export function podeAprovarGastos(sessao: { equipeManutencao: boolean }) {
  return sessao.equipeManutencao;
}

/** Excluir gasto segue a mesma regra de aprovar: só o subcargo Equipe de manutenção. Igual à regra do banco (0214). */
export function podeExcluirGastos(sessao: { equipeManutencao: boolean }) {
  return sessao.equipeManutencao;
}

/** Trecho da resposta de editarGasto que avisa que a aprovação caiu; o diálogo de edição o usa para não fechar sem mostrar. */
export const AVISO_APROVACAO_RETIRADA = "A aprovação foi retirada e ele voltou a aguardar aprovação.";

export function ehSecaoGasto(v: unknown): v is SecaoGasto {
  return typeof v === "string" && Object.hasOwn(SECAO_GASTO_LABEL, v);
}

/**
 * Regra única dos totais (painel, Gastos e chamado): só soma gasto aprovado de chamado que não foi cancelado.
 * Pedido do dono em 22/12/2026.
 */
export function situacaoGasto(g: { aprovado_em: string | null }, statusChamado: string | null | undefined): SituacaoGasto {
  if (statusChamado === "cancelado") return "cancelados";
  return g.aprovado_em ? "aprovados" : "pendentes";
}

/** Abas da tela de gastos. Só "aprovados" entra nos totais. */
export type SituacaoGasto = "aprovados" | "pendentes" | "cancelados";

/** Primeira data aceita num gasto (barra ano digitado errado, como 0026). A última é hoje. */
export const DATA_MINIMA_GASTO = "2020-01-01";

/** "1.234,56", "1234,56", "1234.56" ou "1.500" (milhar) → número; vazio ou inválido → null. */
export function paraNumeroBR(texto: string | undefined | null): number | null {
  if (!texto) return null;
  let t = texto.replace(/[R$\s]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Mês corrente (fuso de Brasília) no formato AAAA-MM. */
export function mesAtual() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date());
}

export function dataHoje() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/** Primeiro dia do mês e primeiro dia do mês seguinte, de "AAAA-MM". */
export function limitesDoMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const prox = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
  return { de: `${mes}-01`, ate: `${prox}-01` };
}
