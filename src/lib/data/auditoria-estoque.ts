// Auditoria de estoque: a lista. Quem vê o quê fica com o banco (quem audita a loja, quem entrou com o código e o
// gerente da loja).
import type { Tom } from "@/lib/tons";
import { createClient } from "@/lib/supabase/server";

export const SITUACAO_ESTOQUE: Record<string, { rotulo: string; tom: Tom }> = {
  em_andamento: { rotulo: "Em andamento", tom: "info" },
  finalizada: { rotulo: "Finalizada", tom: "sucesso" },
  cancelada: { rotulo: "Cancelada", tom: "neutro" },
};

export async function listarAuditoriasEstoque(o: { soAbertas?: boolean; limite?: number } = {}) {
  const supabase = await createClient();
  let q = supabase
    .from("aud_estoques")
    .select("id, codigo, setor, modo, situacao, criado_por_nome, criado_em, finalizada_em, total_produtos, filial:branches!inner(codigo, nome)")
    .order("criado_em", { ascending: false })
    .limit(o.limite ?? 100);
  if (o.soAbertas) q = q.eq("situacao", "em_andamento");
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}
