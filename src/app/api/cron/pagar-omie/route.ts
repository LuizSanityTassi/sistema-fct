import { after, NextResponse } from "next/server";
import { rodarSincronia, sincronizarPagarOmie } from "@/lib/fluxo-caixa/sincronizar-pagar";
import { entrarRobo } from "@/lib/seguranca/cron";
import { ehData } from "@/lib/validacao/datas";

// Robô do a pagar do fluxo de caixa (migração 0219): lê no Omie as contas a pagar em aberto por data de previsão e
// troca o que está gravado. ?modo=proximos (hoje + 45 dias, duas vezes por dia) ou ?modo=completo (o resto até 24 meses,
// de madrugada, de onde parou). Quem chama é o banco (pg_cron + pg_net), com a mesma senha do robô de vendas de hoje
// (o CRON_SECRET também vale). Só leitura no Omie. ?simular=1 lê e confere, devolve o resumo e não grava nada.
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

  const url = new URL(req.url);
  const modo = url.searchParams.get("modo") === "completo" ? "completo" : "proximos";
  const simular = url.searchParams.get("simular") === "1";

  if (simular) {
    const iso = (v: string | null) => (v && ehData(v) ? v : null);
    const de = iso(url.searchParams.get("de"));
    const ate = iso(url.searchParams.get("ate")) ?? de;
    const r = await sincronizarPagarOmie(admin, { modo, prazoMs: 240_000, simular: true, janela: de && ate && ate >= de ? [de, ate] : undefined });
    return NextResponse.json(r, { headers: semCache });
  }
  after(() => rodarSincronia(admin, { modo, prazoMs: 270_000 }).catch(() => {})); // o erro já ficou registrado
  return NextResponse.json({ aceito: true, modo }, { status: 202, headers: semCache });
}
