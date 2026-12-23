// Liga o Postgres local e deixa pronto um banco só para os testes, com todas as migrações do projeto (o mesmo modelo da homologação).
// Cada teste roda numa transação que é sempre desfeita (testes/apoio/banco.ts), então o banco não precisa ser recriado a cada vez.
import { BANCO_MODELO, copiarBanco, ligarPostgres, marcaDoBanco, prepararModelo } from "../../homologacao/banco.mjs";

/** TESTES_BANCO aponta para um banco que quem chamou já deixou pronto. */
export const BANCO_TESTES = process.env.TESTES_BANCO ?? "testes";

export default async function preparar() {
  if (process.env.TESTES_BANCO) return;
  const servidor = await ligarPostgres({ log: console.log });
  try {
    const { hash } = await prepararModelo({ log: console.log });
    if ((await marcaDoBanco(BANCO_TESTES)) !== hash) await copiarBanco(BANCO_MODELO, BANCO_TESTES, hash);
  } catch (e) {
    await servidor.parar();
    throw e;
  }
  return () => servidor.parar();
}
