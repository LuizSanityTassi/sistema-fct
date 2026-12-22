// Consulta que falhou não é consulta vazia. Estes dois auxiliares existem para a diferença não se perder no caminho até a tela.

type Erro = { message: string; code?: string };

/** Contagem que guarda se deu certo: `falhou` diz que o número não é confiável (e nunca deve aparecer como zero). */
export type Contagem = { falhou: false; total: number } | { falhou: true; total: null; motivo: string };

export const contagemOk = (total: number): Contagem => ({ falhou: false, total });
export const contagemFalhou = (erro: unknown): Contagem => ({ falhou: true, total: null, motivo: mensagemDoErro(erro) });

export function mensagemDoErro(erro: unknown) {
  if (erro instanceof Error) return erro.message;
  if (erro && typeof erro === "object" && "message" in erro && typeof erro.message === "string") return erro.message;
  return String(erro ?? "erro desconhecido");
}

/**
 * Lê todas as linhas de uma consulta, de 1.000 em 1.000 (o Supabase corta a resposta nesse tamanho, mesmo com um limit maior).
 * A consulta precisa vir ordenada por uma chave que não se repete; sem isso, uma página pode repetir linha da outra.
 * Erro em qualquer página interrompe tudo. Passar de `maximo` também é erro: melhor avisar do que somar pela metade.
 */
export async function lerTudo<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: Erro | null }>, maximo = 100_000): Promise<T[]> {
  const PAGINA = 1000;
  const out: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1);
    if (error) throw new Error(error.message, { cause: error });
    const linhas = data ?? [];
    for (const l of linhas) out.push(l);
    if (linhas.length < PAGINA) return out;
    if (out.length >= maximo) throw new Error(`A consulta passou de ${maximo.toLocaleString("pt-BR")} linhas. Diminua o período ou use um filtro.`);
  }
}

/** Divide uma lista em lotes: o filtro `.in()` vai na URL e uma lista longa demais é recusada. */
export function emLotes<T>(lista: readonly T[], tamanho = 150): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < lista.length; i += tamanho) out.push(lista.slice(i, i + tamanho));
  return out;
}
