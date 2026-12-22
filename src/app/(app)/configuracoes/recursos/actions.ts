"use server";

import { revalidatePath } from "next/cache";
import type { ResultadoAcao } from "@/components/layout/confirmar-acao";
import { FORA_DA_AUDITORIA, registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { chaveDoRecurso, ehRecurso, RECURSOS } from "@/lib/recursos";
import { createClient } from "@/lib/supabase/server";

/** Liga ou desliga um recurso para o portal inteiro. Só administrador (o banco confere de novo). */
export async function mudarRecurso(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoPara("/configuracoes/recursos", ["admin"]);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const recurso = fd.get("recurso");
  if (!ehRecurso(recurso)) return { erro: "Recurso inválido. Atualize a página." };
  const ligado = fd.get("ligar") === "sim";
  const supabase = await createClient();
  const { error } = await supabase
    .from("sistema_config")
    .upsert({ chave: chaveDoRecurso(recurso), valor: { ligado }, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() });
  if (error) {
    console.error("[recursos] não gravou:", mensagemDoErro(error));
    return { erro: "Não foi possível salvar. Tente de novo." };
  }
  const registrou = await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "sistema_config", novo: { recurso: RECURSOS[recurso].nome, ligado } });
  revalidatePath("/", "layout");
  if (!registrou) return { erro: FORA_DA_AUDITORIA };
}
