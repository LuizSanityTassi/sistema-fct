// Área de chegada dos arquivos (bucket "entrada", migração 0237). A Vercel recusa pedido ao servidor acima de 4,5 MB, então o
// arquivo sai do navegador direto para o Storage, com um endereço assinado que só vale para aquele arquivo, e o formulário leva
// apenas a referência. A Server Action busca o arquivo na entrada, confere de novo e grava no lugar definitivo com as permissões
// de quem enviou. Ninguém lê a entrada pela API: só o servidor. O que sobra (formulário abandonado) é apagado depois de um dia.

export const BUCKET_ENTRADA = "entrada";
/** Se o envio direto não estiver disponível, o arquivo vai junto no formulário, até este tamanho somado. */
export const LIMITE_NO_FORMULARIO = 4 * 1024 * 1024;

/** Campo oculto que leva a referência do arquivo que já chegou. */
export const campoDaEntrada = (campo: string) => `${campo}__entrada`;

export type Referencia = { caminho: string; nome: string };

/** "pessoa/<id>/<arquivo>" ou "convite/<id>/<arquivo>". */
const CAMINHO = /^(pessoa|convite)\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/;

export const escreverReferencia = (r: Referencia) => JSON.stringify(r);

export function lerReferencia(valor: unknown): Referencia | null {
  if (typeof valor !== "string" || valor.length > 600) return null;
  try {
    const r: unknown = JSON.parse(valor);
    if (!r || typeof r !== "object" || !("caminho" in r) || !("nome" in r)) return null;
    if (typeof r.caminho !== "string" || typeof r.nome !== "string" || !CAMINHO.test(r.caminho)) return null;
    return { caminho: r.caminho, nome: r.nome };
  } catch {
    return null;
  }
}
