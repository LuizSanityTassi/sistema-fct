"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { BUCKET_ANEXOS_CAIXA, MAX_ANEXOS_POR_ENVIO, TAMANHO_MAXIMO_ANEXO, TIPOS_ANEXO, type AnexoEnviado } from "@/lib/caixa/anexos";
import { recadoDoBanco } from "@/lib/comprovantes/recado";
import { caminhoDoComprovante, ehTipoVenda, MAX_PARCELAS } from "@/lib/comprovantes/rotulos";
import { comprovanteParecido } from "@/lib/data/comprovantes";
import { lerTudo } from "@/lib/data/consulta";
import type { AppRole } from "@/lib/roles";
import { lerValor } from "@/lib/sangrias/rotulos";
import { createClient } from "@/lib/supabase/server";
import { ehData, hojeBrasil } from "@/lib/validacao/datas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROTA = "/comprovantes";
const ROTA_CONFERENCIA = "/financeiro/comprovantes";
// cadastro (loja) e conferência (financeiro) mostram o mesmo comprovante: atualiza as duas telas
const revalidar = (id?: string) => {
  revalidatePath(ROTA);
  revalidatePath(ROTA_CONFERENCIA);
  if (id) {
    revalidatePath(`${ROTA}/${id}`);
    revalidatePath(`${ROTA_CONFERENCIA}/${id}`);
  }
};
/** O contador abre a conferência só para ver. */
const QUEM_CONFERE: readonly AppRole[] = ["admin", "financeiro"];

export type EstadoComprovante = { erro?: string; erros?: Record<string, string>; id?: string; parecido?: string };
export type EstadoAcao = { erro?: string; ok?: string };

const texto = (fd: FormData, nome: string) => {
  const v = fd.get(nome);
  return typeof v === "string" ? v.trim() : "";
};

/**
 * 1º passo do cadastro: grava o comprovante e devolve o id. O navegador então envia o anexo direto ao Storage
 * (comprovantes/<id>/) e chama registrarAnexos. O banco carimba quem cadastrou e confere se pode na loja.
 * Se já existe um igual (mesma loja, data, cliente e valor), pergunta antes de gravar outro.
 */
export async function cadastrarComprovante(_prev: EstadoComprovante, fd: FormData): Promise<EstadoComprovante> {
  const sessao = await sessaoPara(ROTA);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const erros: Record<string, string> = {};
  const branch_id = texto(fd, "branch_id");
  const tipo = texto(fd, "tipo");
  const empresa = texto(fd, "empresa").slice(0, 160);
  const cliente = texto(fd, "cliente").replace(/\s+/g, " ").slice(0, 160);
  const valor = lerValor(texto(fd, "valor"));
  const parcelas = Number.parseInt(texto(fd, "parcelas"), 10);
  const data_compra = texto(fd, "data_compra");
  const numero_venda = texto(fd, "numero_venda").slice(0, 40) || null;
  const observacao = texto(fd, "observacao").slice(0, 1000) || null;
  const mesmoAssim = texto(fd, "mesmo_assim") === "sim";
  const hoje = hojeBrasil();
  if (!UUID.test(branch_id)) erros.branch_id = "Escolha a filial.";
  if (!ehTipoVenda(tipo)) erros.tipo = "Escolha convênio ou crediário.";
  if (tipo === "convenio" && empresa.length < 2) erros.empresa = "Informe a empresa do convênio.";
  if (cliente.length < 2) erros.cliente = "Informe o nome do cliente.";
  if (valor === null) erros.valor = "Informe o total da venda (ex.: 48,21).";
  else if (valor >= 1_000_000) erros.valor = "Valor alto demais: confira.";
  if (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > MAX_PARCELAS) erros.parcelas = `De 1 a ${MAX_PARCELAS} parcelas.`;
  if (!ehData(data_compra)) erros.data_compra = "Informe a data da compra.";
  else if (data_compra > hoje) erros.data_compra = "A compra não pode ser no futuro.";
  if (Object.keys(erros).length) return { erro: "Confira os campos destacados.", erros };

  const novo = {
    branch_id,
    tipo,
    empresa: tipo === "convenio" ? empresa : empresa || null,
    cliente,
    valor: valor!,
    parcelas,
    data_compra,
    numero_venda,
    observacao,
  };
  if (!mesmoAssim) {
    let parecido: string | null;
    try {
      parecido = await comprovanteParecido(novo);
    } catch (e) {
      return { erro: recadoDoBanco("comprovantes: procurar repetido", e, "Não consegui conferir se essa venda já foi cadastrada. Nada foi gravado; tente de novo em instantes.") };
    }
    if (parecido) return { erro: "Já existe um comprovante ativo desta loja com a mesma data, cliente e valor.", parecido };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("venda_comprovantes").insert(novo).select("id").single();
  if (error) {
    if (error.code === "23505") return { erro: "Essa venda (loja + nº da venda) já foi cadastrada.", erros: { numero_venda: "Já cadastrada." } };
    if (error.code === "42501" || /row-level security/i.test(error.message)) return { erro: "Você não pode cadastrar comprovante nessa filial." };
    return { erro: recadoDoBanco("comprovantes: cadastrar", error, "Não consegui cadastrar o comprovante agora. Tente de novo em instantes.") };
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "venda_comprovantes", registroId: data.id, novo: { ...novo, mesmo_assim: mesmoAssim || undefined } });
  revalidar();
  return { id: data.id };
}

