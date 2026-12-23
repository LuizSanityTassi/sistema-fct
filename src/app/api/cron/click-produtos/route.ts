import { after } from "next/server";
import { coletarProdutosClick } from "@/lib/click/produtos";
import { mensagemDoErro } from "@/lib/data/consulta";
import { credenciaisClickServico } from "@/lib/integracoes/segredos";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo, responder } from "@/lib/seguranca/cron";

// Produtos do Click (listas dos Indicadores e Agenda de compras): todo dia de manhã, depois do robô dos indicadores,
// traz a foto do estoque por produto de cada loja e a venda do mês por produto. São ~45 lojas: cada rodada vai até o
// prazo e a seguinte continua das lojas que faltam (vercel.json chama 3 vezes). ?forcar=1 refaz todas.
// Chamam: a Vercel (CRON_SECRET) e o banco (pg_net, mesmo token das vendas de hoje). Responde na hora (after).
export const maxDuration = 300;
const ROTINA = "click-produtos";

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

  const cred = await credenciaisClickServico(admin).catch((e: unknown) => ({ falha: mensagemDoErro(e) }));
  if (!cred || "falha" in cred) {
    const r = await comRegistro(admin, ROTINA, async () => (cred ? { situacao: "erro" as const, resumo: cred.falha } : { situacao: "pulada" as const, motivo: "desligada" as const, resumo: "Usuário do Click não cadastrado em Configurações → Integrações." }));
    return cred ? responder({ erro: r.resumo }, 503) : responder({ pulado: r.resumo });
  }
  const forcar = new URL(req.url).searchParams.get("forcar") === "1";
  after(() =>
    comRegistro(admin, ROTINA, async () => {
      const r = await coletarProdutosClick(admin, cred, { prazoMs: 270_000, forcar });
      const tudo = !r.erros.length && !r.faltam;
      return {
        situacao: tudo ? ("ok" as const) : r.lojas || r.produtos ? ("parcial" as const) : ("erro" as const),
        resumo: r.mensagem,
        detalhes: { lojas: r.lojas, faltam: r.faltam, produtos: r.produtos, foto: r.dataFoto, erros: r.erros.slice(0, 20), ms: r.ms },
      };
    }).catch(() => {}), // o erro já ficou registrado
  );
  return responder({ ok: true, forcar });
}
