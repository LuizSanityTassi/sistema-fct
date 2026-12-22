"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSessao } from "@/lib/auth/session";
import { INICIO_ENCARGOS_OMIE, lancarEncargosMes } from "@/lib/financeiro/encargos-omie";
import { podeLancar } from "@/lib/financeiro/permissoes";
import { createClient } from "@/lib/supabase/server";
import { ehMes } from "@/lib/validacao/datas";

const ESTA_TELA = "/financeiro/caixa-contabil/importar";

/** Lança no Caixa contábil os juros, multas e descontos do mês lidos do Omie pelo robô (um lote, desfazível). */
export async function lancarEncargos(fd: FormData) {
  const sessao = await getSessao();
  const mes = String(fd.get("mes") ?? "");
  const voltar = (q: string) => redirect(`${ESTA_TELA}?${q}`);
  if (!podeLancar(sessao.papel)) voltar(`erro=${encodeURIComponent("Sem permissão para lançar no Caixa contábil.")}`);
  if (!ehMes(mes) || mes < INICIO_ENCARGOS_OMIE.slice(0, 7)) voltar(`erro=${encodeURIComponent("Mês inválido.")}`);
  const supabase = await createClient();
  let r: Awaited<ReturnType<typeof lancarEncargosMes>>;
  try {
    r = await lancarEncargosMes(supabase, sessao.id, mes, sessao.papel === "admin");
  } catch (e) {
    voltar(`encargos=${mes}&erro=${encodeURIComponent(e instanceof Error ? e.message : "falha ao lançar")}`);
    return;
  }
  revalidatePath("/financeiro");
  revalidatePath("/financeiro/lancamentos");
  revalidatePath("/financeiro/importar");
  revalidatePath("/financeiro/caixa-contabil");
  voltar(`encargos=${mes}&inseridos=${r.inseridos}&pulados=${r.pulados}&mes=${mes}${r.lote ? `&lote=${r.lote}` : ""}`);
}
