"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getSessao } from "@/lib/auth/session";
import { avisarManutencao } from "@/lib/chamados/avisos-manutencao";
import { AVISO_APROVACAO_RETIRADA, ehSecaoGasto, podeAprovarGastos, podeExcluirGastos, podeVerGastos, SECAO_GASTO_LABEL, type SecaoGasto } from "@/lib/chamados/gastos";
import { coordenaFilialDoChamado } from "@/lib/data/gastos";
import { createClient } from "@/lib/supabase/server";
import { formatarMoeda } from "@/lib/formatos";
import { ehData } from "@/lib/validacao/datas";
import { lerNumero } from "@/lib/validacao/numeros";
import type { EstadoChamado } from "./actions";

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

function lerCamposGasto(fd: FormData) {
  const secao = texto(fd, "secao");
  const valor = lerNumero(texto(fd, "valor"));
  const descricao = texto(fd, "descricao");
  const data = texto(fd, "data_gasto");
  const erros: Record<string, string> = {};
  if (!ehSecaoGasto(secao)) erros.secao = "Escolha a seção.";
  if (valor === null || valor <= 0) erros.valor = "Informe um valor maior que zero (ex.: 150,00).";
  else if (valor >= 10_000_000) erros.valor = "Valor alto demais.";
  if (descricao && descricao.length > 300) erros.descricao = "Máximo de 300 caracteres.";
  if (!ehData(data)) erros.data_gasto = "Informe a data.";
  return { secao, valor, descricao, data, erros };
}

export async function editarGasto(gastoId: string, _prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await getSessao();
  if (!podeVerGastos(sessao)) return { erro: "Sem permissão para editar gastos." };
  const { secao, valor, descricao, data, erros } = lerCamposGasto(fd);
  if (Object.keys(erros).length > 0) return { erro: "Confira os campos destacados.", erros };

  const supabase = await createClient();
  const { data: antes } = await supabase
    .from("ticket_gastos")
    .select("ticket_id, secao, valor, descricao, data_gasto, aprovado_em")
    .eq("id", gastoId)
    .maybeSingle();
  if (!antes) return { erro: "Gasto não encontrado." };

  const { data: feitos, error } = await supabase
    .from("ticket_gastos")
    .update({ secao: secao as string, valor: valor as number, descricao: descricao ?? null, data_gasto: data as string })
    .eq("id", gastoId)
    .select("id");
  if (error) return { erro: `Não foi possível salvar o gasto: ${error.message}` };
  // RLS que nega o update não dá erro, só 0 linhas
  if (!feitos || feitos.length === 0) return { erro: "Sem permissão para editar este gasto." };

  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "ticket_gastos",
    registroId: gastoId,
    anterior: { secao: antes.secao, valor: antes.valor, descricao: antes.descricao, data_gasto: antes.data_gasto },
    novo: { secao, valor, descricao: descricao ?? null, data_gasto: data },
  });
  revalidatePath(`/chamados/${antes.ticket_id}`);
  revalidatePath("/manutencao");
  revalidatePath("/manutencao/gastos");
  // o banco derruba a aprovação quando valor, seção, descrição ou data mudam: avisa quem editou
  const mudou =
    antes.secao !== secao || Number(antes.valor) !== valor || (antes.descricao ?? null) !== (descricao ?? null) || antes.data_gasto !== data;
  return { ok: antes.aprovado_em && mudou ? `Gasto atualizado. ${AVISO_APROVACAO_RETIRADA}` : "Gasto atualizado." };
}

export async function adicionarGasto(ticketId: string, _prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await getSessao();
  // manutenção, admin e Equipe de manutenção lançam em qualquer chamado de manutenção; coordenador, só nos da regional dele
  if (!podeVerGastos(sessao) && sessao.papel !== "coordenador") return { erro: "Sem permissão para lançar gastos." };

  const { secao, valor, descricao, data, erros } = lerCamposGasto(fd);
  if (Object.keys(erros).length > 0) return { erro: "Confira os campos destacados.", erros };

  const supabase = await createClient();
  const { data: t } = await supabase
    .from("tickets")
    .select("id, categoria, branch_id, numero, titulo, unidade:branches(codigo, nome)")
    .eq("id", ticketId)
    .maybeSingle();
  if (!t || t.categoria !== "manutencao") return { erro: "Gastos só em chamados de manutenção." };
  if (!podeVerGastos(sessao) && !(await coordenaFilialDoChamado(sessao, t.branch_id))) {
    return { erro: "Sem permissão para lançar gastos neste chamado." };
  }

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
  // avisa a manutenção no sino (quem lançou não recebe o próprio aviso; falha não derruba o lançamento)
  await avisarManutencao({
    autorId: sessao.id,
    titulo: `Novo gasto de ${formatarMoeda(valor as number)} no chamado #${t.numero}: ${SECAO_GASTO_LABEL[secao as SecaoGasto]}`,
    detalhe: [
      `${sessao.nome} lançou o gasto e ele aguarda aprovação.`,
      `Chamado: ${t.titulo}`,
      t.unidade ? `Loja: ${t.unidade.codigo} ${t.unidade.nome}` : null,
      descricao ? `Descrição: ${descricao}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
    href: `/chamados/${ticketId}`,
  });
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/manutencao");
  revalidatePath("/manutencao/gastos");
  return { ok: "Gasto lançado." };
}

/** Aprova (ou desfaz a aprovação de) um gasto. Só o subcargo Equipe de manutenção; o banco confere de novo. */
export async function aprovarGasto(fd: FormData) {
  const sessao = await getSessao();
  if (!podeAprovarGastos(sessao)) return;
  const id = texto(fd, "id");
  const ticketId = texto(fd, "ticket_id");
  const desfazer = texto(fd, "desfazer") === "1";
  // o que o aprovador viu na tela: se o gasto mudou desde então (valor, seção, data ou descrição), nada é aprovado
  const valorVisto = Number(texto(fd, "valor"));
  const secaoVista = texto(fd, "secao");
  const dataVista = texto(fd, "data_gasto");
  const descricaoVista = texto(fd, "descricao");
  if (!id || !ticketId || !Number.isFinite(valorVisto) || !secaoVista || !dataVista) return;
  const supabase = await createClient();
  // o trigger grava a hora e quem aprovou; aqui só se pede a mudança, e só sobre o estado que estava na tela
  let base = supabase
    .from("ticket_gastos")
    .update({ aprovado_em: desfazer ? null : new Date().toISOString() })
    .eq("id", id)
    .eq("ticket_id", ticketId)
    .eq("valor", valorVisto)
    .eq("secao", secaoVista)
    .eq("data_gasto", dataVista);
  base = descricaoVista ? base.eq("descricao", descricaoVista) : base.is("descricao", null);
  const { data: feitos, error } = await (desfazer ? base.not("aprovado_em", "is", null) : base.is("aprovado_em", null)).select("id");
  if (error) {
    console.error("[gastos] aprovar:", error.message);
    revalidatePath(`/chamados/${ticketId}`); // a tela volta a mostrar o estado real
    return;
  }
  if (!feitos || feitos.length === 0) {
    // o gasto mudou desde que a tela abriu (ou o banco recusou): nada foi alterado, só atualiza a tela
    revalidatePath(`/chamados/${ticketId}`);
    return;
  }
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "ticket_gastos",
    registroId: id,
    anterior: { aprovado: desfazer },
    novo: { aprovado: !desfazer },
  });
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/manutencao/gastos");
}

export async function removerGasto(fd: FormData) {
  const sessao = await getSessao();
  if (!podeExcluirGastos(sessao)) return;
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
  revalidatePath("/manutencao/gastos");
}
