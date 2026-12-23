import { achados, naoConferidos } from "@/lib/conferencia/regras";
import { mensagemDoErro, dados } from "@/lib/data/consulta";
import { ultimaConferencia } from "@/lib/data/conferencia";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo, responder } from "@/lib/seguranca/cron";

// Conferência dos dados (vercel.json → crons, todo dia às 7h15): o banco compara os números entre os módulos e guarda o que achou.
// Não corrige nada e não chama ninguém de fora.
export const maxDuration = 60;

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  try {
    const { resumo } = await comRegistro(admin, "conferencia-dados", async () => {
      await dados(admin.rpc("conferencia_dados_rodar"));
      const itens = (await ultimaConferencia(admin))?.itens ?? [];
      const [comAchado, falhou] = [achados(itens).length, naoConferidos(itens).length];
      return {
        situacao: falhou ? ("parcial" as const) : ("ok" as const),
        resumo: `${itens.length} conferências: ${comAchado} com algo para ver${falhou ? ` e ${falhou} que não deu para fazer` : ""}.`,
        registros: { processados: itens.length - falhou, erros: falhou },
      };
    });
    return responder({ ok: true, resumo });
  } catch (e) {
    return responder({ erro: mensagemDoErro(e) }, 500);
  }
}
