import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/types";

export type AcaoAuditoria = "criar" | "editar" | "inativar" | "reativar" | "importar" | "excluir" | "convidar" | "exportar" | "senha";

/** Resposta da ação sensível que valeu mas ficou sem registro. */
export const FORA_DA_AUDITORIA = "A mudança valeu, mas não entrou na auditoria. Anote o que você mudou e a hora, e avise quem cuida do sistema.";

type RegistroAuditoria = {
  userId: string;
  acao: AcaoAuditoria;
  /** Nome da tabela/entidade (ex.: "branches"). */
  entidade: string;
  registroId?: string | null;
  anterior?: Record<string, unknown> | null;
  novo?: Record<string, unknown> | null;
};

// Campos que nunca entram na auditoria.
const OCULTAR = new Set(["senha", "password", "token", "created_at", "updated_at"]);

function limpar(obj: Record<string, unknown> | null | undefined): Json {
  if (!obj) return null;
  const saida: Record<string, Json> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (OCULTAR.has(k) || v === undefined) continue;
    saida[k] = v as Json;
  }
  return saida;
}

/** Só as chaves cujo valor mudou, nos dois lados (antes/depois). */
export function diferencas(
  anterior: Record<string, unknown>,
  novo: Record<string, unknown>,
): { anterior: Record<string, unknown>; novo: Record<string, unknown> } {
  const a: Record<string, unknown> = {};
  const n: Record<string, unknown> = {};
  for (const k of Object.keys(novo)) {
    if (JSON.stringify(anterior[k] ?? null) !== JSON.stringify(novo[k] ?? null)) {
      a[k] = anterior[k] ?? null;
      n[k] = novo[k] ?? null;
    }
  }
  return { anterior: a, novo: n };
}

/**
 * Grava o registro de auditoria em nome do usuário logado. Falha não interrompe a operação principal; a resposta diz se gravou,
 * para quem não pode seguir sem o registro. Quem escreve é o servidor do portal: o banco não aceita registro vindo do login da
 * pessoa, que só é usado onde não há chave de serviço (desenvolvimento).
 */
export async function registrarAuditoria(supabase: SupabaseClient<Database>, r: RegistroAuditoria): Promise<boolean> {
  const { error } = await (createAdminClient() ?? supabase).from("audit_logs").insert({
    user_id: r.userId,
    acao: r.acao,
    entidade: r.entidade,
    registro_id: r.registroId ?? null,
    valor_anterior: limpar(r.anterior),
    valor_novo: limpar(r.novo),
  });
  if (error) console.error("[auditoria] falha ao registrar:", error.message);
  return !error;
}
