// Alvarás e licenças das filiais (servidor). Todos que abrem Filiais leem; só o administrador altera (RLS da 0199).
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
  let filiais = supabase.from("branches").select("id, codigo, nome, regional, ativo").order("codigo");
  if (!incluirInativas) filiais = filiais.eq("ativo", true);
  const [f, d] = await Promise.all([filiais, supabase.from("filial_documentos").select(CAMPOS).limit(5000)]);
  if (f.error) throw f.error;
  if (d.error) throw d.error;
  const porFilial = new Map<string, DocumentoFilial[]>();
  for (const doc of d.data) porFilial.set(doc.branch_id, [...(porFilial.get(doc.branch_id) ?? []), doc]);
  return f.data.map((b) => ({ ...b, documentos: porFilial.get(b.id) ?? [] }));
}

export async function obterDocumentoFilial(branchId: string, tipo: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("filial_documentos").select(CAMPOS).eq("branch_id", branchId).eq("tipo", tipo).maybeSingle();
  if (error) throw error;
  return data;
}
