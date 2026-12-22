import { createHash, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { coletarMovimentosCaixa } from "@/lib/caixa/movimentos";
import { amostraMovimentosCaixaTrier, type VariacaoMovimentos } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrierServico, motivoSemTrier } from "@/lib/integracoes/segredos";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/types";
import { ehData } from "@/lib/validacao/datas";

// Retiradas de caixa reais do Trier ("Movimentos Caixa Balcão", Rel_0047), filial por filial, dia de abertura por dia.
// Chamam: a Vercel (vercel.json, CRON_SECRET) e o banco (pg_net, mesmo token das vendas de hoje). Sem parâmetros: os
// últimos 3 dias e o que falta. ?de=aaaa-mm-dd&ate=aaaa-mm-dd busca um período (o que já foi buscado fica, a não ser
// com &refazer=1). ?amostra=1&dia=&filial= guarda uma amostra em integracao_diagnosticos (tema "retiradas_amostra").
// Responde na hora e trabalha depois (after), para o pg_net não ficar esperando.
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
  if (cred.erro) {
    console.error("[cron retiradas-trier]", cred.erro);
    return NextResponse.json({ erro: motivoSemTrier(cred) }, { status: 503, headers: semCache });
  }
  if (!cred.usuario || !cred.senha) return NextResponse.json({ pulado: motivoSemTrier(cred) }, { headers: semCache });

  const u = new URL(req.url);
  if (u.searchParams.get("amostra") === "1") {
    const dia = u.searchParams.get("dia") ?? "";
    const filial = Number(u.searchParams.get("filial") ?? "");
    if (!ehData(dia) || !Number.isInteger(filial) || filial <= 0) return NextResponse.json({ erro: "Use ?amostra=1&dia=aaaa-mm-dd&filial=N." }, { status: 400, headers: semCache });
    // variações em JSON (?v=[{"rotulo":"…","ajustes":{…},"antes":"…"}]), para testar a tela sem publicar de novo
    let variacoes: VariacaoMovimentos[] = [];
    try {
      const v = JSON.parse(u.searchParams.get("v") ?? "[]") as unknown;
      if (Array.isArray(v))
        variacoes = v
          .filter((x): x is VariacaoMovimentos => !!x && typeof x === "object" && typeof (x as VariacaoMovimentos).rotulo === "string" && !!(x as VariacaoMovimentos).ajustes && typeof (x as VariacaoMovimentos).ajustes === "object")
          .slice(0, 6)
          .map((x) => ({ rotulo: x.rotulo.slice(0, 80), ajustes: Object.fromEntries(Object.entries(x.ajustes).map(([k, val]) => [k.slice(0, 60), String(val).slice(0, 60)])), antes: typeof x.antes === "string" ? x.antes.slice(0, 40) : undefined }));
    } catch {
      variacoes = [];
    }
    if (!variacoes.length) variacoes = [{ rotulo: "período (selecao2=0)", ajustes: { selecao2: "0", chk_num_caixa_movimento: "S" } }];
    after(async () => {
      const t0 = Date.now();
      try {
        const a = await amostraMovimentosCaixaTrier(cred, dia, filial, variacoes, 270_000);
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
      } catch (e) {
        const erro = e instanceof Error ? e.message : String(e);
        console.error("[cron retiradas-trier] amostra", erro);
        await admin.from("integracao_diagnosticos").insert({ sistema: "trier", resumo: { tema: "retiradas_amostra", dia, filial, erro } as unknown as Json, dados: {} as unknown as Json });
      }
    });
    return NextResponse.json({ ok: true, amostra: { dia, filial } }, { headers: semCache });
  }

  const de = u.searchParams.get("de") ?? undefined;
  const ate = u.searchParams.get("ate") ?? undefined;
  if ((de && !ehData(de)) || (ate && !ehData(ate))) return NextResponse.json({ erro: "Datas em aaaa-mm-dd." }, { status: 400, headers: semCache });
  const refazer = u.searchParams.get("refazer") === "1";
  after(async () => {
    try {
      const r = await coletarMovimentosCaixa(admin, cred, { de, ate, refazer, prazoMs: 270_000 });
      console.log("[cron retiradas-trier]", JSON.stringify(r));
    } catch (e) {
      console.error("[cron retiradas-trier]", e instanceof Error ? e.message : String(e));
    }
  });
  return NextResponse.json({ ok: true, de: de ?? null, ate: ate ?? null }, { headers: semCache });
}
