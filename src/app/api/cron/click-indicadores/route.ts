import { createHash, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { coletarClick } from "@/lib/click/coleta";
import { credenciaisClickServico } from "@/lib/integracoes/segredos";
import { createAdminClient } from "@/lib/supabase/admin";

// Indicadores do Click (tela Comercial → Indicadores): todo dia de manhã, depois da carga da madrugada do Click, busca o
// mês atual, o anterior, o que faltar dos últimos 25 meses e a foto do estoque. Chamam: a Vercel (vercel.json,
// CRON_SECRET) e o banco (pg_net, mesmo token das vendas de hoje). ?refazer=N busca de novo os N últimos meses.
// Responde na hora e trabalha depois (after).
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };
const igual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function GET(req: Request) {
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ erro: "SUPABASE_SERVICE_ROLE_KEY não configurada no servidor." }, { status: 503, headers: semCache });
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  const { data: cfg } = await admin.from("sistema_config").select("valor").eq("chave", "vendas_hoje_token").maybeSingle();
  const hash = (cfg?.valor as { hash?: string } | null)?.hash;
  const segredo = process.env.CRON_SECRET;
  const confere = token.length >= 32 && ((!!hash && igual(createHash("sha256").update(token).digest("hex"), hash)) || (!!segredo && igual(token, segredo)));
  if (!confere) return NextResponse.json({ erro: "Não autorizado." }, { status: 401, headers: semCache });

  const cred = await credenciaisClickServico(admin);
  if (!cred) return NextResponse.json({ pulado: "Usuário do Click não cadastrado em Configurações → Integrações." }, { headers: semCache });
  const refazer = Number(new URL(req.url).searchParams.get("refazer") ?? "");
  after(async () => {
    try {
      const r = await coletarClick(admin, cred, { refazerMeses: Number.isInteger(refazer) && refazer > 0 ? refazer : undefined, prazoMs: 270_000 });
      console.log("[cron click-indicadores]", r.mensagem, r.erros.slice(0, 5).join(" | "));
    } catch (e) {
      console.error("[cron click-indicadores]", e instanceof Error ? e.message : String(e));
    }
  });
  return NextResponse.json({ ok: true, refazer: refazer || null }, { headers: semCache });
}
