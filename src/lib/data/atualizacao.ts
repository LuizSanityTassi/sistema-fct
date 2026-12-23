import "server-only";
import { descreverFrescor, type Fonte } from "@/lib/integracoes/frescor";
import { createClient } from "@/lib/supabase/server";
import { dados } from "./consulta";

/** De quando é o dado de cada fonte, na ordem pedida; os retornos do banco parados vêm no fim. */
export async function atualizacaoDasFontes(fontes: readonly Fonte[], agora = new Date()) {
  const supabase = await createClient();
  const linhas = await dados(supabase.rpc("dados_atualizacao", { p_fontes: [...fontes] }));
  const ordem = (f: string) => (fontes as readonly string[]).indexOf(f) + 1 || fontes.length + 1;
  return linhas.toSorted((a, b) => ordem(a.fonte) - ordem(b.fonte) || a.fonte.localeCompare(b.fonte, "pt-BR")).map((l) => descreverFrescor(l, agora));
}
