"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { coletarClick, MESES_CLICK } from "@/lib/click/coleta";
import { coletarProdutosClick } from "@/lib/click/produtos";
import { mensagemDoErro } from "@/lib/data/consulta";
import { credenciaisClickServico } from "@/lib/integracoes/segredos";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type EstadoBuscaClick = { erro?: string; ok?: string; avisos?: string[] };

/** "Buscar do Click agora" (só administrador): o que falta, ou os N últimos meses de novo. Roda dentro da página (até 5 min). */
export async function buscarClickAgora(_prev: EstadoBuscaClick, fd: FormData): Promise<EstadoBuscaClick> {
  const sessao = await sessaoPara("/vendas/indicadores", ["admin"]);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const admin = createAdminClient();
  if (!admin) return { erro: "Falta a chave do servidor (SUPABASE_SERVICE_ROLE_KEY)." };
  const cred = await credenciaisClickServico(admin).catch((e: unknown) => ({ falha: mensagemDoErro(e) }));
  if (!cred) return { erro: "Cadastre o usuário do Click em Configurações → Integrações → Click." };
  if ("falha" in cred) return { erro: cred.falha };
  const refazer = Number(fd.get("refazer") ?? 0);
  const r = await coletarClick(admin, cred, { refazerMeses: Number.isInteger(refazer) && refazer > 0 ? Math.min(refazer, MESES_CLICK) : undefined, prazoMs: 240_000 });
  const supabase = await createClient();
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "importar", entidade: "click_indicadores", novo: { meses: r.meses, dias: r.dias, linhas: r.linhas, estoque: r.estoque, erros: r.erros.length } });
  revalidatePath("/vendas/indicadores");
  const avisos = [...r.erros, ...r.avisos].slice(0, 5);
  return r.ok ? { ok: r.mensagem, avisos } : { erro: r.mensagem, avisos };
}

/** "Buscar produtos agora" (só administrador): a foto por produto das lojas que faltam (ou de todas, com refazer). */
export async function buscarProdutosClickAgora(_prev: EstadoBuscaClick, fd: FormData): Promise<EstadoBuscaClick> {
  const sessao = await sessaoPara("/vendas/indicadores", ["admin"]);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const admin = createAdminClient();
  if (!admin) return { erro: "Falta a chave do servidor (SUPABASE_SERVICE_ROLE_KEY)." };
  const cred = await credenciaisClickServico(admin).catch((e: unknown) => ({ falha: mensagemDoErro(e) }));
  if (!cred) return { erro: "Cadastre o usuário do Click em Configurações → Integrações → Click." };
  if ("falha" in cred) return { erro: cred.falha };
  const r = await coletarProdutosClick(admin, cred, { prazoMs: 240_000, forcar: fd.get("forcar") === "1" });
  const supabase = await createClient();
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "importar", entidade: "click_produtos", novo: { lojas: r.lojas, faltam: r.faltam, produtos: r.produtos, erros: r.erros.length } });
  revalidatePath("/vendas/indicadores");
  if (!r.ok) return { erro: r.mensagem, avisos: r.erros.slice(0, 5) };
  return { ok: r.mensagem, avisos: r.erros.slice(0, 5) };
}
