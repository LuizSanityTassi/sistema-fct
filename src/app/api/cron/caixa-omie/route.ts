import { after, NextResponse } from "next/server";
import { coletarCaixaOmie } from "@/lib/financeiro/caixa-omie";
import { coletarEncargosOmie } from "@/lib/financeiro/encargos-omie";
import { entrarRobo } from "@/lib/seguranca/cron";

// Robô do caixa do Omie dia a dia (a cada 10 minutos, à noite e de madrugada, para não disputar a API do Omie com quem
// está usando a conciliação): quem chama é o banco (pg_cron + pg_net, migração 0129), com a mesma senha do robô de
// vendas de hoje (Vault; sistema_config 'vendas_hoje_token' guarda só o hash; o CRON_SECRET também vale).
// Responde na hora e busca depois (after). Só leitura no Omie. Na mesma rodada, depois do caixa, lê os juros, multas
// e descontos das baixas de contas a pagar (encargos-omie.ts, migração 0205).
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

  after(async () => {
    const inicio = Date.now();
    try {
      const r = await coletarCaixaOmie(admin, 160_000);
      console.log("[cron caixa-omie]", JSON.stringify({ pendentes: r.pendentes, feitos: r.feitos, erros: r.erros.slice(0, 6) }));
    } catch (e) {
      console.error("[cron caixa-omie]", e instanceof Error ? e.message : String(e));
    }
    // depois do caixa, com o tempo que sobrou: juros, multas e descontos das baixas (só leitura no Omie)
    try {
      const r = await coletarEncargosOmie(admin, 250_000 - (Date.now() - inicio));
      if (r.pendentes) console.log("[cron encargos-omie]", JSON.stringify({ pendentes: r.pendentes, feitos: r.feitos, erros: r.erros.slice(0, 6) }));
    } catch (e) {
      console.error("[cron encargos-omie]", e instanceof Error ? e.message : String(e));
    }
  });
  return NextResponse.json({ aceito: true }, { status: 202, headers: semCache });
}
