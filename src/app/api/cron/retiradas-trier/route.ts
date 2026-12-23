import { after, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { coletarMovimentosCaixa } from "@/lib/caixa/movimentos";
import { amostraMovimentosCaixaTrier, type VariacaoMovimentos } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrierServico, motivoSemTrier } from "@/lib/integracoes/segredos";
import { formatarData, pluralizar } from "@/lib/formatos";
import { comRegistro } from "@/lib/robos/execucao";
import { entrarRobo } from "@/lib/seguranca/cron";
import type { Json } from "@/lib/supabase/types";
import { ehData } from "@/lib/validacao/datas";

// Retiradas de caixa reais do Trier ("Movimentos Caixa Balcão", Rel_0047), filial por filial, dia de abertura por dia.
// Chamam: a Vercel (vercel.json, CRON_SECRET) e o banco (pg_net, mesmo token das vendas de hoje). Sem parâmetros: os
// últimos 3 dias e o que falta. ?de=aaaa-mm-dd&ate=aaaa-mm-dd busca um período (o que já foi buscado fica, a não ser
// com &refazer=1). ?amostra=1&dia=&filial= guarda uma amostra em integracao_diagnosticos (tema "retiradas_amostra").
// Responde na hora e trabalha depois (after), para o pg_net não ficar esperando.
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const { admin, recusa } = await entrarRobo(req, { peloBanco: true });
  if (recusa) return recusa;

  const cred = await credenciaisTrierServico(admin);
  if (cred.erro || !cred.usuario || !cred.senha) {
    const motivo = motivoSemTrier(cred);
    if (cred.erro) console.error("[cron retiradas-trier]", cred.erro);
    await comRegistro(admin, "retiradas-trier", async () => ({ situacao: cred.erro ? ("erro" as const) : ("pulada" as const), resumo: motivo, motivo: cred.erro ? undefined : ("desligada" as const) }));
    return cred.erro ? NextResponse.json({ erro: motivo }, { status: 503, headers: semCache }) : NextResponse.json({ pulado: motivo }, { headers: semCache });
  }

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
  after(() =>
    comRegistro(admin, "retiradas-trier", async () => {
      const r = await coletarMovimentosCaixa(admin, cred, { de, ate, refazer, prazoMs: 270_000 });
      const periodo = `${formatarData(r.de)} a ${formatarData(r.ate)}`;
      const faltaram = r.pedidos - r.gravados;
      if (!r.pedidos) return { situacao: "pulada" as const, resumo: `${periodo}: os dias já estavam guardados.`, detalhes: r };
      return {
        situacao: !faltaram ? ("ok" as const) : r.gravados ? ("parcial" as const) : ("erro" as const),
        resumo: `${periodo}: ${r.gravados} de ${pluralizar(r.pedidos, "dia de loja buscado", "dias de loja buscados")}, com ${pluralizar(r.movimentos, "movimento", "movimentos")} de caixa.${faltaram ? ` Faltaram ${faltaram}.` : ""}`,
        detalhes: { ...r, erros: r.erros.slice(0, 6) },
      };
    }).catch(() => {}), // o erro já ficou registrado
  );
  return NextResponse.json({ ok: true, de: de ?? null, ate: ate ?? null }, { headers: semCache });
}
