// Leitura de parâmetros da URL (searchParams): o que não confere com a lista permitida é ignorado, nunca repassado ao banco.

export type Parametros = Record<string, string | string[] | undefined>;

/** Texto do parâmetro, sem espaços nas pontas; repetido (?q=a&q=b) ou ausente vira "". */
export function textoDe(sp: Parametros, nome: string) {
  const v = sp[nome];
  return typeof v === "string" ? v.trim() : "";
}

/**
 * Chave de um mapa de rótulos. Não usa `v in mapa`: esse operador também aceita "toString" e "constructor", que chegavam ao
 * banco como se fossem um filtro.
 */
export function ehChaveDe<M extends object>(mapa: M, v: unknown): v is Extract<keyof M, string> {
  return typeof v === "string" && Object.hasOwn(mapa, v);
}

export function ehUmDe<const L extends readonly string[]>(lista: L, v: unknown): v is L[number] {
  return typeof v === "string" && (lista as readonly string[]).includes(v);
}

/** Página pedida (1, 2, 3...); o que não for número inteiro positivo vira 1. */
export function lerPagina(v: unknown) {
  const n = typeof v === "string" && /^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : 1;
  return n > 0 ? n : 1;
}

/**
 * Texto da busca pronto para entrar em `.ilike("coluna", `%${termo}%`)` ou dentro de `.or("a.ilike.%…%,b.ilike.%…%")`:
 * tira o que o PostgREST e o LIKE leem como comando (vírgula, parênteses, aspas, ponto, dois-pontos, %, _, * e barra).
 */
export function termoDeBusca(q: string | null | undefined, maximo = 80) {
  return (q ?? "")
    .replace(/[%_*,().:"'\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximo);
}
