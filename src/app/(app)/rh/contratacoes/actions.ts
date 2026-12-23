"use server";

import { revalidatePath } from "next/cache";
import type { ResultadoAcao } from "@/components/layout/confirmar-acao";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { sessaoDoRh } from "@/lib/rh/acesso";
import { expiraEm, linkContratacao, novoTokenContratacao } from "@/lib/rh/contratacao";
import { createClient } from "@/lib/supabase/server";

export type EstadoContratacao = { erro?: string; link?: string };

/** Cria um link de contratação válido por 72 horas. Só RH e administrador. */
export async function criarContratacao(_anterior: EstadoContratacao, fd: FormData): Promise<EstadoContratacao> {
  const sessao = await sessaoDoRh("/rh/contratacoes");
  if (!sessao) return { erro: SEM_PERMISSAO };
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
  if (error) {
    console.error("[rh/contratacoes] criar o link:", mensagemDoErro(error));
    return { erro: "Não foi possível criar o link. Tente de novo." };
  }
  revalidatePath("/rh/contratacoes");
  return { link: linkContratacao(token) };
}

/** Cancela um link (o formulário não aceita mais envios por ele). */
export async function cancelarContratacao(fd: FormData): Promise<ResultadoAcao> {
  if (!(await sessaoDoRh("/rh/contratacoes"))) return { erro: SEM_PERMISSAO };
  const supabase = await createClient();
  const { data, error } = await supabase.from("rh_contratacoes").update({ status: "cancelada" }).eq("id", String(fd.get("id") ?? "")).eq("status", "aberta").select("id");
  if (error) {
    console.error("[rh/contratacoes] cancelar o link:", mensagemDoErro(error));
    return { erro: "Não foi possível cancelar. O link continua valendo; tente de novo." };
  }
  revalidatePath("/rh/contratacoes");
  if (!data.length) return { erro: "Este link já foi usado ou cancelado. Atualize a página." };
  return { ok: "Link cancelado." };
}
