"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { registrarAuditoria } from "@/lib/auditoria";
import { getSessao } from "@/lib/auth/session";
import { avisarManutencao } from "@/lib/chamados/avisos-manutencao";
import { AVISO_APROVACAO_RETIRADA, DATA_MINIMA_GASTO, dataHoje, ehSecaoGasto, paraNumeroBR, podeAprovarGastos, podeExcluirGastos, podeVerGastos, SECAO_GASTO_LABEL, type SecaoGasto } from "@/lib/chamados/gastos";
import { coordenaFilialDoChamado } from "@/lib/data/gastos";
import { createClient } from "@/lib/supabase/server";
import { formatarMoeda } from "@/lib/formatos";
import type { EstadoChamado } from "./actions";

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

/** Telas que mostram gastos ou totais. */
function atualizarTelas(ticketId: string) {
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/manutencao");
  revalidatePath("/manutencao/gastos");
}

function lerCamposGasto(fd: FormData) {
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
  else if (data < DATA_MINIMA_GASTO) erros.data_gasto = "Confira o ano.";
  else if (data > dataHoje()) erros.data_gasto = "A data não pode ser depois de hoje.";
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
  atualizarTelas(antes.ticket_id);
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
  atualizarTelas(ticketId);
  return { ok: "Gasto lançado. Ele entra no total depois de aprovado." };
}

/** O gasto como o aprovador o viu na tela: se mudou desde então (valor, seção, data ou descrição), nada é aprovado. */
const esquemaVisto = z.object({
  id: z.uuid(),
  ticket_id: z.uuid(),
  valor: z.coerce.number().positive(),
  secao: z.string().min(1),
  data_gasto: z.string().min(10),
  descricao: z.string().nullish(),
});

/** Muda a aprovação de um gasto. Devolve true só se este pedido mudou o banco. */
async function mudarAprovacao(supabase: Awaited<ReturnType<typeof createClient>>, autorId: string, g: z.infer<typeof esquemaVisto>, desfazer: boolean) {
  // o trigger grava a hora e quem aprovou; aqui só se pede a mudança, e só sobre o estado que estava na tela
  let base = supabase
    .from("ticket_gastos")
    .update({ aprovado_em: desfazer ? null : new Date().toISOString() })
    .eq("id", g.id)
    .eq("ticket_id", g.ticket_id)
    .eq("valor", g.valor)
    .eq("secao", g.secao)
    .eq("data_gasto", g.data_gasto);
  base = g.descricao ? base.eq("descricao", g.descricao) : base.is("descricao", null);
  const { data: feitos, error } = await (desfazer ? base.not("aprovado_em", "is", null) : base.is("aprovado_em", null)).select("id");
  if (error) {
    console.error("[gastos] aprovar:", error.message);
    return false;
  }
  // 0 linhas: o gasto mudou desde que a tela abriu (ou o banco recusou) e nada foi alterado
  if (!feitos || feitos.length === 0) return false;
  await registrarAuditoria(supabase, {
    userId: autorId,
    acao: "editar",
    entidade: "ticket_gastos",
    registroId: g.id,
    anterior: { aprovado: desfazer },
    novo: { aprovado: !desfazer },
  });
  return true;
}

/** Aprova (ou desfaz a aprovação de) um gasto. Só o subcargo Equipe de manutenção; o banco confere de novo. */
export async function aprovarGasto(_prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await getSessao();
  if (!podeAprovarGastos(sessao)) return { erro: "Só a Equipe de manutenção aprova gastos." };
  const g = esquemaVisto.safeParse(Object.fromEntries(fd));
  if (!g.success) return { erro: "Gasto inválido. Atualize a página e tente de novo." };
  const desfazer = texto(fd, "desfazer") === "1";
  const mudou = await mudarAprovacao(await createClient(), sessao.id, g.data, desfazer);
  // mesmo sem mudar nada, a tela volta a mostrar o estado real
  atualizarTelas(g.data.ticket_id);
  if (!mudou) return { erro: "Nada foi alterado: o gasto mudou depois que a página abriu. Confira os dados atuais e tente de novo." };
  return { ok: desfazer ? "Aprovação desfeita." : "Gasto aprovado." };
}

/** Aprova os gastos marcados na aba "Não aprovados". Cada um passa pela mesma conferência do botão Aprovar. */
export async function aprovarGastosEmLote(_prev: EstadoChamado, fd: FormData): Promise<EstadoChamado> {
  const sessao = await getSessao();
  if (!podeAprovarGastos(sessao)) return { erro: "Só a Equipe de manutenção aprova gastos." };
  const marcados = fd.getAll("gasto").slice(0, 100);
  if (marcados.length === 0) return { erro: "Marque pelo menos um gasto." };
  const supabase = await createClient();
  let aprovados = 0;
  for (const m of marcados) {
    let bruto: unknown = null;
    try {
      bruto = JSON.parse(String(m));
    } catch {
      continue;
    }
    const g = esquemaVisto.safeParse(bruto);
    if (g.success && (await mudarAprovacao(supabase, sessao.id, g.data, false))) {
      aprovados += 1;
      revalidatePath(`/chamados/${g.data.ticket_id}`);
    }
  }
  revalidatePath("/manutencao");
  revalidatePath("/manutencao/gastos");
  const falharam = marcados.length - aprovados;
  const feito = `${aprovados} ${aprovados === 1 ? "gasto aprovado" : "gastos aprovados"}.`;
  if (falharam === 0) return { ok: feito };
  return { erro: `${feito} ${falharam} não ${falharam === 1 ? "foi, porque mudou" : "foram, porque mudaram"} depois que a página abriu. Confira a lista atualizada.` };
}

export async function removerGasto(fd: FormData) {
  const sessao = await getSessao();
  if (!podeExcluirGastos(sessao)) return;
  const id = texto(fd, "id");
  const ticketId = texto(fd, "ticket_id");
  if (!id || !ticketId) return;
  const supabase = await createClient();
  const { data: apagados, error } = await supabase.from("ticket_gastos").delete().eq("id", id).eq("ticket_id", ticketId).select("secao, valor, descricao, data_gasto, aprovado_em, created_by");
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
    anterior: { ticket_id: ticketId, ...apagados[0] },
  });
  atualizarTelas(ticketId);
}
