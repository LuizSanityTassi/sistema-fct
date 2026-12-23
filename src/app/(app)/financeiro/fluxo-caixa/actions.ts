"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara, type Sessao } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { acessoFluxo, ROTA_FLUXO } from "@/lib/data/fluxo-caixa";
import { ehLugar } from "@/lib/fluxo-caixa/classes";
import { COLUNAS, LINHAS_EDITAVEIS } from "@/lib/fluxo-caixa/mensal";
import { ehEmpresaFluxo, type LinhaPagar } from "@/lib/fluxo-caixa/omie-pivot";
import { somaDias } from "@/lib/fluxo-caixa/periodos";
import { lerNumero } from "@/lib/validacao/numeros";
import { rodarSincronia, sincroniaEmAndamento } from "@/lib/fluxo-caixa/sincronizar-pagar";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { ehData, ehMes, FUSO_BRASIL } from "@/lib/validacao/datas";
import type { RespostaCelula } from "../caixa-contabil/actions";

export type Resposta = { ok?: boolean; erro?: string; mensagem?: string };

const ehCampo = (c: unknown): c is "receber" | "cartao" => c === "receber" || c === "cartao";
/** "R$ 263.155,60", "(130.112,46)", "263155.6" → número (sempre positivo: é previsão de entrada) */
const valorDigitado = (t: string) => {
  const n = lerNumero(t.replace(/[()]/g, ""), { casas: 4 });
  return n === null ? null : Math.round(Math.abs(n) * 100) / 100;
};

/** Quem pode mexer no fluxo: abre a tela (cargo ou compartilhamento, sem bloqueio do módulo) e tem permissão de editar. */
async function quemEdita(): Promise<{ sessao: Sessao; erro?: undefined } | { sessao: null; erro: string }> {
  const sessao = await sessaoPara(ROTA_FLUXO);
  if (!sessao) return { sessao: null, erro: SEM_PERMISSAO };
  const { editar } = await acessoFluxo(sessao.id, sessao.papel);
  return editar ? { sessao } : { sessao: null, erro: "Você só pode ver o fluxo de caixa." };
}

function naoSalvou(oque: string, erro: unknown) {
  console.error(`[fluxo de caixa] ${oque}:`, mensagemDoErro(erro));
  return { erro: "Não foi possível salvar. Tente de novo." };
}

/** Valor de a receber (previsão) ou de cartão de um dia; vazio apaga. */
export async function salvarPrevisao(p: { empresa: string; data: string; campo: string; valor: string }): Promise<Resposta> {
  const { sessao, erro } = await quemEdita();
  if (!sessao) return { erro };
  if (!ehEmpresaFluxo(p.empresa) || !ehData(p.data) || !ehCampo(p.campo)) return { erro: "Dados inválidos." };
  const bruto = p.valor.trim();
  const valor = valorDigitado(bruto);
  if (bruto !== "" && valor === null) return { erro: `Valor inválido: ${bruto}` };
  const supabase = await createClient();
  const chave = { empresa: p.empresa, data: p.data, campo: p.campo };
  const { error } =
    valor === null
      ? await supabase.from("fin_fluxo_previsoes").delete().match(chave)
      : await supabase.from("fin_fluxo_previsoes").upsert({ ...chave, valor, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() });
  if (error) return naoSalvou("salvarPrevisao", error);
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}

/**
 * Coluna colada da planilha de previsão: o 1º valor vai no dia clicado e os seguintes nos dias corridos depois dele
 * (linha de texto, como "Sábado" ou "Feriado", só pula o dia; linha vazia também).
 */
