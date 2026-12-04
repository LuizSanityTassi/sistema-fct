import { createHash, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { coletarProdutosClick } from "@/lib/click/produtos";
import { credenciaisClickServico } from "@/lib/integracoes/segredos";
import { createAdminClient } from "@/lib/supabase/admin";

// Produtos do Click (listas dos Indicadores e Agenda de compras): todo dia de manhã, depois do robô dos indicadores,
// traz a foto do estoque por produto de cada loja e a venda do mês por produto. São ~45 lojas: cada rodada vai até o
// prazo e a seguinte continua das lojas que faltam (vercel.json chama 3 vezes). ?forcar=1 refaz todas.
// Chamam: a Vercel (CRON_SECRET) e o banco (pg_net, mesmo token das vendas de hoje). Responde na hora (after).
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
  const forcar = new URL(req.url).searchParams.get("forcar") === "1";
  after(async () => {
    try {
      const r = await coletarProdutosClick(admin, cred, { prazoMs: 270_000, forcar });
      console.log("[cron click-produtos]", r.mensagem, r.erros.slice(0, 5).join(" | "));
    } catch (e) {
      console.error("[cron click-produtos]", e instanceof Error ? e.message : String(e));
    }
  });
  return NextResponse.json({ ok: true, forcar }, { headers: semCache });
}
