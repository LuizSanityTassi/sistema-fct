"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ResultadoAcao } from "@/components/form/usar-acao";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { INICIO_ENCARGOS_OMIE, lancarEncargosMes } from "@/lib/financeiro/encargos-omie";
import { recadoDe } from "@/lib/financeiro/erros";
import { PAPEIS_LANCAR } from "@/lib/financeiro/permissoes";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { createClient } from "@/lib/supabase/server";
import { ehMes } from "@/lib/validacao/datas";

/** Lança no Caixa contábil os juros, multas e descontos do mês lidos do Omie pelo robô (um lote, desfazível). */
export async function lancarEncargos(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoPara("/financeiro/caixa-contabil", PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const mes = String(fd.get("mes") ?? "");
  if (!ehMes(mes) || mes < INICIO_ENCARGOS_OMIE.slice(0, 7)) return { erro: `Escolha um mês a partir de ${rotuloCompetencia(INICIO_ENCARGOS_OMIE.slice(0, 7))}.` };
  const supabase = await createClient();
  let r: Awaited<ReturnType<typeof lancarEncargosMes>>;
  try {
    r = await lancarEncargosMes(supabase, sessao.id, mes, sessao.papel === "admin");
  } catch (e) {
    return { erro: recadoDe(e, "lançar juros e multas do Omie", "Não foi possível lançar. Atualize a página e confira a coluna “Já no caixa” antes de tentar de novo.") };
  }
  revalidatePath("/financeiro");
  revalidatePath("/financeiro/lancamentos");
  revalidatePath("/financeiro/importar");
  revalidatePath("/financeiro/caixa-contabil");
  redirect(`/financeiro/caixa-contabil/importar?encargos=${mes}&inseridos=${r.inseridos}&pulados=${r.pulados}&mes=${mes}${r.lote ? `&lote=${r.lote}` : ""}`);
}
