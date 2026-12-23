"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { recadoDe } from "@/lib/financeiro/erros";
import { PAPEIS_TRAVA } from "@/lib/financeiro/permissoes";
import { createClient } from "@/lib/supabase/server";
import { ehMes } from "@/lib/validacao/datas";

export type EstadoTrava = { erro?: string; ok?: string };

const rotulo = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

function atualizarTelas() {
  revalidatePath("/financeiro/dre");
  revalidatePath("/financeiro/caixa-contabil");
  revalidatePath("/financeiro/lancamentos");
}

/** Trava o mês: a parte contábil dele (DRE, caixa contábil e lançamentos) para de mudar até alguém liberar. */
export async function travarMesContabil(_prev: EstadoTrava, fd: FormData): Promise<EstadoTrava> {
  const sessao = await sessaoPara("/financeiro/dre", PAPEIS_TRAVA);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const mes = String(fd.get("mes") ?? "").trim();
  if (!ehMes(mes)) return { erro: "Escolha o mês." };
  const supabase = await createClient();
  const { error } = await supabase.from("contabil_meses_travados").insert({ competencia: `${mes}-01`, travado_por: sessao.id, travado_por_nome: sessao.nome });
  if (error) return { erro: error.code === "23505" ? `${rotulo(mes)} já estava travado.` : recadoDe(error, "travar o mês", `Não foi possível travar ${rotulo(mes)}. Tente de novo.`) };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "contabil_meses_travados", novo: { competencia: mes, travado: true } });
  atualizarTelas();
  return { ok: `${rotulo(mes)} travado: a DRE, o caixa contábil e os lançamentos desse mês não mudam mais até liberar.` };
}

/** Libera o mês travado (fica registrado quem liberou). */
export async function liberarMesContabil(fd: FormData): Promise<EstadoTrava> {
  const sessao = await sessaoPara("/financeiro/dre", PAPEIS_TRAVA);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const mes = String(fd.get("mes") ?? "").trim();
  if (!ehMes(mes)) return { erro: "Escolha o mês." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("contabil_meses_travados").delete().eq("competencia", `${mes}-01`).select("competencia, travado_por_nome, travado_em");
  if (error) return { erro: recadoDe(error, "liberar o mês", `Não foi possível liberar ${rotulo(mes)}. Tente de novo.`) };
  if (data.length) {
    await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "contabil_meses_travados", anterior: { competencia: mes, travado: true, por: data[0].travado_por_nome, em: data[0].travado_em }, novo: { competencia: mes, travado: false } });
  }
  atualizarTelas();
  return { ok: data.length ? `${rotulo(mes)} liberado: os números dele voltam a poder mudar.` : `${rotulo(mes)} já estava liberado.` };
}
