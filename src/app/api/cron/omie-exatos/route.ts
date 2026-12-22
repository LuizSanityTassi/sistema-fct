import { NextResponse } from "next/server";
import { enviarExatosAutomatico, INICIO_ENVIO_AUTOMATICO, type ResultadoEnvioAutomatico } from "@/lib/conciliacao/omie-envio";
import { createAdminClient } from "@/lib/supabase/admin";

// Envio automático dos "Bateu exato" ao Omie (vercel.json → crons, depois da conciliação automática). Só a Vercel chama:
// ela manda "Authorization: Bearer <CRON_SECRET>". Pega as conciliações criadas desde 18/12/2026; cada uma lança só o que
// ainda não foi enviado (a trava do envio impede repetir), então rodar de novo não duplica.
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };
/** Depois disto não começa lote novo nem lança mais nada (a função morre em 300 s). */
const PRAZO_MS = 270_000;

export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return NextResponse.json({ erro: "CRON_SECRET não configurado no servidor." }, { status: 503, headers: semCache });
  if (req.headers.get("authorization") !== `Bearer ${segredo}`) return NextResponse.json({ erro: "Não autorizado." }, { status: 401, headers: semCache });

  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ erro: "SUPABASE_SERVICE_ROLE_KEY não configurada no servidor." }, { status: 503, headers: semCache });

  const prazo = Date.now() + PRAZO_MS;
  try {
    // da mais nova para a mais antiga: com a ordem contrária, passando de 50 conciliações as novas nunca entrariam
    const { data: concs, error } = await admin
      .from("conc_conciliacoes")
      .select("*")
      .gte("criado_em", INICIO_ENVIO_AUTOMATICO)
      .order("criado_em", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    const porConciliacao: ({ id: string; titulo: string | null } & ResultadoEnvioAutomatico)[] = [];
    const tentadas = new Set<string>();
    for (const conc of concs) {
      if (Date.now() >= prazo) break;
      const r = await enviarExatosAutomatico(admin, conc, prazo, tentadas);
      porConciliacao.push({ id: conc.id, titulo: conc.titulo, ...r });
      if (r.parada) break;
    }
    const total = porConciliacao.reduce((s, x) => ({ enviadas: s.enviadas + x.enviadas, bloqueadas: s.bloqueadas + x.bloqueadas, erros: s.erros + x.erros }), { enviadas: 0, bloqueadas: 0, erros: 0 });
    const resultado = { ok: true, conciliacoes: porConciliacao.length, ...total, detalhe: porConciliacao };
    const motivos = porConciliacao.filter((x) => x.erros || x.parada).map((x) => x.motivo);
    console.log("[cron omie-exatos]", JSON.stringify({ conciliacoes: resultado.conciliacoes, ...total, motivos }));
    return NextResponse.json(resultado, { headers: semCache });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    console.error("[cron omie-exatos]", erro);
    return NextResponse.json({ erro }, { status: 500, headers: semCache });
  }
}
