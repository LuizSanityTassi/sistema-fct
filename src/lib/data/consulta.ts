// Consulta que falhou não é consulta vazia. Estes dois auxiliares existem para a diferença não se perder no caminho até a tela.

type Erro = { message: string; code?: string };

/** Código do PostgREST para função que o banco não tem: o código foi publicado antes da migração que a cria. */
export const FUNCAO_NAO_EXISTE = "PGRST202";

/** Contagem que guarda se deu certo: `falhou` diz que o número não é confiável (e nunca deve aparecer como zero). */
export type Contagem = { falhou: false; total: number } | { falhou: true; total: null; motivo: string };

export const contagemOk = (total: number): Contagem => ({ falhou: false, total });
export const contagemFalhou = (erro: unknown): Contagem => ({ falhou: true, total: null, motivo: mensagemDoErro(erro) });

export function mensagemDoErro(erro: unknown) {
  if (erro instanceof Error) return erro.message;
  if (erro && typeof erro === "object" && "message" in erro && typeof erro.message === "string") return erro.message;
  return String(erro ?? "erro desconhecido");
}

/** O tipo dos dados quando a consulta dá certo (só maybeSingle pode ser null). */
type Sucesso<Q> = Q extends PromiseLike<infer R> ? (R extends { error: null; data: infer D } ? D : never) : never;

/** Os dados de uma consulta. Erro do banco vira exceção, para não ser lido como lista vazia. */
export async function dados<Q extends PromiseLike<{ data: unknown; error: Erro | null }>>(consulta: Q): Promise<Sucesso<Q>> {
  const { data, error } = await consulta;
  if (error) throw new Error(error.message || "A consulta falhou", { cause: error });
  return data as Sucesso<Q>;
}

/**
 * Para telas que juntam várias leituras independentes: a que falhar volta null e fica anotada em `falhas` pelo nome que a pessoa
 * conhece. A tela mostra "—" nesse bloco e avisa o que não deu para consultar (AvisoFalhas); nunca zero nem lista vazia.
 */
export function criarLeitor(tela: string) {
  const falhas: string[] = [];
  const ler = async <T>(oque: string, consulta: () => PromiseLike<T>): Promise<T | null> => {
    try {
      return await consulta();
    } catch (e) {
      if (!falhas.includes(oque)) falhas.push(oque);
      console.error(`[${tela}] ${oque}:`, mensagemDoErro(e));
      return null;
    }
  };
  return { falhas, ler };
}

/**
 * Total de uma consulta com `{ count: "exact", head: true }`. Sem número é falha, não zero: a resposta de HEAD não traz o corpo
 * do erro e, quando a tabela não existe (404), a biblioteca devolve `count` nulo com `error` também nulo.
 */
export async function contar(consulta: PromiseLike<{ count: number | null; error: Erro | null }>): Promise<number> {
  const { count, error } = await consulta;
  if (error) throw new Error(error.message || "A contagem falhou", { cause: error });
  if (count === null) throw new Error("A contagem voltou sem número");
  return count;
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

/** PostgREST: a faixa pedida começa depois da última linha. */
const FORA_DA_FAIXA = "PGRST103";

/**
 * Uma página de lista com `{ count: "exact" }`. Pedir além do fim (resolveram o último item daquela página, ou um link antigo) traz
 * a última página que existe, em vez de "nada encontrado". `pagina` é a que veio de verdade: use-a na paginação.
 */
export async function lerLista<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: Erro | null; count: number | null }>, pedida: number, tamanho: number) {
  const buscar = async (p: number) => {
    const { data, error, count } = await consulta((p - 1) * tamanho, p * tamanho - 1);
    if (error && error.code !== FORA_DA_FAIXA) throw new Error(error.message, { cause: error });
    if (!error && count === null) throw new Error("A lista voltou sem o total");
    return { linhas: data ?? [], total: count };
  };
  const paginasDe = (total: number) => Math.max(1, Math.ceil(total / tamanho));
  let pagina = pedida;
  let r = await buscar(pagina);
  if (!r.linhas.length && pagina > 1) {
    // sem o total (a resposta "fora da faixa" não traz), a primeira página conta quantas são
    const total = r.total ?? (await buscar(1)).total ?? 0;
    pagina = Math.min(pagina, paginasDe(total));
    r = await buscar(pagina);
  }
  const total = r.total ?? 0;
  return { linhas: r.linhas, total, pagina, paginas: paginasDe(total) };
}

/** Divide uma lista em lotes: o filtro `.in()` vai na URL e uma lista longa demais é recusada. */
export function emLotes<T>(lista: readonly T[], tamanho = 150): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < lista.length; i += tamanho) out.push(lista.slice(i, i + tamanho));
  return out;
}
