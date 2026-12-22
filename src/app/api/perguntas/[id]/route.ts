import { NextResponse } from "next/server";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { responderPergunta } from "@/lib/data/perguntas";
import { perguntaPorId, podeFazerPergunta } from "@/lib/perguntas/catalogo";
import { gerarCsv } from "@/lib/relatorios/csv";

// Resposta de uma pergunta pronta em CSV (Excel pt-BR). Mesmo acesso, mesmos filtros e mesmos dados da tela (RLS).
export async function GET(req: Request, ctx: RouteContext<"/api/perguntas/[id]">) {
  const { id } = await ctx.params;
  const sessao = await sessaoPara("/perguntas");
  if (!sessao) return new NextResponse(SEM_PERMISSAO, { status: 403 });
  const pergunta = perguntaPorId(id);
  if (!pergunta || !podeFazerPergunta(sessao, pergunta)) return new NextResponse("Pergunta inexistente", { status: 404 });
  const sp = new URL(req.url).searchParams;
  let resposta: Awaited<ReturnType<typeof responderPergunta>>;
  try {
    resposta = await responderPergunta(sessao, id, { mes: sp.get("mes") ?? undefined, filial: sp.get("filial") ?? undefined });
  } catch (e) {
    console.error(`[perguntas] planilha de ${id}:`, mensagemDoErro(e));
    return new NextResponse("Não consegui montar a planilha agora. Volte e tente de novo.", { status: 500 });
  }
  if (!resposta) return new NextResponse("Pergunta inexistente", { status: 404 });
  const nome = `${id}${resposta.mes ? `-${resposta.mes}` : ""}.csv`;
  return new NextResponse(gerarCsv([resposta.relatorio]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nome}"`,
      "Cache-Control": "no-store",
    },
  });
}
