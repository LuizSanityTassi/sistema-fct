import { cache } from "react";
import { FUNCAO_NAO_EXISTE, mensagemDoErro } from "@/lib/data/consulta";
import { ehRecurso, type Recurso } from "@/lib/recursos";
import { createClient } from "@/lib/supabase/server";

/**
 * Recursos ligados em Administração → Recursos. Sem resposta do banco (ou antes da migração 0232) o sistema segue como se todos
 * estivessem desligados, que é o comportamento de sempre; a falha fica no log do servidor.
 */
export const recursosLigados = cache(async (): Promise<ReadonlySet<Recurso>> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("recursos_ligados");
  if (error && error.code !== FUNCAO_NAO_EXISTE) console.error("[recursos] não deu para ler:", mensagemDoErro(error));
  return new Set((data ?? []).filter(ehRecurso));
});

export const recursoLigado = async (r: Recurso) => (await recursosLigados()).has(r);
