import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { encerraIncidente, montarSaude, type Integracao, type Sinais } from "@/lib/integracoes/saude";
import type { Database, Json } from "@/lib/supabase/types";
import { dados } from "./consulta";

type Cliente = SupabaseClient<Database>;

/** O retrato de agora. Qualquer leitura que falhar vira exceção: metade do retrato seria lida como "está tudo bem". */
export async function lerSaude(c: Cliente, agora = new Date()): Promise<Integracao[]> {
  const [linhas, sinais] = await Promise.all([dados(c.rpc("robo_saude")), dados(c.rpc("integracoes_sinais"))]);
  return montarSaude(linhas, sinais as unknown as Sinais, agora);
}

export const listarIncidentes = (c: Cliente) =>
  Promise.all([
    dados(c.from("integracao_incidentes").select("*").is("normalizado_em", null).order("aberto_em")),
    dados(c.from("integracao_incidentes").select("*").not("normalizado_em", "is", null).order("normalizado_em", { ascending: false }).limit(20)),
  ]).then(([abertos, encerrados]) => ({ abertos, encerrados }));
export type Incidente = Awaited<ReturnType<typeof listarIncidentes>>["abertos"][number];

export const historicoDaRotina = (c: Cliente, rotina: string) =>
  dados(c.from("robo_execucoes").select("id, iniciada_em, terminada_em, situacao, resumo").eq("rotina", rotina).order("iniciada_em", { ascending: false }).limit(20));

/** Abre, atualiza e encerra os incidentes conforme o retrato (só o servidor grava). */
export async function atualizarIncidentes(admin: Cliente, integracoes: Integracao[]) {
  const itens = integracoes.map((i) => ({ integracao: i.id, nome: i.nome, area: i.area, estado: i.estado, motivo: i.motivo, problema: i.problema, normal: encerraIncidente(i.estado) }));
  const [r] = await dados(admin.rpc("integracao_incidentes_atualizar", { p_itens: itens as unknown as Json }));
  return r;
}
