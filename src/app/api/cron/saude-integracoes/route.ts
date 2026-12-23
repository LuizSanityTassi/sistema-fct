import { mensagemDoErro } from "@/lib/data/consulta";
import { atualizarIncidentes, lerSaude } from "@/lib/data/saude-integracoes";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo, responder } from "@/lib/seguranca/cron";

// Vigia das integrações (vercel.json → crons, a cada 30 minutos no horário de trabalho): só lê o que as outras deixaram gravado e
// abre, atualiza ou encerra os incidentes. Não chama banco, Trier, Omie nem ninguém de fora.
export const maxDuration = 60;

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  try {
    const { resumo } = await comRegistro(admin, "saude-integracoes", async () => {
      // ela mesma aparece "processando" enquanto roda, o que não abre nem encerra incidente
      const integracoes = await lerSaude(admin);
      const r = await atualizarIncidentes(admin, integracoes);
      return { situacao: "ok" as const, resumo: `${integracoes.length} integrações conferidas: ${r.em_aberto} com problema (${r.abertos} novo(s), ${r.normalizados} resolvido(s)).`, registros: { processados: integracoes.length, erros: 0 } };
    });
    return responder({ ok: true, resumo });
  } catch (e) {
    return responder({ erro: mensagemDoErro(e) }, 500);
  }
}
