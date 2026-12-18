"use server";

import { revalidatePath } from "next/cache";
import { getSessao } from "@/lib/auth/session";
import { expiraEm, linkContratacao, novoTokenContratacao } from "@/lib/rh/contratacao";
import { createClient } from "@/lib/supabase/server";

export type EstadoContratacao = { erro?: string; link?: string };

async function podeGerir() {
  const sessao = await getSessao();
  return sessao.papel === "admin" || sessao.papel === "rh";
}

/** Cria um link de contratação válido por 72 horas. Só RH e administrador. */
export async function criarContratacao(_anterior: EstadoContratacao, fd: FormData): Promise<EstadoContratacao> {
  if (!(await podeGerir())) return { erro: "Sem permissão para criar link de contratação." };
  const sessao = await getSessao();
  const nome = typeof fd.get("nome_previsto") === "string" ? String(fd.get("nome_previsto")).trim().slice(0, 120) : "";
  const agora = new Date();
  const token = novoTokenContratacao();
  const supabase = await createClient();
  const { error } = await supabase.from("rh_contratacoes").insert({
    token,
    nome_previsto: nome || null,
    criado_por: sessao.id,
    criado_em: agora.toISOString(),
    expira_em: expiraEm(agora).toISOString(),
  });
  if (error) return { erro: "Não consegui criar o link. Tente de novo." };
  revalidatePath("/rh/contratacoes");
  return { link: linkContratacao(token) };
}

/** Cancela um link (o formulário não aceita mais envios por ele). */
export async function cancelarContratacao(id: string) {
  if (!(await podeGerir())) return;
  const supabase = await createClient();
  await supabase.from("rh_contratacoes").update({ status: "cancelada" }).eq("id", id).eq("status", "aberta");
  revalidatePath("/rh/contratacoes");
}
