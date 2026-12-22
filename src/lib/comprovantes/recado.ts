import { mensagemDoErro } from "@/lib/data/consulta";

/**
 * O que a pessoa lê quando o banco recusa. As regras do banco (P0001) já vêm escritas para ela; qualquer outra mensagem é técnica e
 * vai só para o log.
 */
export function recadoDoBanco(onde: string, erro: { code?: string; message: string }, frase: string) {
  if (erro.code === "P0001") return erro.message;
  console.error(`[${onde}]`, mensagemDoErro(erro));
  return frase;
}
