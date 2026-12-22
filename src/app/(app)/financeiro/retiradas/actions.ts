"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { recursoLigado } from "@/lib/data/recursos";
import { lerFiltrosRetiradas, totaisRetiradas } from "@/lib/data/retiradas";
import { createClient } from "@/lib/supabase/server";

export type EstadoConferenciaRetirada = { erro?: string; ok?: string };

/**
 * Grava a conferência da filial no período pesquisado: totais recalculados aqui (não vêm da tela), "Conferido" e o
 * comentário. Vale sempre o registro mais novo: salvar sem "Conferido" uma loja que estava conferida desfaz a conferência.
 * Não mexe nas sangrias — cada depósito continua sendo conferido na Conferência de sangrias.
 */
export async function salvarConferenciaRetirada(_prev: EstadoConferenciaRetirada, fd: FormData): Promise<EstadoConferenciaRetirada> {
  const sessao = await sessaoPara("/financeiro/retiradas", ["admin", "financeiro"]);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const campos = Object.fromEntries([...fd.entries()].filter((e): e is [string, string] => typeof e[1] === "string"));
  const f = lerFiltrosRetiradas(campos);
  if (!f.filial) return { erro: "Escolha a filial." };
  if (f.conta && (await recursoLigado("retiradas_banco_so_depositos"))) return { erro: "Com um banco escolhido não dá para conferir a loja. Escolha “Todos” em Banco do depósito." };
  const comentario = (campos.comentario ?? "").replace(/\s+/g, " ").trim();
  const conferido = campos.conferido === "on";
  if (comentario.length > 1000) return { erro: "Comentário com no máximo 1000 caracteres." };

  let t: Awaited<ReturnType<typeof totaisRetiradas>>;
  try {
    t = await totaisRetiradas(f, f.filial);
  } catch (e) {
    console.error("[retiradas] totais da conferência:", mensagemDoErro(e));
    return { erro: "Não foi possível somar as retiradas e os depósitos agora. Nada foi salvo. Tente de novo." };
  }
  const desfaz = t.situacao === "conferido" && !conferido;
  if (!comentario && !conferido && !desfaz) return { erro: "Escreva um comentário ou marque “Conferido”." };
  const supabase = await createClient();
  const registro = {
    branch_id: f.filial,
    retirada_de: f.retDe,
    retirada_ate: f.retAte,
    deposito_de: f.depDe,
    deposito_ate: f.depAte,
    conta_id: f.conta ?? null,
    total_retirada: t.totalRetirada,
    total_declarado: t.totalDeclarado,
    conferido,
    comentario: comentario || (desfaz ? "Conferência desfeita." : null),
  };
  const { data, error } = await supabase.from("caixa_retirada_conferencias").insert(registro).select("id").single();
  if (error) {
    console.error("[retiradas] salvar a conferência:", mensagemDoErro(error));
    return { erro: "Não foi possível salvar. Tente de novo." };
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "caixa_retirada_conferencias", registroId: data.id, novo: registro });
  revalidatePath("/financeiro/retiradas");
  return { ok: conferido ? "Conferência salva." : desfaz ? "Conferência desfeita." : "Comentário salvo." };
}
