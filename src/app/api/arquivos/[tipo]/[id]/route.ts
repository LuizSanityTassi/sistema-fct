import { NextResponse } from "next/server";
import { getSessao } from "@/lib/auth/session";
import { obterArquivo, type TipoArquivo } from "@/lib/data/documentos";
import { grupoDaRota } from "@/lib/nav";
import { BUCKET_DOCUMENTOS } from "@/lib/rh/arquivos";
import { createClient } from "@/lib/supabase/server";
import { ehChaveDe } from "@/lib/validacao/parametros";

/** Telas que mostram cada tipo de arquivo. Quem teve o módulo de todas elas bloqueado também não abre o arquivo pelo endereço. */
const TELAS: Record<TipoArquivo, string[]> = {
  documento: ["/rh/documentos"],
  aso: ["/rh/aso"],
  holerite: ["/rh/folha"],
  anexo: ["/chamados"],
  caixa: ["/caixa", "/financeiro/diferenca-caixa"],
  sangria: ["/sangrias", "/financeiro/sangrias"],
  comprovante: ["/comprovantes", "/financeiro/comprovantes"],
  justificativa: ["/ponto/justificativas"],
  alvara: ["/filiais"],
};

// Download de documento/laudo: gera URL assinada de 60 s. O RLS (tabela + Storage) decide quem pode.
export async function GET(req: Request, ctx: RouteContext<"/api/arquivos/[tipo]/[id]">) {
  const { tipo, id } = await ctx.params;
  if (!ehChaveDe(TELAS, tipo)) return new NextResponse("Não encontrado", { status: 404 });

  const supabase = await createClient();
  // getSessao: sem login vai para /login; usuário desativado tem a sessão encerrada (não basta ter um token válido)
  const { bloqueios } = await getSessao();
  if (TELAS[tipo].every((tela) => bloqueios.includes(grupoDaRota(tela)?.titulo ?? ""))) {
    return new NextResponse("Este arquivo é de um módulo bloqueado no seu usuário. Fale com o administrador.", { status: 403 });
  }

  const arquivo = await obterArquivo(tipo, id, { original: new URL(req.url).searchParams.get("original") === "1" });
  if (!arquivo) return new NextResponse("Arquivo não encontrado ou sem permissão.", { status: 404 });

  const { data, error } = await supabase.storage
    .from(BUCKET_DOCUMENTOS)
    .createSignedUrl(arquivo.storage_path, 60, { download: arquivo.nome });
  if (error || !data) return new NextResponse("Não foi possível gerar o link.", { status: 403 });

  return NextResponse.redirect(data.signedUrl, { status: 302 });
}
