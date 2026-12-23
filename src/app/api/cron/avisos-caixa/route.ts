import { NextResponse } from "next/server";
import { avisosLigados, enviarAvisos } from "@/lib/caixa/avisos";
import { entrarRobo } from "@/lib/seguranca/cron";

// Rotina da manhã (vercel.json → crons, segunda a sábado ~7h30 de Brasília): avisa por e-mail cada gestor que tem
// quebra de caixa esperando justificativa. Só a Vercel chama: ela manda "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 120;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  if (!(await avisosLigados(admin))) return NextResponse.json({ pulado: "Avisos desligados na tela de Avisos por e-mail." }, { headers: semCache });

  try {
    const r = await enviarAvisos(admin, "automatico");
    return NextResponse.json(r, { headers: semCache });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    console.error("[cron avisos-caixa]", erro);
    return NextResponse.json({ erro }, { status: 500, headers: semCache });
  }
}
