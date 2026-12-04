"use server";

import { revalidatePath } from "next/cache";
import { getSessao } from "@/lib/auth/session";
import { normalizar, validarOrganograma, type NoOrg } from "@/lib/rh/organograma";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/types";

export type ResultadoSalvar = { ok: true; versao: number; nos: NoOrg[] } | { ok: false; erro: string };

/**
 * Salva o organograma como versão nova (nunca sobrescreve). O nome e o cargo das pessoas são relidos do cadastro do
 * RH aqui no servidor; quem não existe mais no cadastro sai da caixa.
 */
export async function salvarOrganograma(entrada: NoOrg[], observacao: string, restauradaDe: number | null): Promise<ResultadoSalvar> {
  const sessao = await getSessao();
  if (sessao.papel !== "admin" && sessao.papel !== "rh") return { ok: false, erro: "Só o Administrador e o RH salvam o organograma." };
  if (!Array.isArray(entrada)) return { ok: false, erro: "Organograma inválido." };
  const nos = normalizar(entrada);
  const problema = validarOrganograma(nos);
  if (problema) return { ok: false, erro: problema };

  const supabase = await createClient();
  const ids = [...new Set(nos.flatMap((n) => n.pessoas.map((p) => p.id)))].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const cadastro = new Map<string, { nome: string; cargo: string | null; filial: string | null }>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase.from("employees").select("id, nome, cargo, filial:branches!employees_branch_id_fkey(codigo)").in("id", ids.slice(i, i + 150));
    if (error) return { ok: false, erro: `Não consegui conferir os funcionários: ${error.message}` };
    for (const e of data ?? []) cadastro.set(e.id, { nome: e.nome, cargo: e.cargo, filial: e.filial?.codigo ?? null });
  }
  const final: NoOrg[] = nos.map((n) => ({ ...n, pessoas: n.pessoas.filter((p) => cadastro.has(p.id)).map((p) => ({ id: p.id, ...cadastro.get(p.id)! })) }));

  const { data, error } = await supabase.rpc("rh_organograma_salvar", {
    p_nos: final as unknown as Json,
    p_observacao: observacao.trim().slice(0, 300) || null,
    p_restaurada_de: restauradaDe && Number.isInteger(restauradaDe) ? restauradaDe : null,
  });
  if (error) return { ok: false, erro: error.code === "42501" ? "Você não tem permissão para salvar o organograma." : error.message };
  revalidatePath("/rh/organograma");
  return { ok: true, versao: data, nos: final };
}
