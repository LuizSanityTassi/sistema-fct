import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { lerRetrato } from "@/lib/conferencia/regras";
import type { Database } from "@/lib/supabase/types";
import { dados } from "./consulta";

/** O último retrato da conferência, ou null se ela nunca rodou. */
export async function ultimaConferencia(c: SupabaseClient<Database>) {
  const r = await dados(c.from("conferencia_dados").select("conferida_em, itens").order("conferida_em", { ascending: false }).limit(1).maybeSingle());
  return r && { em: r.conferida_em, itens: lerRetrato(r.itens) };
}
