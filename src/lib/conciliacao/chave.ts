// A chave de uma conta na conciliação (puro: serve à tela e ao servidor). Quem monta é Omie.chave, em omie.js.
//   boleto             DDA<código do boleto>|<filial>                      o código sai do código de barras
//   título sem boleto  TR<filial>-<documento>~<fornecedor>|<filial>
// Até 22/12/2026 a chave do título não tinha o fornecedor. As antigas continuam no banco e são reconhecidas aqui.

export const ehBoleto = (chave: string) => chave.startsWith("DDA");

/** O código da conta na Omie (código de integração): sem a filial e sem o fornecedor. */
export const codigoDaConta = (chave: string) => chave.split("|")[0].split("~")[0];

/** Como era a chave do título antes de levar o fornecedor (boleto não muda). */
export const chaveSemFornecedor = (chave: string) => chave.replace(/~[^|]*(?=\|)/, "");

/** Boleto é um só, qualquer que seja a filial na chave; título sem boleto é a própria chave. */
export const contaDaChave = (chave: string) => (ehBoleto(chave) ? codigoDaConta(chave) : chave);