export async function colarPrevisoes(p: { empresa: string; inicio: string; campo: string; linhas: string[] }): Promise<Resposta> {
  const { sessao, erro } = await quemEdita();
  if (!sessao) return { erro };
  if (!ehEmpresaFluxo(p.empresa) || !ehData(p.inicio) || !ehCampo(p.campo) || !Array.isArray(p.linhas) || p.linhas.length > 400) return { erro: "Dados inválidos." };
  // "Sábado" e linha vazia pulam o dia; um número que não deu para ler não pode sumir calado
  const ilegivel = p.linhas.findIndex((t) => /\d/.test(t) && /^[\d.,\s()R$−–-]+$/.test(t) && valorDigitado(String(t)) === null);
  if (ilegivel >= 0) return { erro: `Não entendi o valor “${String(p.linhas[ilegivel]).trim().slice(0, 40)}” (linha ${ilegivel + 1}). Nada foi gravado.` };
  const agora = new Date().toISOString();
  const registros = p.linhas
    .map((t, i) => ({ data: somaDias(p.inicio, i), valor: /\d/.test(t) ? valorDigitado(String(t)) : null }))
    .filter((x): x is { data: string; valor: number } => x.valor !== null)
    .map((x) => ({ empresa: p.empresa, campo: p.campo, data: x.data, valor: x.valor, atualizado_por: sessao.id, atualizado_em: agora }));
  if (!registros.length) return { erro: "Nenhum número no que foi colado." };
  const supabase = await createClient();
  const { error } = await supabase.from("fin_fluxo_previsoes").upsert(registros);
  if (error) return naoSalvou("colarPrevisoes", error);
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "importar", entidade: "fin_fluxo_previsoes", novo: { empresa: p.empresa, campo: p.campo, de: registros[0].data, ate: registros[registros.length - 1].data, dias: registros.length } });
  revalidatePath(ROTA_FLUXO);
  return { ok: true, mensagem: `${registros.length} dia(s) preenchido(s).` };
}

/** Motivo do dia ("fatores causais"); vazio apaga. */
export async function salvarMotivo(p: { empresa: string; data: string; texto: string }): Promise<Resposta> {
  const { sessao, erro } = await quemEdita();
  if (!sessao) return { erro };
  if (!ehEmpresaFluxo(p.empresa) || !ehData(p.data)) return { erro: "Dados inválidos." };
  const texto = p.texto.trim().slice(0, 500);
  const supabase = await createClient();
  const { error } = texto
    ? await supabase.from("fin_fluxo_motivos").upsert({ empresa: p.empresa, data: p.data, texto, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() })
    : await supabase.from("fin_fluxo_motivos").delete().match({ empresa: p.empresa, data: p.data });
  if (error) return naoSalvou("salvarMotivo", error);
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}

/** Lê agora no Omie o a pagar dos próximos 45 dias das duas empresas e troca o que está gravado (o robô faz o mesmo duas vezes por dia). */
export async function sincronizarPagarAgora(): Promise<Resposta> {
  const { sessao, erro } = await quemEdita();
  if (!sessao) return { erro };
  const admin = createAdminClient();
  if (!admin) return { erro: "A leitura do Omie não está configurada no servidor. Avise a TI." };
  const desde = await sincroniaEmAndamento(admin);
  if (desde) {
    const hora = new Date(desde).toLocaleTimeString("pt-BR", { timeZone: FUSO_BRASIL, hour: "2-digit", minute: "2-digit" });
    return { erro: `O Omie já está sendo lido desde ${hora}, pelo robô ou por outra pessoa. Espere uns 5 minutos e clique de novo.` };
  }
  try {
    const { situacao, resumo, sincronia } = await rodarSincronia(admin, { modo: "proximos", prazoMs: 240_000 });
    await registrarAuditoria(await createClient(), { userId: sessao.id, acao: "importar", entidade: "fin_fluxo_pagar", novo: { feitos: sincronia.feitos.length, faltaram: sincronia.faltaram.length, erros: sincronia.erros.length } });
    revalidatePath(ROTA_FLUXO);
    return situacao === "ok" ? { ok: true, mensagem: resumo } : { erro: `${resumo} Tente de novo em alguns minutos; o robô também lê às 6h15 e às 12h15.` };
  } catch (e) {
    console.error("[fluxo de caixa] sincronizarPagarAgora:", mensagemDoErro(e));
    return { erro: "Não foi possível ler o Omie agora. Tente de novo em alguns minutos." };
  }
}

