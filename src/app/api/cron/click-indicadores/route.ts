import { after } from "next/server";
import { coletarClick } from "@/lib/click/coleta";
import { mensagemDoErro } from "@/lib/data/consulta";
import { credenciaisClickServico } from "@/lib/integracoes/segredos";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo, responder } from "@/lib/seguranca/cron";

// Indicadores do Click (tela Comercial → Indicadores): todo dia de manhã, depois da carga da madrugada do Click, busca o
// mês atual, o anterior, o que faltar dos últimos 25 meses e a foto do estoque. Chamam: a Vercel (vercel.json,
// CRON_SECRET) e o banco (pg_net, mesmo token das vendas de hoje). ?refazer=N busca de novo os N últimos meses.
// Responde na hora e trabalha depois (after).
export const maxDuration = 300;
const ROTINA = "click-indicadores";

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

  const cred = await credenciaisClickServico(admin).catch((e: unknown) => ({ falha: mensagemDoErro(e) }));
  if (!cred || "falha" in cred) {
    const r = await comRegistro(admin, ROTINA, async () => (cred ? { situacao: "erro" as const, resumo: cred.falha } : { situacao: "pulada" as const, motivo: "desligada" as const, resumo: "Usuário do Click não cadastrado em Configurações → Integrações." }));
    return cred ? responder({ erro: r.resumo }, 503) : responder({ pulado: r.resumo });
  }
  const refazer = Number(new URL(req.url).searchParams.get("refazer") ?? "");
  after(() =>
    comRegistro(admin, ROTINA, async () => {
      const r = await coletarClick(admin, cred, { refazerMeses: Number.isInteger(refazer) && refazer > 0 ? refazer : undefined, prazoMs: 270_000 });
      const tudo = r.ok && !r.erros.length && !r.faltam;
      return {
        situacao: tudo ? ("ok" as const) : r.meses.length || r.estoque ? ("parcial" as const) : ("erro" as const),
        resumo: r.mensagem,
        detalhes: { meses: r.meses, faltam: r.faltam, estoque: r.estoque, erros: r.erros.slice(0, 20), avisos: r.avisos.slice(0, 20), ms: r.ms },
      };
    }).catch(() => {}), // o erro já ficou registrado
  );
  return responder({ ok: true, refazer: refazer || null });
}
