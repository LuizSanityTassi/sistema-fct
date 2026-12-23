// Alvarás e licenças das filiais (servidor). Todos que abrem Filiais leem; só o administrador altera (RLS da 0199).
import { lerTudo } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";

const CAMPOS = "id, branch_id, tipo, andamento, numero, emissao, vencimento, observacao, anexo_path, anexo_nome, atualizado_em, atualizado_por:profiles(nome)";

export async function listarDocumentosDaFilial(branchId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("filial_documentos").select(CAMPOS).eq("branch_id", branchId);
  if (error) throw error;
  return data;
}

export type DocumentoFilial = Awaited<ReturnType<typeof listarDocumentosDaFilial>>[number];

/** Painel da rede: todas as filiais (ativas, ou todas) com os documentos de cada uma. */
export async function listarDocumentosDaRede(incluirInativas: boolean) {
  const supabase = await createClient();
  const [filiais, documentos] = await Promise.all([
    lerTudo((de, ate) => {
      let q = supabase.from("branches").select("id, codigo, nome, regional, ativo");
      if (!incluirInativas) q = q.eq("ativo", true);
      return q.order("codigo").order("id").range(de, ate);
    }),
    lerTudo((de, ate) => supabase.from("filial_documentos").select(CAMPOS).order("id").range(de, ate)),
  ]);
  const porFilial = new Map<string, DocumentoFilial[]>();
  for (const doc of documentos) porFilial.set(doc.branch_id, [...(porFilial.get(doc.branch_id) ?? []), doc]);
  return filiais.map((b) => ({ ...b, documentos: porFilial.get(b.id) ?? [] }));
}

export async function obterDocumentoFilial(branchId: string, tipo: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("filial_documentos").select(CAMPOS).eq("branch_id", branchId).eq("tipo", tipo).maybeSingle();
  if (error) throw error;
  return data;
}
