// Resposta das ações de Chamados e TI quando o banco ou o Storage não responde como devia.
import { mensagemDoErro } from "@/lib/data/consulta";

/** O motivo técnico vai para o log (`oque` = o que estava sendo feito); a pessoa lê só a frase. */
export function naoDeu(oque: string, erro: unknown, frase: string) {
  console.error(`[chamados] ${oque}:`, mensagemDoErro(erro));
  return { erro: frase };
}
