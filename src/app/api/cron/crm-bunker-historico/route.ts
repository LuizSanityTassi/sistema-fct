import { createHash, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { importarDiaBunker } from "@/lib/crm/bunker-api";
import { chaveBunkerServico } from "@/lib/integracoes/segredos";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/types";
import { ehData } from "@/lib/validacao/datas";

// Histórico do CRM pela API do Bunker (resumo + cesta com os itens), de trás para frente, até 4 dias por chamada (~50 s
// cada; não começa dia novo depois de 170 s, para caber nos 300 s da função). Quem chama é o banco (pg_cron + pg_net, migração 0208) a cada 5 minutos enquanto sistema_config
// 'crm_cesta_historico' estiver ligado: {"ligado": true, "proximo": "2026-12-02", "ate": "2026-10-01"}. Cada dia
// buscado (certo ou não) faz o "proximo" andar um dia para trás; chegando antes de "ate", desliga sozinho.
// Senha: a mesma do robô de vendas de hoje (Vault 'vendas_hoje_token', só o hash em sistema_config) ou o CRON_SECRET.
// Responde na hora e busca depois (after), para o pg_net não ficar esperando.
export const maxDuration = 300;
const semCache = { "Cache-Control": "no-store" };
const CHAVE = "crm_cesta_historico";
const DIAS_POR_CHAMADA = 4;
/** Depois disso a rodada não começa outro dia (um dia leva ~50–60 s; a função tem 300 s). */
const PRAZO_NOVO_DIA_MS = 170_000;
/** Outra chamada começou há menos que isso: esta não faz nada (cada rodada leva até ~4 min). */
const EM_ANDAMENTO_MS = 270_000;

type Config = { ligado?: boolean; proximo?: string; ate?: string; em_andamento?: string | null; feitos?: number; erros?: string[] };
const diaAntes = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const igual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function GET(req: Request) {
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ erro: "SUPABASE_SERVICE_ROLE_KEY não configurada no servidor." }, { status: 503, headers: semCache });

  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  const { data: tk } = await admin.from("sistema_config").select("valor").eq("chave", "vendas_hoje_token").maybeSingle();
  const hash = (tk?.valor as { hash?: string } | null)?.hash;
  const segredo = process.env.CRON_SECRET;
  const confere = token.length >= 32 && ((!!hash && igual(createHash("sha256").update(token).digest("hex"), hash)) || (!!segredo && igual(token, segredo)));
  if (!confere) return NextResponse.json({ erro: "Não autorizado." }, { status: 401, headers: semCache });

  const { data: linha } = await admin.from("sistema_config").select("valor").eq("chave", CHAVE).maybeSingle();
  const cfg = (linha?.valor ?? {}) as Config;
  if (!cfg.ligado || !cfg.proximo || !cfg.ate || !ehData(cfg.proximo) || !ehData(cfg.ate)) return NextResponse.json({ pulado: "histórico desligado" }, { headers: semCache });
  if (cfg.em_andamento && Date.now() - Date.parse(cfg.em_andamento) < EM_ANDAMENTO_MS) return NextResponse.json({ pulado: "outra rodada em andamento" }, { headers: semCache });
  const chave = await chaveBunkerServico(admin);
  if (!chave) return NextResponse.json({ pulado: "Chave do Bunker não cadastrada." }, { headers: semCache });

  // grava só o andamento por cima do que está no banco agora: "ate" (ou desligar) mudado durante a rodada vale
  const ler = async () => ((await admin.from("sistema_config").select("valor").eq("chave", CHAVE).maybeSingle()).data?.valor ?? {}) as Config;
  const salvar = async (andamento: Pick<Config, "proximo" | "feitos" | "erros" | "em_andamento">, fim = false) => {
    const agora = await ler();
    const c: Config = { ...agora, ...andamento };
    if (fim) c.ligado = !!agora.ligado && !!c.proximo && !!agora.ate && c.proximo >= agora.ate;
    await admin.from("sistema_config").update({ valor: c as unknown as Json, atualizado_em: new Date().toISOString() }).eq("chave", CHAVE);
    return c;
  };
  let atual = await salvar({ em_andamento: new Date().toISOString() });

  const comeco = Date.now();
  after(async () => {
    try {
      for (let i = 0; i < DIAS_POR_CHAMADA && Date.now() - comeco < PRAZO_NOVO_DIA_MS && atual.ligado && atual.proximo! >= atual.ate!; i++) {
        const dia = atual.proximo!;
        const r = await importarDiaBunker(admin, chave, dia, "Histórico do Bunker");
        console.log("[cron crm-bunker-historico]", r.mensagem);
        atual = await salvar({
          proximo: diaAntes(dia),
          feitos: (atual.feitos ?? 0) + (r.ok ? 1 : 0),
          erros: r.ok ? atual.erros : [...(atual.erros ?? []), r.mensagem].slice(-30),
        });
      }
    } catch (e) {
      console.error("[cron crm-bunker-historico]", e instanceof Error ? e.message : String(e));
    } finally {
      await salvar({ em_andamento: null }, true);
    }
  });
  return NextResponse.json({ aceito: true, proximo: cfg.proximo }, { status: 202, headers: semCache });
}
