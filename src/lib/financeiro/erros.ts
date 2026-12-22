import { mensagemDoErro } from "@/lib/data/consulta";

/** Motivo escrito para a pessoa ler, lançado pelas rotinas do financeiro. O que não é isto é falha técnica. */
export class Recado extends Error {}

const codigoDe = (e: unknown) => (e && typeof e === "object" && "code" in e ? e.code : undefined);

/**
 * O que mostrar quando algo deu errado. As recusas das travas do banco (mês travado ou fechado, filial fora da DRE: P0001) já vêm
 * escritas para a pessoa. Qualquer outra mensagem do banco vai só para o log, e a tela mostra `padrao`.
 */
export function recadoDe(e: unknown, onde: string, padrao: string): string {
  if (e instanceof Recado) return e.message;
  // dados() e lerTudo() guardam o erro do banco em `cause`
  const doBanco = [e, e instanceof Error ? e.cause : undefined].find((x) => codigoDe(x) === "P0001");
  if (doBanco) return mensagemDoErro(doBanco);
  console.error(`[${onde}]`, mensagemDoErro(e));
  return padrao;
}
