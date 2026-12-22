"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getSessao, podeAbrir, SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { avisarManutencao } from "@/lib/chamados/avisos-manutencao";
import { AVISO_APROVACAO_RETIRADA, ehSecaoGasto, podeAprovarGastos, podeExcluirGastos, podeVerGastos, SECAO_GASTO_LABEL, type SecaoGasto } from "@/lib/chamados/gastos";
import { mensagemDoErro } from "@/lib/data/consulta";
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

/** O motivo técnico vai para o log; a pessoa lê só a frase. */
function naoDeu(oque: string, erro: unknown, frase: string) {
  console.error(`[gastos] ${oque}:`, mensagemDoErro(erro));
  return { erro: frase };
}

/** Editar e excluir ficam na ficha do chamado e na lista de gastos: valem para quem abre uma das duas. */
async function sessaoDosGastos() {
  const sessao = await getSessao();
  return podeAbrir(sessao, "/chamados") || podeAbrir(sessao, "/manutencao/gastos") ? sessao : null;
}

function atualizarTelas(ticketId: string) {
  revalidatePath(`/chamados/${ticketId}`);
  revalidatePath("/manutencao");
  revalidatePath("/manutencao/gastos");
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
  const sessao = await sessaoDosGastos();
  if (!sessao || !podeVerGastos(sessao)) return { erro: SEM_PERMISSAO };
  const { secao, valor, descricao, data, erros } = lerCamposGasto(fd);
  if (Object.keys(erros).length > 0) return { erro: "Confira os campos destacados.", erros };

  const supabase = await createClient();
  const { data: antes, error: erroLeitura } = await supabase
    .from("ticket_gastos")
    .select("ticket_id, secao, valor, descricao, data_gasto, aprovado_em")
    .eq("id", gastoId)
    .maybeSingle();
  if (erroLeitura) return naoDeu("ler o gasto", erroLeitura, "Não consegui abrir o gasto agora. Tente de novo.");
  if (!antes) return { erro: "Gasto não encontrado." };

  const { data: feitos, error } = await supabase
    .from("ticket_gastos")
    .update({ secao: secao as string, valor: valor as number, descricao: descricao ?? null, data_gasto: data as string })
    .eq("id", gastoId)
    .select("id");
  if (error) return naoDeu("editar", error, "Não foi possível salvar o gasto. Tente de novo.");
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
  const sessao = await sessaoPara("/chamados");
  // manutenção, admin e Equipe de manutenção lançam em qualquer chamado de manutenção; coordenador, só nos da regional dele
  if (!sessao || (!podeVerGastos(sessao) && sessao.papel !== "coordenador")) return { erro: SEM_PERMISSAO };

  const { secao, valor, descricao, data, erros } = lerCamposGasto(fd);
  if (Object.keys(erros).length > 0) return { erro: "Confira os campos destacados.", erros };

  const supabase = await createClient();
  const { data: t, error: erroLeitura } = await supabase
    .from("tickets")
    .select("id, categoria, branch_id, numero, titulo, unidade:branches(codigo, nome)")
    .eq("id", ticketId)
    .maybeSingle();
  if (erroLeitura) return naoDeu("ler o chamado", erroLeitura, "Não consegui abrir o chamado agora. Tente de novo.");
  if (!t || t.categoria !== "manutencao") return { erro: "Gastos só em chamados de manutenção." };
  if (!podeVerGastos(sessao) && !(await coordenaFilialDoChamado(sessao, t.branch_id))) {
    return { erro: "Sem permissão para lançar gastos neste chamado." };
  }

  const { data: criado, error } = await supabase
    .from("ticket_gastos")
    .insert({ ticket_id: ticketId, secao: secao as string, valor: valor as number, descricao: descricao ?? null, data_gasto: data as string, created_by: sessao.id })
    .select("id")
    .single();
  if (error) return naoDeu("lançar", error, "Não foi possível salvar o gasto. Tente de novo.");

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
  return { ok: "Gasto lançado." };
}

/** Aprova (ou desfaz a aprovação de) um gasto. Só o subcargo Equipe de manutenção; o banco confere de novo. */
export async function aprovarGasto(fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoPara("/chamados");
  if (!sessao || !podeAprovarGastos(sessao)) return { erro: SEM_PERMISSAO };
  const id = texto(fd, "id");
  const ticketId = texto(fd, "ticket_id");
  const desfazer = texto(fd, "desfazer") === "1";
  // o que o aprovador viu na tela: se o gasto mudou desde então (valor, seção, data ou descrição), nada é aprovado
  const valorVisto = Number(texto(fd, "valor"));
  const secaoVista = texto(fd, "secao");
  const dataVista = texto(fd, "data_gasto");
  const descricaoVista = texto(fd, "descricao");
  if (!id || !ticketId || !Number.isFinite(valorVisto) || !secaoVista || !dataVista) return { erro: "Não consegui ler o gasto. Atualize a página e tente de novo." };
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
  if (error || !feitos?.length) revalidatePath(`/chamados/${ticketId}`); // a tela volta a mostrar o estado real
  if (error) return naoDeu("aprovar", error, `Não foi possível ${desfazer ? "desfazer a aprovação" : "aprovar o gasto"}. Tente de novo.`);
  if (!feitos.length) return { erro: "Este gasto mudou desde que a tela abriu e nada foi alterado. Confira de novo antes de continuar." };
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "editar",
    entidade: "ticket_gastos",
    registroId: id,
    anterior: { aprovado: desfazer },
    novo: { aprovado: !desfazer },
  });
  atualizarTelas(ticketId);
  return { ok: desfazer ? "Aprovação desfeita." : "Gasto aprovado." };
}

export async function removerGasto(fd: FormData): Promise<EstadoChamado> {
  const sessao = await sessaoDosGastos();
  if (!sessao || !podeExcluirGastos(sessao)) return { erro: SEM_PERMISSAO };
  const id = texto(fd, "id");
  const ticketId = texto(fd, "ticket_id");
  if (!id || !ticketId) return { erro: "Não consegui ler o gasto. Atualize a página e tente de novo." };
  const supabase = await createClient();
  const { data: apagados, error } = await supabase.from("ticket_gastos").delete().eq("id", id).eq("ticket_id", ticketId).select("id");
  if (error) return naoDeu("excluir", error, "Não foi possível excluir o gasto. Tente de novo.");
  atualizarTelas(ticketId);
  // RLS ou id inexistente não dá erro, só 0 linhas: nesse caso não há o que auditar
  if (!apagados.length) return { erro: "Este gasto não está mais no chamado ou você não pode excluir. Nada foi alterado." };
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "excluir",
    entidade: "ticket_gastos",
    registroId: id,
    anterior: { ticket_id: ticketId },
  });
  return { ok: "Gasto excluído." };
}
