import { importarDiaBunker, PRAZO_BUSCA_MS, type ResultadoDiaBunker } from "@/lib/crm/bunker-api";
import { mensagemDoErro } from "@/lib/data/consulta";
import { chaveBunkerServico } from "@/lib/integracoes/segredos";
import { comRegistro, type ResultadoRodada } from "@/lib/robos/execucao";
import { entrarRobo, responder } from "@/lib/seguranca/cron";
import { diasAtras } from "@/lib/validacao/datas";

// Rotina da manhã (vercel.json → crons, todo dia ~7h de Brasília): busca na API do Bunker o CRM de ontem e de anteontem
// (o de anteontem de novo porque venda lançada tarde no Bunker entra no dia certo) e grava como o envio do CSV. Ontem vai
// primeiro: é o que ainda não está no portal, e o tempo da função pode não dar para os dois.
// Só a Vercel chama: ela manda "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 300;

type Rodada = ResultadoRodada & { dias: ResultadoDiaBunker[] };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  const prazo = Date.now() + PRAZO_BUSCA_MS;
  try {
    const r = await comRegistro(admin, "crm-bunker", async (): Promise<Rodada> => {
      const chave = await chaveBunkerServico(admin);
      if (!chave) return { situacao: "pulada", resumo: "Chave do Bunker não cadastrada em Configurações → Integrações.", motivo: "desligada", dias: [] };
      const dias = [];
      for (const dia of [diasAtras(1), diasAtras(2)]) dias.push(await importarDiaBunker(admin, chave, dia, "Robô do Bunker", prazo));
      const certo = dias.every((d) => d.ok && !d.incompleto);
      return { situacao: certo ? "ok" : dias.some((d) => d.ok) ? "parcial" : "erro", resumo: dias.map((d) => d.mensagem).join(" "), dias };
    });
    if (r.situacao === "pulada") return responder({ pulado: r.resumo });
    return responder({ resultados: r.dias }, r.situacao === "erro" ? 500 : 200);
  } catch (e) {
    return responder({ erro: mensagemDoErro(e) }, 500);
  }
}
