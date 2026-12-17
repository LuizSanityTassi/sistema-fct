/**
 * Departamentos terceirizados que a importação do Omie grava na unidade TERC (pedido de 17/12/2026). Cada um tem o
 * próprio cadastro (CNPJ e código), mas o financeiro trata todos como uma só unidade. A TRIO (Nazário) fica à parte.
 */
export const UNIDADES_NA_TERC = new Set(["ADM", "CIRLEI", "ELEGANCE", "JERIVA", "RFA"]);

/** Nas listas de escolha de unidade (lançamento e filtros) só aparece a TERC: as cinco terceirizadas somem. */
export const naSelecaoUnidade = (codigo: string) => !UNIDADES_NA_TERC.has(codigo.toUpperCase());

/** Id da unidade onde o lançamento deve cair: a TERC para as terceirizadas acima; o próprio id para as demais. */
export function unidadeDestino(codigo: string, id: string, idTerc: string | undefined): string {
  return idTerc && UNIDADES_NA_TERC.has(codigo.toUpperCase()) ? idTerc : id;
}
