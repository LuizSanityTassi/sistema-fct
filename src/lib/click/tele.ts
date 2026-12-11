// O televendas no Click (pedido do Luiz em 10/12/2026): a venda dos vendedores da equipe do tele sai da loja onde foi
// lançada e entra na central da cidade dele, como nas Vendas. O Click só tem a loja como número (1, 2, …, 422); a central
// ganha um número só do portal. O painel "CMV e MB" dá a venda por vendedor só pelo nome, então o nome é comparado sem
// acento, sem pontuação e sem letra dobrada ("PRISCILA" no cadastro = "PRISCILLA" no Click).

/** Número da central do tele na tela do Click (o Click não tem essas lojas). */
export const CENTRAIS_TELE_CLICK: Record<string, number> = { "TLV-CRICIUMA": 901, "TLV-LAGES": 902, "TLV-CONCORDIA": 903 };

/** A partir de quando o tele sai da loja (o mesmo início da separação nas Vendas). */
export const INICIO_TELE_CLICK = "2026-09-01";

export const ehCentralTeleClick = (filial: number | null | undefined) => filial !== null && filial !== undefined && Object.values(CENTRAIS_TELE_CLICK).includes(filial);

/** Nome para comparar o cadastro do tele com o vendedor do Click. */
export function chaveNomeClick(nome: unknown): string {
  return String(nome ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]+/g, " ")
    .replace(/([A-Z])\1+/g, "$1")
    .trim()
    .replace(/\s+/g, " ");
}
