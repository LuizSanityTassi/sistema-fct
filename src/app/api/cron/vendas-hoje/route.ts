import { createHash, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { credenciaisTrierServico, motivoSemTrier } from "@/lib/integracoes/segredos";
import { createAdminClient } from "@/lib/supabase/admin";
import { coletarVendas, lerReceitasGuardadas, pedidosDeHoje, receitaPendente } from "@/lib/vendas/coleta";
import { coletarHorario, lerHorarioGuardados, pedidosHorario } from "@/lib/vendas/horario";

// Robô das vendas de HOJE (a cada 10 minutos, das 7h às 23h50): quem chama é o banco (pg_cron + pg_net, migração 0105),
// porque o cron da Vercel no plano Hobby roda só uma vez por dia. Senha: "Authorization: Bearer <token>", em que o
// token fica no Vault do Supabase e sistema_config 'vendas_hoje_token' guarda só o hash (o CRON_SECRET também vale).
// Responde na hora e busca depois (after), para o pg_net não ficar esperando.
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
    console.error("[cron vendas-hoje]", cred.erro);
    return NextResponse.json({ erro: motivoSemTrier(cred) }, { status: 503, headers: semCache });
  }
  if (!cred.usuario || !cred.senha) return NextResponse.json({ pulado: motivoSemTrier(cred) }, { headers: semCache });

  after(async () => {
    try {
      const agora = new Date();
      // receita do mês que fechou (DRE) ainda não guardada: vai antes, com no máximo 2 minutos; o dia de hoje vem depois
      // com o tempo que sobrar (e na rodada seguinte, se não couber). Erro na receita não para o dia de hoje.
      let prazo = 240_000;
      try {
        // receita já guardada mas ainda não lida (leitor novo ou erro de leitura): lê de novo o Excel guardado
        const lidas = await lerReceitasGuardadas(admin);
        if (lidas.length) console.log("[cron vendas-hoje] receita relida", JSON.stringify(lidas.map((l) => ({ mes: l.de, erro: l.erro?.slice(0, 160) ?? null }))));
        const receita = await receitaPendente(admin, agora);
        if (receita.length) {
          const r = await coletarVendas(admin, cred, receita, null, 120_000);
          prazo = Math.max(60_000, prazo - r.ms);
          console.log("[cron vendas-hoje] receita", JSON.stringify({ meses: receita.map((p) => p.de), ok: r.ok, vazios: r.vazios, erros: r.erros.map((e) => e.erro), ms: r.ms }));
        }
      } catch (e) {
        console.error("[cron vendas-hoje] receita", e instanceof Error ? e.message : String(e));
      }
      const pedidos = await pedidosDeHoje(admin, agora);
      // leituras parciais de dias que já passaram: os números ficaram nas tabelas e a madrugada busca o dia inteiro
      await admin.from("vendas_coletas").delete().eq("parcial", true).lt("ate", pedidos[0].ate);
      const r = await coletarVendas(admin, cred, pedidos, null, prazo, true);
      console.log("[cron vendas-hoje]", JSON.stringify({ pedidos: pedidos.map((p) => p.relatorio), ok: r.ok, vazios: r.vazios, erros: r.erros.map((e) => `${e.relatorio}: ${e.erro}`), faltam: r.restantes.length, ms: r.ms }));
      // venda por horário (Rel_0212): uma filial por vez, com o tempo que sobrou da rodada; o resto fica para a próxima
      const sobra = prazo - r.ms - 10_000;
      if (sobra > 40_000) {
        try {
          // Excel já guardado e ainda não lido (leitor novo ou erro de leitura): lê antes de buscar mais
          const inicio = Date.now();
          const relidas = await lerHorarioGuardados(admin, 60);
          if (relidas.lidas || relidas.erros.length) console.log("[cron vendas-hoje] horario relido", JSON.stringify({ lidas: relidas.lidas, erros: relidas.erros.slice(0, 5) }));
          const resta = sobra - (Date.now() - inicio);
          const ph = resta > 40_000 ? await pedidosHorario(admin, agora) : [];
          if (ph.length) {
            const h = await coletarHorario(admin, cred, ph, resta, agora);
            console.log("[cron vendas-hoje] horario", JSON.stringify({ pedidos: ph.length, ok: h.ok, vazios: h.vazios, erros: h.erros.slice(0, 5), faltam: h.faltam, ms: h.ms }));
          }
        } catch (e) {
          console.error("[cron vendas-hoje] horario", e instanceof Error ? e.message : String(e));
        }
      }
    } catch (e) {
      console.error("[cron vendas-hoje]", e instanceof Error ? e.message : String(e));
    }
  });
  return NextResponse.json({ aceito: true }, { status: 202, headers: semCache });
}
