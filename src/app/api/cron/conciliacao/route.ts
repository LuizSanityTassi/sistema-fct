import { NextResponse } from "next/server";
import { rodarConciliacaoAutomatica } from "@/lib/conciliacao/automatica";
import { situacaoDaRodada } from "@/lib/conciliacao/rodada";
import { statusTrier } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrierServico } from "@/lib/integracoes/segredos";
import { comRegistro, type ResultadoRodada } from "@/lib/robos/execucao";
import { entrarRobo } from "@/lib/seguranca/cron";

// Conciliação automática (vercel.json → crons, de manhã e no começo da tarde, depois que os retornos do Itaú chegam):
// robô do Trier + retornos de DDA do sistema → uma conciliação por faixa de filiais. Só a Vercel chama: ela manda
// "Authorization: Bearer <CRON_SECRET>".
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

type Rodada = Awaited<ReturnType<typeof rodarConciliacaoAutomatica>>;

/** Rodada sem retorno do banco não é "deu certo": fica como parcial, aguardando o arquivo. */
function registro(r: Rodada, trierLigado: boolean): ResultadoRodada {
  const s = situacaoDaRodada(r);
  const porFaixa = r.faixas.map((f) => `${f.faixa}: ${f.erro ?? f.semDados ?? "conciliada"}`).join(" · ");
  const base = { resumo: [r.erro ?? r.pulado ?? s.titulo, porFaixa].filter(Boolean).join(". "), registros: { processados: r.faixas.filter((f) => f.id).length, erros: r.faixas.filter((f) => f.erro).length } };
  if (r.pulado) return !trierLigado ? { ...base, situacao: "pulada", motivo: "desligada" } : r.dda ? { ...base, situacao: "pulada" } : { ...base, situacao: "parcial", motivo: "aguardando" };
  if (s.situacao === "falhou") return { ...base, situacao: "erro" };
  if (s.situacao === "concluida") return { ...base, situacao: "ok" };
  return { ...base, situacao: "parcial", motivo: s.situacao === "incompleta" ? undefined : "aguardando" };
}

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req);
  if (recusa) return recusa;

  try {
    const { r } = await comRegistro(admin, "conciliacao", async () => {
      const cred = await credenciaisTrierServico(admin);
      const r = await rodarConciliacaoAutomatica(admin, cred, { userId: null });
      return { ...registro(r, !!cred.erro || statusTrier(cred).configurado), r };
    });
    return NextResponse.json(r, { headers: semCache });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ erro }, { status: 500, headers: semCache });
  }
}
