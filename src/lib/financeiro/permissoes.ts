// Quem pode o quê no financeiro. Espelha as políticas de RLS de fin_* (migração 0016);
// a tela esconde botões, mas é o banco que garante. As ações usam as listas em `sessaoPara(rota, PAPEIS_…)`, que confere
// também se o módulo Financeiro está bloqueado para a pessoa.
import type { AppRole } from "@/lib/roles";

/** Lança, importa, ajusta e classifica. */
export const PAPEIS_LANCAR: readonly AppRole[] = ["admin", "financeiro", "contador"];
/** Exclui lançamento, desfaz importação, fecha o mês e mexe no orçamento e na carteira. O contador pede ao financeiro. */
export const PAPEIS_FINANCEIRO: readonly AppRole[] = ["admin", "financeiro"];
/** Trava e libera o mês contábil. */
export const PAPEIS_TRAVA: readonly AppRole[] = ["admin", "contador"];
/** Reabre mês fechado e migra o sistema anterior. */
export const SO_ADMIN: readonly AppRole[] = ["admin"];

/** Lança, edita e classifica categorias. */
export const podeLancar = (papel: AppRole) => PAPEIS_LANCAR.includes(papel);
/** Exclui lançamentos. O contador não exclui: pede ao financeiro. */
export const podeExcluirLancamento = (papel: AppRole) => PAPEIS_FINANCEIRO.includes(papel);
export const podeFecharMes = (papel: AppRole) => PAPEIS_FINANCEIRO.includes(papel);
/** Reabrir mês fechado é ato do administrador. */
export const podeReabrirMes = (papel: AppRole) => SO_ADMIN.includes(papel);
export const podeEditarCategorias = podeLancar;
