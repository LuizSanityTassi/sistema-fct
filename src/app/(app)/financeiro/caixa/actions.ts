"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import { EMPRESAS_CAIXA } from "@/lib/financeiro/rotulos";
import { lerNumero } from "@/lib/validacao/numeros";
import { competenciaValida } from "@/lib/rh/competencia";
import { createClient } from "@/lib/supabase/server";
import { ehData } from "@/lib/validacao/datas";
import type { RespostaCelula } from "../caixa-contabil/actions";

const empresaValida = (e: string) => EMPRESAS_CAIXA.some((x) => x.nome === e);

/** Quem altera os números; o contador só vê. */
const GRAVAM = ["admin", "financeiro"] as const;

function naoSalvou(oque: string, erro: unknown): RespostaCelula {
  console.error(`[caixa] ${oque}:`, mensagemDoErro(erro));
  return { erro: "Não foi possível salvar. Tente de novo." };
}

/** Célula do fluxo mensal: provisão ou realizado informado de uma linha (empresa × mês). Vazio limpa. */
export async function salvarFluxoMensal(fd: FormData): Promise<RespostaCelula> {
  const sessao = await sessaoPara("/financeiro/caixa", GRAVAM);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const grupo = String(fd.get("grupo") ?? "");
  const competencia = String(fd.get("competencia") ?? "");
  const linha = String(fd.get("linha") ?? "").slice(0, 80);
  const campo = fd.get("campo") === "realizado" ? "realizado" : "provisao";
  const bruto = String(fd.get("valor") ?? "").trim();
  const valor = bruto === "" ? null : lerNumero(bruto);
  if (!empresaValida(grupo) || !competenciaValida(competencia) || !linha) return { erro: "Dados inválidos." };
  if (bruto !== "" && valor === null) return { erro: "Valor inválido." };
  const supabase = await createClient();
  const { data: atual, error: naoLeu } = await supabase.from("fin_fluxo_mensal").select("*").eq("grupo", grupo).eq("competencia", competencia).eq("linha", linha).maybeSingle();
  if (naoLeu) return naoSalvou("fin_fluxo_mensal", naoLeu);
  const novo = { provisao: atual?.provisao ?? null, realizado: atual?.realizado ?? null, [campo]: valor };
  const { error } =
    novo.provisao === null && novo.realizado === null
      ? await supabase.from("fin_fluxo_mensal").delete().eq("grupo", grupo).eq("competencia", competencia).eq("linha", linha)
      : await supabase.from("fin_fluxo_mensal").upsert({ grupo, competencia, linha, ...novo, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() }, { onConflict: "grupo,competencia,linha" });
  if (error) return naoSalvou("fin_fluxo_mensal", error);
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "fin_fluxo_mensal", novo: { grupo, competencia, linha, campo, valor } });
  revalidatePath("/financeiro/caixa");
  return { ok: true };
}

/** Campo numérico do fluxo diário (saldos, a receber por forma, overrides, conferência). Vazio limpa. */
export async function salvarFluxoDiario(fd: FormData): Promise<RespostaCelula> {
  const sessao = await sessaoPara("/financeiro/caixa", GRAVAM);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const grupo = String(fd.get("grupo") ?? "");
  const data = String(fd.get("data") ?? "");
  const campo = String(fd.get("campo") ?? "").slice(0, 40);
  const ehTexto = fd.get("tipo") === "texto";
  if (!empresaValida(grupo) || !ehData(data) || !campo) return { erro: "Dados inválidos." };
  const supabase = await createClient();
  const { data: atual, error: naoLeu } = await supabase.from("fin_fluxo_diario").select("*").eq("grupo", grupo).eq("data", data).eq("campo", campo).maybeSingle();
  if (naoLeu) return naoSalvou("fin_fluxo_diario", naoLeu);
  let valor = atual?.valor ?? null;
  let texto = atual?.texto ?? null;
  const bruto = String(fd.get("valor") ?? "").trim();
  if (ehTexto) texto = bruto.slice(0, 300) || null;
  else {
    valor = bruto === "" ? null : lerNumero(bruto);
    if (bruto !== "" && valor === null) return { erro: "Valor inválido." };
  }
  const { error } =
    valor === null && texto === null
      ? await supabase.from("fin_fluxo_diario").delete().eq("grupo", grupo).eq("data", data).eq("campo", campo)
      : await supabase.from("fin_fluxo_diario").upsert({ grupo, data, campo, valor, texto, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() }, { onConflict: "grupo,data,campo" });
  if (error) return naoSalvou("fin_fluxo_diario", error);
  revalidatePath("/financeiro/caixa");
  return { ok: true };
}

/** Inadimplência: atrasado/recebido de tipo × ano × mês. */
export async function salvarInadimplencia(fd: FormData): Promise<RespostaCelula> {
  const sessao = await sessaoPara("/financeiro/analise", GRAVAM);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const tipo = String(fd.get("tipo") ?? "");
  const ano = Number(fd.get("ano"));
  const mes = Number(fd.get("mes"));
  const campo = fd.get("campo") === "recebido" ? "recebido" : "atrasado";
  const bruto = String(fd.get("valor") ?? "").trim();
  const valor = bruto === "" ? null : lerNumero(bruto);
  if (!["crediario", "convenio"].includes(tipo) || !(ano >= 2000 && ano <= 2100) || !(mes >= 1 && mes <= 12)) return { erro: "Dados inválidos." };
  if (bruto !== "" && valor === null) return { erro: "Valor inválido." };
  const supabase = await createClient();
  const { data: atual, error: naoLeu } = await supabase.from("fin_inadimplencia").select("*").eq("tipo", tipo).eq("ano", ano).eq("mes", mes).maybeSingle();
  if (naoLeu) return naoSalvou("fin_inadimplencia", naoLeu);
  const novo = { atrasado: atual?.atrasado ?? null, recebido: atual?.recebido ?? null, [campo]: valor === null ? null : Math.abs(valor) };
  const { error } =
    novo.atrasado === null && novo.recebido === null
      ? await supabase.from("fin_inadimplencia").delete().eq("tipo", tipo).eq("ano", ano).eq("mes", mes)
      : await supabase.from("fin_inadimplencia").upsert({ tipo, ano, mes, ...novo, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() }, { onConflict: "tipo,ano,mes" });
  if (error) return naoSalvou("fin_inadimplencia", error);
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "fin_inadimplencia", novo: { tipo, ano, mes, campo, valor } });
  revalidatePath("/financeiro/analise");
  return { ok: true };
}
