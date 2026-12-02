import { createHash, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { amostraMovimentosCaixaTrier, type VariacaoMovimentos } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrierServico } from "@/lib/integracoes/segredos";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/types";

// Retiradas de caixa reais do Trier ("Movimentos Caixa Balcão", Rel_0047). Quem chama é o banco (pg_cron + pg_net), com
// o mesmo token das vendas de hoje (Vault; o CRON_SECRET também vale). ?amostra=1&dia=aaaa-mm-dd&filial=422 guarda uma
// amostra (campos, script, Excel e HTML) em integracao_diagnosticos (resumo.tema = "retiradas_amostra") para montar a
// leitura. Responde na hora e trabalha depois (after), para o pg_net não ficar esperando.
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

  const cred = await credenciaisTrierServico(admin);
  if (!cred.usuario || !cred.senha) return NextResponse.json({ pulado: "O robô do Trier não tem usuário e senha." }, { headers: semCache });

  const u = new URL(req.url);
  const dia = u.searchParams.get("dia") ?? "";
  const filial = Number(u.searchParams.get("filial") ?? "");
  if (u.searchParams.get("amostra") !== "1" || !/^\d{4}-\d{2}-\d{2}$/.test(dia) || !Number.isInteger(filial) || filial <= 0)
    return NextResponse.json({ erro: "Use ?amostra=1&dia=aaaa-mm-dd&filial=N." }, { status: 400, headers: semCache });

  after(async () => {
    const t0 = Date.now();
    try {
      const caixa = u.searchParams.get("caixa") ?? "";
      const variacoes: VariacaoMovimentos[] = [
        { rotulo: "período (selecao2=0)", ajustes: { selecao2: "0" } },
        { rotulo: "período com habilitaComponentes", ajustes: { selecao2: "0" }, antes: "habilitaComponentes" },
        { rotulo: "período, selecao1=1", ajustes: { selecao2: "0", selecao1: "1" } },
        ...(caixa ? [{ rotulo: `caixa ${caixa}`, ajustes: { selecao2: "1", num_caixaEntrada: caixa, num_caixa: caixa } }] : []),
        ...(caixa ? [{ rotulo: `caixa ${caixa} em HTML`, ajustes: { selecao2: "1", num_caixaEntrada: caixa, num_caixa: caixa, saidaRelatorio: "3" } }] : []),
      ];
      const a = await amostraMovimentosCaixaTrier(cred, dia, filial, variacoes, 270_000);
      // o Excel lido em linhas, para eu ver o formato sem baixar o arquivo
      const matrizes = a.tentativas.map((t) => {
        if (!t.base64 || t.saida !== "4") return null;
        try {
          const wb = XLSX.read(Buffer.from(t.base64, "base64"), { type: "buffer" });
          return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: false }).slice(0, 400);
        } catch (e) {
          return [[`erro ao ler o Excel: ${e instanceof Error ? e.message : String(e)}`]];
        }
      });
      const resumo = { tema: "retiradas_amostra", dia, filial, ms: Date.now() - t0, tentativas: a.tentativas.map((t) => ({ rotulo: t.rotulo, saida: t.saida, arquivo: t.arquivo ?? null, tamanho: t.tamanho ?? null, mensagem: t.mensagem ?? null })) };
      await admin.from("integracao_diagnosticos").insert({ sistema: "trier", resumo: resumo as unknown as Json, dados: { ...a, matrizes } as unknown as Json });
      console.log("[cron retiradas-trier] amostra", JSON.stringify(resumo));
    } catch (e) {
      const erro = e instanceof Error ? e.message : String(e);
      console.error("[cron retiradas-trier]", erro);
      await admin.from("integracao_diagnosticos").insert({ sistema: "trier", resumo: { tema: "retiradas_amostra", dia, filial, erro } as unknown as Json, dados: {} as unknown as Json });
    }
  });
  return NextResponse.json({ ok: true, amostra: { dia, filial } }, { headers: semCache });
}
