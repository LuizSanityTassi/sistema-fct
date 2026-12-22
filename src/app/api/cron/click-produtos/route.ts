import { after, NextResponse } from "next/server";
import { coletarProdutosClick } from "@/lib/click/produtos";
import { credenciaisClickServico } from "@/lib/integracoes/segredos";
import { entrarRobo } from "@/lib/seguranca/cron";

// Produtos do Click (listas dos Indicadores e Agenda de compras): todo dia de manhã, depois do robô dos indicadores,
// traz a foto do estoque por produto de cada loja e a venda do mês por produto. São ~45 lojas: cada rodada vai até o
// prazo e a seguinte continua das lojas que faltam (vercel.json chama 3 vezes). ?forcar=1 refaz todas.
// Chamam: a Vercel (CRON_SECRET) e o banco (pg_net, mesmo token das vendas de hoje). Responde na hora (after).
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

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
