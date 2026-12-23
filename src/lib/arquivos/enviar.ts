import { createClient } from "@/lib/supabase/client";
import { BUCKET_ENTRADA } from "./entrada";
import { prepararEnvio } from "./preparar";

export type ResultadoEnvio = { caminho: string } | { indisponivel: true } | { erro: string };

/** Manda o arquivo do navegador direto para a área de chegada. Não lança: sem internet volta `erro`, e a tela oferece tentar de novo. */
export async function enviarParaEntrada(arquivo: File, convite?: string): Promise<ResultadoEnvio> {
  try {
    const p = await prepararEnvio(convite);
    if (!("caminho" in p)) return p;
    const { error } = await createClient()
      .storage.from(BUCKET_ENTRADA)
      .uploadToSignedUrl(p.caminho, p.token, arquivo, { contentType: arquivo.type || "application/octet-stream" });
    if (!error) return { caminho: p.caminho };
    return { erro: /maximum allowed size|too large/i.test(error.message) ? "O arquivo passa do tamanho aceito." : "O envio não terminou." };
  } catch {
    return { erro: "O envio não terminou. Confira a internet." };
  }
}
