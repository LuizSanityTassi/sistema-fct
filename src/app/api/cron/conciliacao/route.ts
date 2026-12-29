import { NextResponse } from "next/server";
import { rodarConciliacaoAutomatica } from "@/lib/conciliacao/automatica";
import { registroDaRodada } from "@/lib/conciliacao/registro-rodada";
import { statusTrier } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrierServico } from "@/lib/integracoes/segredos";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo } from "@/lib/seguranca/cron";

// Conciliação automática (vercel.json → crons, de manhã e no começo da tarde, depois que os retornos do Itaú chegam):
// robô do Trier + retornos de DDA do sistema → uma conciliação por faixa de filiais. Só a Vercel chama: ela manda
// "Authorization: Bearer <CRON_SECRET>". As faixas que não couberem nesta chamada seguem em conciliacao-continua.
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  try {
    const { r } = await comRegistro(admin, "conciliacao", async () => {
      const cred = await credenciaisTrierServico(admin);
      const r = await rodarConciliacaoAutomatica(admin, cred, { userId: null });
      return { ...registroDaRodada(r, !!cred.erro || statusTrier(cred).configurado), r };
    });
    return NextResponse.json(r, { headers: semCache });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ erro }, { status: 500, headers: semCache });
  }
}