/** 2º passo: registra os anexos que o navegador já enviou ao Storage. */
export async function registrarAnexos(id: string, lista: AnexoEnviado[]): Promise<EstadoAcao> {
  const sessao = await sessaoPara(ROTA);
  if (!sessao) return { erro: SEM_PERMISSAO };
  if (!UUID.test(id)) return { erro: "Comprovante inválido." };
  if (!Array.isArray(lista) || !lista.length) return { ok: "Nada para registrar." };
  if (lista.length > MAX_ANEXOS_POR_ENVIO) return { erro: `No máximo ${MAX_ANEXOS_POR_ENVIO} arquivos por vez.` };
  for (const a of lista) {
    if (typeof a?.caminho !== "string" || !caminhoDoComprovante(id, a.caminho)) return { erro: "Arquivo fora da pasta deste comprovante." };
    if (typeof a.mime !== "string" || !(TIPOS_ANEXO as readonly string[]).includes(a.mime)) return { erro: "Tipo de arquivo não aceito." };
    if (!(Number(a.tamanho) > 0 && Number(a.tamanho) <= TAMANHO_MAXIMO_ANEXO)) return { erro: "Arquivo com tamanho inválido." };
  }
  const supabase = await createClient();
  // o mesmo envio pode chegar duas vezes (a resposta se perdeu): o que já está registrado fica como está
  const { error } = await supabase.from("venda_comprovante_anexos").upsert(
    lista.map((a) => ({
      comprovante_id: id,
      nome: String(a.nome).trim().slice(0, 160) || "comprovante",
      storage_path: a.caminho,
      mime: a.mime,
      tamanho: Number(a.tamanho),
      enviado_por: sessao.id,
      enviado_por_nome: sessao.nome,
    })),
    { onConflict: "storage_path", ignoreDuplicates: true },
  );
  if (error) {
    // sem código, o banco nem respondeu: pode ter gravado, então o arquivo fica
    if (error.code) await supabase.storage.from(BUCKET_ANEXOS_CAIXA).remove(lista.map((a) => a.caminho));
    return { erro: recadoDoBanco("comprovantes: registrar anexo", error, "Não consegui registrar o anexo. Envie de novo.") };
  }
  revalidar(id);
  return { ok: "Anexo enviado." };
}

/** Cancela com motivo (quem cadastrou ou o financeiro). O cadastro não se edita: para corrigir, cancela e cadastra de novo. */
export async function cancelarComprovante(id: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const financeiro = await sessaoPara(ROTA_CONFERENCIA, QUEM_CONFERE);
  const sessao = financeiro ?? (await sessaoPara(ROTA));
  if (!sessao) return { erro: SEM_PERMISSAO };
  if (!UUID.test(id)) return { erro: "Comprovante inválido." };
  const motivo = texto(fd, "motivo").slice(0, 500);
  if (motivo.length < 5) return { erro: "Conte o motivo do cancelamento (pelo menos 5 letras)." };
  const supabase = await createClient();
  let alterar = supabase.from("venda_comprovantes").update({ situacao: "cancelado", motivo_cancelamento: motivo }).eq("id", id).eq("situacao", "ativo");
  // administrador com o Financeiro bloqueado age como a loja: só no que ele mesmo cadastrou
  if (!financeiro) alterar = alterar.eq("criada_por", sessao.id);
  const { data, error } = await alterar.select("id").maybeSingle();
  if (error) return { erro: recadoDoBanco("comprovantes: cancelar", error, "Não consegui cancelar agora. Tente de novo em instantes.") };
  if (!data) return { erro: "Você não pode cancelar este comprovante (ou ele já foi cancelado)." };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "inativar", entidade: "venda_comprovantes", registroId: id, anterior: { situacao: "ativo" }, novo: { situacao: "cancelado", motivo } });
  revalidar(id);
  return { ok: "Comprovante cancelado." };
}