/** A pagar lido do relatório do Omie (no navegador): troca, por empresa, os dias que o relatório cobre. */
export async function importarPagar(p: { arquivo: string; titulo: string; empresas: { empresa: string; linhas: LinhaPagar[] }[] }): Promise<Resposta> {
  const { sessao, erro } = await quemEdita();
  if (!sessao) return { erro };
  if (!Array.isArray(p.empresas) || !p.empresas.length) return { erro: "Nada para importar." };
  const supabase = await createClient();
  const feitas: string[] = [];
  for (const e of p.empresas) {
    if (!ehEmpresaFluxo(e.empresa) || !Array.isArray(e.linhas) || !e.linhas.length) return { erro: "Dados inválidos." };
    const linhas = e.linhas.filter((l) => ehData(l.data) && Number.isFinite(l.valor) && typeof l.grupo === "string" && typeof l.categoria === "string");
    const { error } = await supabase.rpc("fin_fluxo_importar_pagar", { p_empresa: e.empresa, p_arquivo: p.arquivo.slice(0, 200), p_gerado: p.titulo.slice(0, 200), p_linhas: linhas });
    if (error) {
      console.error(`[fluxo de caixa] importar o a pagar, ${e.empresa}:`, mensagemDoErro(error));
      // P0001: a própria função do banco explica o motivo (sem permissão, relatório sem contas da empresa)
      const motivo = error.code === "P0001" ? error.message : "não foi possível importar. Tente de novo.";
      return { erro: `${e.empresa}: ${motivo}${feitas.length ? ` (${feitas.join(", ")} já foi importada)` : ""}` };
    }
    feitas.push(e.empresa);
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "importar", entidade: "fin_fluxo_pagar", novo: { arquivo: p.arquivo, empresas: feitas } });
  revalidatePath(ROTA_FLUXO);
  return { ok: true, mensagem: `A pagar importado: ${feitas.join(" e ")}.` };
}

/** Muda o lugar de uma categoria do Omie no relatório (vale para grupo + categoria exatos). */
export async function salvarLugar(p: { grupo: string; categoria: string; lugar: string }): Promise<Resposta> {
  const { sessao, erro } = await quemEdita();
  if (!sessao) return { erro };
  if (!ehLugar(p.lugar) || !p.categoria.trim() || p.grupo.length > 120 || p.categoria.length > 120) return { erro: "Dados inválidos." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("fin_fluxo_classes")
    .upsert({ grupo: p.grupo.trim(), categoria: p.categoria.trim(), lugar: p.lugar, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() });
  if (error) return naoSalvou("salvarLugar", error);
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "fin_fluxo_classes", novo: p });
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}

export async function criarNota(p: { empresa: string; referencia: string; texto: string; importante: boolean }): Promise<Resposta> {
  const sessao = await sessaoPara(ROTA_FLUXO);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const texto = p.texto.trim().slice(0, 2000);
  if (!texto) return { erro: "Escreva a anotação." };
  if (p.empresa && !ehEmpresaFluxo(p.empresa)) return { erro: "Empresa inválida." };
  if (p.referencia && !ehData(p.referencia)) return { erro: "Data inválida." };
  const supabase = await createClient();
  const { error } = await supabase.from("fin_fluxo_notas").insert({ empresa: p.empresa || null, referencia: p.referencia || null, texto, importante: !!p.importante, autor: sessao.id });
  if (error) return naoSalvou("criarNota", error);
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}

export async function resolverNota(p: { id: string; resolvida: boolean }): Promise<Resposta> {
  const sessao = await sessaoPara(ROTA_FLUXO);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fin_fluxo_notas")
    .update(p.resolvida ? { resolvida_em: new Date().toISOString(), resolvida_por: sessao.id } : { resolvida_em: null, resolvida_por: null })
    .eq("id", p.id)
    .select("id");
  if (error) return naoSalvou("resolverNota", error);
  if (!data.length) return { erro: "Só quem escreveu ou quem edita o fluxo marca como resolvida." };
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}

