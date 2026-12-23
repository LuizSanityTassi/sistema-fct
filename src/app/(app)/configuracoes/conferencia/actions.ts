"use server";

import { revalidatePath } from "next/cache";
import type { ResultadoAcao } from "@/components/layout/confirmar-acao";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { dados, mensagemDoErro } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";

/** Refaz a conferência agora. Só lê os módulos e guarda o retrato (o banco confere de novo quem pode). */
export async function conferirAgora(): Promise<ResultadoAcao> {
  if (!(await sessaoPara("/configuracoes/conferencia", ["admin"]))) return { erro: SEM_PERMISSAO };
  try {
    await dados((await createClient()).rpc("conferencia_dados_rodar"));
  } catch (e) {
    console.error("[conferencia] não rodou:", mensagemDoErro(e));
    return { erro: "Não foi possível conferir agora. Tente de novo." };
  }
  revalidatePath("/configuracoes/conferencia");
}