/**
 * Conferência de um comprovante (financeiro): conferido (observação opcional), com problema (o que a loja precisa
 * corrigir, obrigatório) ou desfazer (volta para a conferir). O banco confere quem pode e carimba quem conferiu.
 */
export async function conferirComprovante(id: string, _prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const sessao = await sessaoPara(ROTA_CONFERENCIA, QUEM_CONFERE);
  if (!sessao) return { erro: SEM_PERMISSAO };
  if (!UUID.test(id)) return { erro: "Comprovante inválido." };
  const acao = texto(fd, "acao");
  const nota = texto(fd, "nota").slice(0, 500);
  let patch: { conferencia: string; conferencia_obs?: string | null };
  if (acao === "conferir") patch = { conferencia: "conferido", conferencia_obs: nota || null };
  else if (acao === "problema") {
    if (nota.length < 5) return { erro: "Conte qual é o problema (ex.: sem assinatura do cliente, valor diferente do cupom)." };
    patch = { conferencia: "divergente", conferencia_obs: nota };
  } else if (acao === "desfazer") patch = { conferencia: "pendente" };
  else return { erro: "Ação inválida." };

  const supabase = await createClient();
  const { data: antes, error: erroAntes } = await supabase.from("venda_comprovantes").select("conferencia, conferencia_obs").eq("id", id).maybeSingle();
  if (erroAntes) return { erro: recadoDoBanco("comprovantes: ler antes de conferir", erroAntes, "Não consegui ler o comprovante agora. Nada foi alterado; tente de novo.") };
  const { data, error } = await supabase.from("venda_comprovantes").update(patch).eq("id", id).eq("situacao", "ativo").select("conferencia").maybeSingle();
  if (error) return { erro: recadoDoBanco("comprovantes: conferir", error, "Não consegui gravar a conferência agora. Tente de novo em instantes.") };
  if (!data) return { erro: "Este comprovante não pode ser conferido (foi cancelado?)." };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "venda_comprovantes", registroId: id, anterior: antes ?? undefined, novo: { conferencia: data.conferencia, conferencia_obs: patch.conferencia_obs ?? null } });
  revalidar(id);
  return { ok: acao === "conferir" ? "Comprovante conferido." : acao === "problema" ? "Problema apontado: a loja vê o aviso e corrige anexando o arquivo certo." : "Conferência desfeita: voltou para a conferir." };
}

/** Conferência em lote: marca como conferidos os escolhidos que ainda estão a conferir e têm anexo. */
export async function conferirComprovantes(_prev: EstadoAcao, fd: FormData): Promise<EstadoAcao> {
  const sessao = await sessaoPara(ROTA_CONFERENCIA, QUEM_CONFERE);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const ids = [...new Set(fd.getAll("ids").filter((v): v is string => typeof v === "string" && UUID.test(v)))];
  if (!ids.length) return { erro: "Marque pelo menos um comprovante." };
  if (ids.length > 200) return { erro: "No máximo 200 por vez." };
  const supabase = await createClient();
  // só os que têm anexo: conferir sem ver o comprovante não vale
  let validos: string[];
  try {
    const comAnexo = await lerTudo((de, ate) => supabase.from("venda_comprovante_anexos").select("comprovante_id").in("comprovante_id", ids).order("id").range(de, ate));
    validos = [...new Set(comAnexo.map((a) => a.comprovante_id))];
  } catch (e) {
    return { erro: recadoDoBanco("comprovantes: ver quais têm anexo", e, "Não consegui ver quais têm anexo. Nada foi conferido; tente de novo em instantes.") };
  }
  if (!validos.length) return { erro: "Nenhum dos marcados tem anexo." };
  const { data, error } = await supabase
    .from("venda_comprovantes")
    // sem observação: limpa o problema apontado antes (a loja já corrigiu)
    .update({ conferencia: "conferido", conferencia_obs: null })
    .in("id", validos)
    .eq("situacao", "ativo")
    .eq("conferencia", "pendente")
    .select("id");
  if (error) return { erro: recadoDoBanco("comprovantes: conferir em lote", error, "Não consegui conferir agora. Tente de novo em instantes.") };
  const n = data?.length ?? 0;
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "venda_comprovantes", novo: { conferidos_em_lote: (data ?? []).map((c) => c.id) } });
  revalidar();
  const fora = ids.length - n;
  return { ok: `${n === 1 ? "1 comprovante conferido" : `${n} comprovantes conferidos`}${fora ? ` · ${fora} ficaram de fora (sem anexo ou já mudaram)` : ""}.` };
}
