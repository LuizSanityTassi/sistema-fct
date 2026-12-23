import { NextResponse } from "next/server";
import { avisosLigados, enviarAvisos } from "@/lib/caixa/avisos";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo } from "@/lib/seguranca/cron";

// Rotina da manhã (vercel.json → crons, segunda a sábado ~7h30 de Brasília): avisa por e-mail cada gestor que tem
// quebra de caixa esperando justificativa. Só a Vercel chama: ela manda "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 120;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  try {
    const { corpo } = await comRegistro(admin, "avisos-caixa", async () => {
      const pulado = "Avisos desligados na tela de Avisos por e-mail.";
      if (!(await avisosLigados(admin))) return { situacao: "pulada" as const, resumo: pulado, motivo: "desligada" as const, corpo: { pulado } };
      const r = await enviarAvisos(admin, "automatico");
      const falhas = r.falhas.length;
      return {
        situacao: falhas ? (r.enviados ? ("parcial" as const) : ("erro" as const)) : ("ok" as const),
        // sem o nome de quem recebe: o registro não guarda dado de pessoa
        resumo: `${r.enviados} e-mail(s) enviado(s), ${r.jaAvisados} já avisado(s) hoje${falhas ? ` e ${falhas} com falha: ${r.falhas[0].erro}` : ""}.`,
        registros: { processados: r.enviados, erros: falhas },
        corpo: r,
      };
    });
    return NextResponse.json(corpo, { headers: semCache });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ erro }, { status: 500, headers: semCache });
  }
}
