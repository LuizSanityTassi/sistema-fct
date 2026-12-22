import { NextResponse } from "next/server";
import { importarDiaBunker } from "@/lib/crm/bunker-api";
import { chaveBunkerServico } from "@/lib/integracoes/segredos";
import { entrarRobo } from "@/lib/seguranca/cron";
import { diasAtras } from "@/lib/validacao/datas";

// Rotina da manhã (vercel.json → crons, todo dia ~7h de Brasília): busca na API do Bunker o CRM de ontem e de anteontem
// (o de anteontem de novo porque venda lançada tarde no Bunker entra no dia certo) e grava como o envio do CSV.
// Só a Vercel chama: ela manda "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  const chave = await chaveBunkerServico(admin);
  if (!chave) return NextResponse.json({ pulado: "Chave do Bunker não cadastrada em Configurações → Integrações." }, { headers: semCache });

  const resultados = [];
  for (const dia of [diasAtras(2), diasAtras(1)]) {
    const r = await importarDiaBunker(admin, chave, dia, "Robô do Bunker");
    if (!r.ok) console.error("[cron crm-bunker]", r.mensagem);
    resultados.push(r);
  }
  return NextResponse.json({ resultados }, { status: resultados.some((r) => r.ok) ? 200 : 500, headers: semCache });
}
