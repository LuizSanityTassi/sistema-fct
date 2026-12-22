"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ResultadoAcao } from "@/components/layout/confirmar-acao";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { sessaoDoRh } from "@/lib/rh/acesso";
import { caminhoArquivo } from "@/lib/rh/arquivos";
import { apagarDocumento, guardarDocumento, lerDocumento, SEM_CONFIRMACAO } from "@/lib/rh/guardar-arquivo";
import { createClient } from "@/lib/supabase/server";
import { Constants } from "@/lib/supabase/types";

export type EstadoArquivo = {
  erro?: string;
  erros?: Record<string, string>;
  ok?: string;
};

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

function errosDoZod(e: z.ZodError) {
  const { fieldErrors } = z.flattenError(e);
  const erros: Record<string, string> = {};
  for (const [campo, mensagens] of Object.entries(fieldErrors)) {
    const primeira = (mensagens as string[] | undefined)?.[0];
    if (primeira) erros[campo] = primeira;
  }
  return erros;
}

const esquemaDocumento = z.object({
  categoria: z.enum(Constants.public.Enums.document_category, { error: "Escolha a categoria." }),
  nome: z.string().trim().max(120, "Máximo de 120 caracteres.").optional(),
  descricao: z.string().trim().max(500, "Máximo de 500 caracteres.").optional(),
  data_documento: z.iso.date({ error: "Data inválida." }).optional(),
});

/** Envia um documento para o Storage privado e registra na ficha. Só admin/RH. */
export async function enviarDocumento(employeeId: string, _prev: EstadoArquivo, fd: FormData): Promise<EstadoArquivo> {
  const sessao = await sessaoDoRh("/rh/documentos");
  if (!sessao) return { erro: SEM_PERMISSAO };

  const r = esquemaDocumento.safeParse({
    categoria: texto(fd, "categoria"),
    nome: texto(fd, "nome"),
    descricao: texto(fd, "descricao"),
    data_documento: texto(fd, "data_documento"),
  });
  const erros = r.success ? {} : errosDoZod(r.error);
  const { arquivo, erro: erroArquivo, descartar } = await lerDocumento(fd, { obrigatorio: true });
  if (erroArquivo) erros.arquivo = erroArquivo;
  if (!r.success || !arquivo) return { erro: "Confira os campos destacados.", erros };

  const supabase = await createClient();
  const caminho = caminhoArquivo(employeeId, arquivo.name);
  if (!(await guardarDocumento(supabase, caminho, arquivo))) return { erro: "Não foi possível guardar o arquivo. Tente de novo." };

  const registro = {
    employee_id: employeeId,
    categoria: r.data.categoria,
    nome: r.data.nome ?? arquivo.name,
    descricao: r.data.descricao ?? null,
    data_documento: r.data.data_documento ?? null,
    storage_path: caminho,
    uploaded_by: sessao.id,
    assinatura: fd.get("para_assinatura") === "on" ? ("aguardando" as const) : null,
  };
  const { data: criado, error } = await supabase.from("employee_documents").insert(registro).select("id").single();
  if (error) {
    console.error("[rh/documentos] registrar:", mensagemDoErro(error));
    if (!error.code) return { erro: SEM_CONFIRMACAO };
    await apagarDocumento(supabase, caminho);
    return { erro: "Não foi possível registrar o documento. Tente de novo." };
  }
  await descartar();

  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "criar",
    entidade: "employee_documents",
    registroId: criado.id,
    novo: { employee_id: employeeId, categoria: registro.categoria, nome: registro.nome, data_documento: registro.data_documento, assinatura: registro.assinatura },
  });
  revalidatePath(`/rh/funcionarios/${employeeId}`);
  revalidatePath("/rh/documentos");
  revalidatePath("/rh/assinaturas");
  return { ok: registro.assinatura ? "Documento enviado para o gerente colher a assinatura." : "Documento enviado." };
}

/** O gerente (ou RH) devolve o documento assinado: o arquivo vai para a pasta do funcionário e aparece na ficha. */
export async function devolverAssinado(documentoId: string, employeeId: string, _prev: EstadoArquivo, fd: FormData): Promise<EstadoArquivo> {
  if (!(await sessaoPara("/rh/assinaturas"))) return { erro: SEM_PERMISSAO };
  const { arquivo, erro: erroArquivo, descartar } = await lerDocumento(fd, { obrigatorio: true });
  if (!arquivo) return { erro: erroArquivo };
  const supabase = await createClient();
  const caminho = caminhoArquivo(employeeId, arquivo.name, "assinados");
  if (!(await guardarDocumento(supabase, caminho, arquivo))) return { erro: "Não foi possível guardar o arquivo. Confira se o funcionário é da sua filial e tente de novo." };
  const { error } = await supabase.rpc("rh_documento_devolver_assinado", { p_documento: documentoId, p_caminho: caminho });
  if (error) {
    if (!error.code) return { erro: SEM_CONFIRMACAO };
    await apagarDocumento(supabase, caminho);
    if (error.code === "P0001") return { erro: error.message }; // já devolvido, removido ou de outra filial: a frase vem do banco
    console.error("[rh/documentos] devolver assinado:", mensagemDoErro(error));
    return { erro: "Não foi possível registrar o documento assinado. Tente de novo." };
  }
  await descartar();
  revalidatePath(`/rh/funcionarios/${employeeId}`);
  revalidatePath("/rh/documentos");
  revalidatePath("/rh/assinaturas");
  return { ok: "Documento assinado guardado na ficha." };
}

/** Exclusão lógica do documento (o arquivo fica guardado). Só admin/RH. */
export async function removerDocumento(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoDoRh("/rh/documentos");
  if (!sessao) return { erro: SEM_PERMISSAO };
  const id = String(fd.get("id") ?? "");
  const supabase = await createClient();
  const { data: doc, error: erroLeitura } = await supabase
    .from("employee_documents")
    .select("id, employee_id, nome, categoria")
    .eq("id", id)
    .maybeSingle();
  if (erroLeitura) return { erro: "Não consegui consultar o documento agora. Tente de novo." };
  if (!doc) return { erro: "Documento não encontrado (pode já ter sido removido)." };
  // com a RLS, alterar o que não se pode ver não dá erro: só não muda nada
  const { data: removido, error } = await supabase.from("employee_documents").update({ ativo: false }).eq("id", id).select("id");
  if (error || !removido.length) return { erro: "Não consegui remover o documento. Nada foi alterado." };
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "inativar",
    entidade: "employee_documents",
    registroId: id,
    anterior: { nome: doc.nome, categoria: doc.categoria, ativo: true },
    novo: { ativo: false },
  });
  revalidatePath(`/rh/funcionarios/${doc.employee_id}`);
  revalidatePath("/rh/documentos");
}
