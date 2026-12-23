import { NextResponse } from "next/server";
import { rodarRoboDiario } from "@/lib/caixa/robo-diario";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo } from "@/lib/seguranca/cron";

// Robô diário dos caixas (vercel.json → crons, 4 rodadas de madrugada, antes do aviso de quebras das 7h30): busca
// no Trier os caixas de ontem e anteontem e os dias que ficaram faltando. Só a Vercel chama: ela manda
// "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  try {
    const { r } = await comRegistro(admin, "caixa-trier", async () => {
      const r = await rodarRoboDiario(admin, 255_000);
      if (r.pulado) return { situacao: "pulada" as const, resumo: r.pulado, motivo: r.semAcesso ? ("desligada" as const) : undefined, r };
      return {
        situacao: r.erros && !r.lidas ? ("erro" as const) : r.erros || r.faltam ? ("parcial" as const) : ("ok" as const),
        resumo: `${r.lidas} de ${r.pedidos} dias de loja lidos: ${r.caixas} caixas e ${r.quebras} diferenças.${r.faltam ? ` Faltaram ${r.faltam}.` : ""}${r.primeirosErros[0] ? ` Primeiro erro: ${r.primeirosErros[0]}` : ""}`,
        detalhes: r,
        registros: { processados: r.lidas, erros: r.erros },
        r,
      };
    });
    return NextResponse.json(r, { headers: semCache });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ erro }, { status: 500, headers: semCache });
  }
}
