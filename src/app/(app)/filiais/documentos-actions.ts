"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { diferencas, registrarAuditoria } from "@/lib/auditoria";
import { getSessao } from "@/lib/auth/session";
import { ehUuid } from "@/lib/data/filiais";
import { ehAndamento, ehTipoDocumento } from "@/lib/filiais/documentos";
import { BUCKET_DOCUMENTOS, nomeSeguro, validarArquivo } from "@/lib/rh/arquivos";
import { createClient } from "@/lib/supabase/server";
import { ehData } from "@/lib/validacao/datas";

export type EstadoDocumento = { erro?: string; erros?: Record<string, string> };

const texto = (fd: FormData, nome: string, max: number) => {
  const v = fd.get(nome);
  const t = typeof v === "string" ? v.trim() : "";
  return t ? t.slice(0, max) : null;
};
const data = (fd: FormData, nome: string) => {
  const t = texto(fd, nome, 10);
  return t && ehData(t) ? t : null;
};

/** Cadastra ou atualiza um documento da filial (um por tipo). Só administrador (a RLS também barra). */
export async function salvarDocumentoFilial(_prev: EstadoDocumento, fd: FormData): Promise<EstadoDocumento> {
  const sessao = await getSessao();
  if (sessao.papel !== "admin") return { erro: "Só administradores podem alterar alvarás e licenças." };

  const branchId = texto(fd, "branch_id", 40);
  const tipo = texto(fd, "tipo", 40);
  const andamento = texto(fd, "andamento", 40);
  if (!branchId || !ehUuid(branchId) || !ehTipoDocumento(tipo)) return { erro: "Documento inválido." };
  if (!ehAndamento(andamento)) return { erros: { andamento: "Escolha a situação." } };

  const emissao = data(fd, "emissao");
  const vencimento = data(fd, "vencimento");
  const erros: Record<string, string> = {};
  if (texto(fd, "emissao", 10) && !emissao) erros.emissao = "Data inválida.";
  if (texto(fd, "vencimento", 10) && !vencimento) erros.vencimento = "Data inválida.";
  if (emissao && vencimento && vencimento < emissao) erros.vencimento = "O vencimento não pode ser antes da emissão.";
  const arq = validarArquivo(fd.get("anexo"), false);
  if (arq.erro) erros.anexo = arq.erro;
  if (Object.keys(erros).length) return { erros };

  const supabase = await createClient();
  const { data: anterior } = await supabase.from("filial_documentos").select("*").eq("branch_id", branchId).eq("tipo", tipo).maybeSingle();

  let anexo_path = anterior?.anexo_path ?? null;
  let anexo_nome = anterior?.anexo_nome ?? null;
  let novoCaminho: string | null = null;
  if (arq.arquivo) {
    novoCaminho = `filial-documentos/${branchId}/${crypto.randomUUID()}-${nomeSeguro(arq.arquivo.name)}`;
    const { error } = await supabase.storage
      .from(BUCKET_DOCUMENTOS)
      .upload(novoCaminho, await arq.arquivo.arrayBuffer(), { contentType: arq.arquivo.type, upsert: false });
    if (error) return { erro: `Não foi possível enviar o arquivo: ${error.message}` };
    anexo_path = novoCaminho;
    anexo_nome = arq.arquivo.name.slice(0, 200);
  } else if (fd.get("remover_anexo") === "1") {
    anexo_path = null;
    anexo_nome = null;
  }

  const novo = {
    branch_id: branchId,
    tipo,
    andamento,
    numero: texto(fd, "numero", 60),
    emissao,
    vencimento,
    observacao: texto(fd, "observacao", 500),
    anexo_path,
    anexo_nome,
    atualizado_por: sessao.id,
    atualizado_em: new Date().toISOString(),
  };
  const { data: salvo, error } = await supabase.from("filial_documentos").upsert(novo, { onConflict: "branch_id,tipo" }).select("id").single();
  if (error) {
    if (novoCaminho) await supabase.storage.from(BUCKET_DOCUMENTOS).remove([novoCaminho]);
    return { erro: error.code === "42501" ? "Sem permissão para esta operação." : `Não foi possível salvar: ${error.message}` };
  }
  // o arquivo antigo só sai depois que o novo ficou gravado
  if (anterior?.anexo_path && anterior.anexo_path !== anexo_path) await supabase.storage.from(BUCKET_DOCUMENTOS).remove([anterior.anexo_path]);

  const comparar: Record<string, unknown> = { ...novo };
  delete comparar.atualizado_em;
  delete comparar.atualizado_por;
  const dif = anterior ? diferencas(anterior as Record<string, unknown>, comparar) : { anterior: {}, novo: comparar };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: anterior ? "editar" : "criar", entidade: "filial_documentos", registroId: salvo.id, anterior: anterior ? dif.anterior : null, novo: dif.novo });

  revalidatePath(`/filiais/${branchId}`);
  revalidatePath("/filiais/alvaras");
  redirect(`/filiais/${branchId}?aba=documentos&salvo=documento`);
}