/** Apaga a anotação; o que estava escrito fica na auditoria. */
export async function apagarNota(p: { id: string }): Promise<Resposta> {
  const sessao = await sessaoPara(ROTA_FLUXO);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const supabase = await createClient();
  const { data, error } = await supabase.from("fin_fluxo_notas").delete().eq("id", p.id).select("id, empresa, referencia, texto, importante, autor, criado_em, resolvida_em, resolvida_por");
  if (error) return naoSalvou("apagarNota", error);
  if (!data.length) return { erro: "Só quem escreveu (ou o administrador) apaga a anotação." };
  const { id, ...anterior } = data[0];
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "fin_fluxo_notas", registroId: id, anterior });
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}

/** Libera a tela para uma pessoa (só ver ou também editar) ou muda o que ela pode. */
export async function compartilharFluxo(p: { userId: string; podeEditar: boolean }): Promise<Resposta> {
  const sessao = await sessaoPara(ROTA_FLUXO, ["admin", "financeiro"]);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const supabase = await createClient();
  const { error } = await supabase.from("acesso_telas").upsert({ user_id: p.userId, rota: ROTA_FLUXO, pode_editar: !!p.podeEditar, concedido_por: sessao.id });
  if (error) return naoSalvou("compartilharFluxo", error);
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "acesso_telas", novo: { user_id: p.userId, rota: ROTA_FLUXO, pode_editar: !!p.podeEditar } });
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}

export async function removerAcessoFluxo(p: { userId: string }): Promise<Resposta> {
  const sessao = await sessaoPara(ROTA_FLUXO, ["admin", "financeiro"]);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const supabase = await createClient();
  const { error } = await supabase.from("acesso_telas").delete().match({ user_id: p.userId, rota: ROTA_FLUXO });
  if (error) return naoSalvou("removerAcessoFluxo", error);
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "acesso_telas", anterior: { user_id: p.userId, rota: ROTA_FLUXO } });
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}

/** Para a célula editável do diário (manda FormData): a receber ou cartão do dia. */
export async function salvarPrevisaoCelula(fd: FormData): Promise<RespostaCelula> {
  const r = await salvarPrevisao({ empresa: String(fd.get("empresa") ?? ""), data: String(fd.get("data") ?? ""), campo: String(fd.get("campo") ?? ""), valor: String(fd.get("valor") ?? "") });
  return r.erro ? { erro: r.erro } : { ok: true };
}

/** Para o campo de texto do diário: motivo do dia. */
export async function salvarMotivoCelula(fd: FormData): Promise<RespostaCelula> {
  const r = await salvarMotivo({ empresa: String(fd.get("empresa") ?? ""), data: String(fd.get("data") ?? ""), texto: String(fd.get("valor") ?? "") });
  return r.erro ? { erro: r.erro } : { ok: true };
}

/** Valor digitado numa célula do quadro mensal (aceita negativo: "-1.234,50" ou "(1.234,50)"); vazio volta ao automático. */
export async function salvarMensalCelula(fd: FormData): Promise<RespostaCelula> {
  const { sessao, erro } = await quemEdita();
  if (!sessao) return { erro };
  const empresa = String(fd.get("empresa") ?? "");
  const mes = String(fd.get("mes") ?? "");
  const linha = String(fd.get("linha") ?? "");
  const coluna = String(fd.get("coluna") ?? "");
  if (!ehEmpresaFluxo(empresa) || !ehMes(mes) || !LINHAS_EDITAVEIS.includes(linha) || !(COLUNAS as string[]).includes(coluna)) return { erro: "Dados inválidos." };
  const bruto = String(fd.get("valor") ?? "").trim();
  const negativo = /^-|^\(.*\)$/.test(bruto);
  const numero = valorDigitado(bruto);
  if (bruto !== "" && numero === null) return { erro: `Valor inválido: ${bruto}` };
  const supabase = await createClient();
  const chave = { empresa, mes: `${mes}-01`, linha, coluna };
  const { error } =
    numero === null
      ? await supabase.from("fin_fluxo_planilha").delete().match(chave)
      : await supabase.from("fin_fluxo_planilha").upsert({ ...chave, valor: negativo ? -numero : numero, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() });
  if (error) return naoSalvou("salvarMensalCelula", error);
  revalidatePath(ROTA_FLUXO);
  return { ok: true };
}
