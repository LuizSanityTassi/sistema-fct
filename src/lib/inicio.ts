import type { AppRole } from "@/lib/roles";

/** Cartões do mês que a página inicial mostra a cada cargo, na ordem. Quem não abre a tela do cartão não o recebe. */
const INDICADORES: Partial<Record<AppRole, string[]>> = {
  admin: ["venda", "resultado", "conc-auto", "chamados"],
  diretor_geral: ["venda", "resultado", "caixa", "conc-auto"],
  diretor_comercial: ["venda", "caixa", "resultado", "chamados"],
  coordenadora_financeira: ["conc-auto", "conc-pend", "caixa", "resultado"],
  financeiro: ["conc-auto", "conc-pend", "caixa", "resultado"],
  contador: ["resultado"],
  coordenadora_rh_dp: ["admissoes", "folha", "chamados"],
  rh: ["admissoes", "folha", "chamados"],
  ti: ["chamados", "sla"],
  coordenador: ["venda", "caixa", "chamados"],
  gerente: ["venda", "caixa", "chamados"],
};

/** O cargo vem antes do papel: o TI marcado como administrador do sistema continua vendo primeiro os chamados. */
export const indicadoresDoInicio = (cargo: AppRole, papel: AppRole) => INDICADORES[cargo] ?? INDICADORES[papel] ?? ["venda", "chamados"];
