import { NextResponse } from "next/server";
import { importarDiaBunker } from "@/lib/crm/bunker-api";
import { chaveBunkerServico } from "@/lib/integracoes/segredos";
import { cronAutorizado } from "@/lib/seguranca/cron";
import { createAdminClient } from "@/lib/supabase/admin";

// Rotina da manhã (vercel.json → crons, todo dia ~7h de Brasília): busca na API do Bunker o CRM de ontem e de anteontem
// (o de anteontem de novo porque venda lançada tarde no Bunker entra no dia certo) e grava como o envio do CSV.
// Só a Vercel chama: ela manda "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };
const diaBrasil = (deslocamento: number) => {
  const d = new Date(Date.now() + deslocamento * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
};

export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ erro: "CRON_SECRET não configurado no servidor." }, { status: 503, headers: semCache });
  if (!cronAutorizado(req)) return NextResponse.json({ erro: "Não autorizado." }, { status: 401, headers: semCache });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ erro: "SUPABASE_SERVICE_ROLE_KEY não configurada no servidor." }, { status: 503, headers: semCache });
  const chave = await chaveBunkerServico(admin);
  if (!chave) return NextResponse.json({ pulado: "Chave do Bunker não cadastrada em Configurações → Integrações." }, { headers: semCache });

  const resultados = [];
  for (const dia of [diaBrasil(-2), diaBrasil(-1)]) {
    const r = await importarDiaBunker(admin, chave, dia, "Robô do Bunker");
    if (!r.ok) console.error("[cron crm-bunker]", r.mensagem);
    resultados.push(r);
  }
  return NextResponse.json({ resultados }, { status: resultados.some((r) => r.ok) ? 200 : 500, headers: semCache });
}
