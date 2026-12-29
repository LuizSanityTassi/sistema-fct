import { NextResponse } from "next/server";
import { continuarConciliacaoAutomatica, lerUltimaAutomatica, temFaixaParada } from "@/lib/conciliacao/automatica";
import { registroDaRodada } from "@/lib/conciliacao/registro-rodada";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo } from "@/lib/seguranca/cron";

// Continuação da conciliação automática (vercel.json → crons, minutos depois de cada rodada e antes do envio ao Omie): faz as faixas
// que não couberam nos 300 s da chamada anterior. Sem nada para continuar, sai sem registrar rodada.
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  try {
    if (!temFaixaParada(await lerUltimaAutomatica(admin))) return NextResponse.json({ nada: true }, { headers: semCache });
    const { r } = await comRegistro(admin, "conciliacao", async () => {
      const r = await continuarConciliacaoAutomatica(admin, { userId: null });
      return r ? { ...registroDaRodada(r, true), r } : { situacao: "pulada" as const, resumo: "Outra chamada já estava continuando a rodada.", r };
    });
    return NextResponse.json(r ?? { nada: true }, { headers: semCache });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ erro }, { status: 500, headers: semCache });
  }
}
