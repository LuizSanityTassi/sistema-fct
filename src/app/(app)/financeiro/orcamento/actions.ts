"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { ehUuid } from "@/lib/data/filiais";
import { recadoDe } from "@/lib/financeiro/erros";
import { PAPEIS_FINANCEIRO } from "@/lib/financeiro/permissoes";
import { ehGrupoFinanceiro } from "@/lib/financeiro/rotulos";
import { lerNumero } from "@/lib/validacao/numeros";
import { competenciaValida } from "@/lib/rh/competencia";
import { createClient } from "@/lib/supabase/server";
import type { RespostaCelula } from "../caixa-contabil/actions";

const ROTA = "/financeiro/orcamento";
const naoSalvou = (error: unknown) => ({ erro: recadoDe(error, "orçamento", "Não foi possível salvar. Tente de novo.") });

/** Orçado (campo "valor") ou realizado informado (campo "realizado") de categoria × mês. Vazio limpa. */
export async function salvarOrcamento(fd: FormData): Promise<RespostaCelula> {
  const sessao = await sessaoPara(ROTA, PAPEIS_FINANCEIRO);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const grupo = String(fd.get("grupo") ?? "TODOS");
  const categoriaId = String(fd.get("categoria_id") ?? "");
  const competencia = String(fd.get("competencia") ?? "");
  const campo = fd.get("campo") === "realizado" ? "realizado_informado" : "valor";
  const bruto = String(fd.get("valor") ?? "").trim();
  const valor = bruto === "" ? null : lerNumero(bruto);
  if (!(grupo === "TODOS" || ehGrupoFinanceiro(grupo)) || !ehUuid(categoriaId) || !competenciaValida(competencia)) return { erro: "Dados inválidos." };
  if (bruto !== "" && valor === null) return { erro: "Valor inválido." };

  const supabase = await createClient();
  const { data: atual } = await supabase.from("fin_orcamentos").select("*").eq("grupo", grupo).eq("categoria_id", categoriaId).eq("competencia", competencia).maybeSingle();
  const novo = { valor: atual?.valor ?? null, realizado_informado: atual?.realizado_informado ?? null, [campo]: valor === null ? null : Math.abs(valor) };
  if (novo.valor === null && novo.realizado_informado === null) {
    if (atual) {
      const { error } = await supabase.from("fin_orcamentos").delete().eq("id", atual.id);
      if (error) return naoSalvou(error);
    }
  } else {
    const { error } = await supabase.from("fin_orcamentos").upsert({ grupo, categoria_id: categoriaId, competencia, ...novo, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() }, { onConflict: "grupo,categoria_id,competencia" });
    if (error) return naoSalvou(error);
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "fin_orcamentos", novo: { grupo, categoria_id: categoriaId, competencia, campo, valor } });
  revalidatePath(ROTA);
  return { ok: true };
}
