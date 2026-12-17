"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getSessao } from "@/lib/auth/session";
import { ehSecaoGasto, paraNumeroBR, podeVerGastos } from "@/lib/chamados/gastos";
import { createClient } from "@/lib/supabase/server";
import type { EstadoChamado } from "./actions";

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

export async function adicionarGasto(ticketId: string, _prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await getSessao();
  if (!podeVerGastos(sessao)) return { erro: "Sem permissão para lançar gastos." };

  const secao = texto(fd, "secao");
  const valor = paraNumeroBR(texto(fd, "valor"));
  const descricao = texto(fd, "descricao");
  const data = texto(fd, "data_gasto");
  const erros: Record<string, string> = {};
  if (!ehSecaoGasto(secao)) erros.secao = "Escolha a seção.";
  if (valor === null || valor <= 0) erros.valor = "Informe um valor maior que zero (ex.: 150,00).";
  else if (valor >= 10_000_000) erros.valor = "Valor alto demais.";
  if (descricao && descricao.length > 300) erros.descricao = "Máximo de 300 caracteres.";
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data))) erros.data_gasto = "Informe a data.";
  if (Object.keys(erros).length > 0) return { erro: "Confira os campos destacados.", erros };

  const supabase = await createClient();
  const { data: t } = await supabase.from("tickets").select("id, categoria").eq("id", ticketId).maybeSingle();
  if (!t || t.categoria !== "manutencao") return { erro: "Gastos só em chamados de manutenção." };

  const { data: criado, error } = await supabase
    .from("ticket_gastos")
    .insert({ ticket_id: ticketId, secao: secao as string, valor: valor as number, descricao: descricao ?? null, data_gasto: data as string, created_by: sessao.id })
    .select("id")
    .single();
  if (error) return { erro: `Não foi possível salvar o gasto: ${error.message}` };

  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "criar",
    entidade: "ticket_gastos",
    registroId: criado.id,
    novo: { ticket_id: ticketId, secao, valor, data_gasto: data },
  });
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/manutencao");
  return { ok: "Gasto lançado." };
}

export async function removerGasto(fd: FormData) {
  const sessao = await getSessao();
  if (!podeVerGastos(sessao)) return;
  const id = texto(fd, "id");
  const ticketId = texto(fd, "ticket_id");
  if (!id || !ticketId) return;
  const supabase = await createClient();
  const { data: apagados, error } = await supabase.from("ticket_gastos").delete().eq("id", id).eq("ticket_id", ticketId).select("id");
  if (error) {
    console.error("[gastos] remover:", error.message);
    return;
  }
  // RLS ou id inexistente não dá erro, só 0 linhas: nesse caso não há o que auditar
  if (!apagados || apagados.length === 0) return;
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "excluir",
    entidade: "ticket_gastos",
    registroId: id,
    anterior: { ticket_id: ticketId },
  });
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/manutencao");
}
