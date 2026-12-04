"use server";

import { revalidatePath } from "next/cache";
import { getSessao } from "@/lib/auth/session";
import { administraPonto, bancoDeHoras, lerUuid, obterFuncPonto } from "@/lib/data/ponto";
import { obterRegrasBanco, vencimentosDo } from "@/lib/data/ponto-banco";
import { comAdicional, PRAZO_MAXIMO } from "@/lib/ponto/banco-regras";
import { duracao, hojeLocal } from "@/lib/ponto/calculo";
import { mensagemBanco, texto, type EstadoPonto } from "@/lib/ponto/form";
import { createClient } from "@/lib/supabase/server";

const TIPOS = ["compensacao", "pagamento", "ajuste", "saldo_inicial"] as const;

/** "1:30" → 90; "1,5" → 90; "45" (sem separador) → 45 minutos? Não: número inteiro = horas. */
function lerHoras(t: string | undefined): number | null {
  if (!t) return null;
  const s = t.replace(/\s/g, "");
  const hm = /^(\d{1,4}):([0-5]\d)$/.exec(s);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2]);
  const dec = /^\d{1,4}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(",", ".")) : NaN;
  return Number.isFinite(dec) ? Math.round(dec * 60) : null;
}

/** Lançamento manual no banco (compensação, pagamento em folha, ajuste, saldo inicial). Só admin e RH. */
export async function lancarMovimento(employeeId: string, _prev: EstadoPonto, fd: FormData): Promise<EstadoPonto> {
  const sessao = await getSessao();
  if (!administraPonto(sessao)) return { erro: "Só Administrador e RH lançam no banco de horas." };
  const tipo = texto(fd, "tipo") as (typeof TIPOS)[number] | undefined;
  const data = texto(fd, "data");
  const minutos = lerHoras(texto(fd, "horas"));
  const sinal = texto(fd, "sinal") === "-" ? -1 : 1;
  const descricao = texto(fd, "descricao") ?? null;
  const erros: Record<string, string> = {};
  if (!tipo || !TIPOS.includes(tipo)) erros.tipo = "Escolha o tipo.";
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) erros.data = "Informe a data.";
  if (!minutos) erros.horas = "Use H:MM (ex.: 2:30) ou horas decimais (2,5).";
  if (!descricao || descricao.length < 3) erros.descricao = "Explique o lançamento (aparece no histórico).";
  if (descricao && descricao.length > 300) erros.descricao = "Máximo de 300 caracteres.";
  if (Object.keys(erros).length) return { erro: "Confira os campos destacados.", erros };
  const supabase = await createClient();
  const { error } = await supabase.from("ponto_banco_movimentos").insert({ employee_id: employeeId, data: data!, minutos: sinal * minutos!, tipo: tipo!, descricao, registrado_por: sessao.id });
  if (error) return { erro: mensagemBanco(error) };
  revalidatePath("/ponto", "layout");
  return { ok: "Lançamento registrado no banco de horas." };
}

/** Remove um lançamento manual (os de fechamento só saem reabrindo o mês). Só admin e RH. */
export async function removerMovimento(fd: FormData) {
  const sessao = await getSessao();
  if (!administraPonto(sessao)) return;
  const id = lerUuid(texto(fd, "id"));
  if (!id) return;
  const supabase = await createClient();
  await supabase.from("ponto_banco_movimentos").delete().eq("id", id).neq("tipo", "fechamento");
  revalidatePath("/ponto", "layout");
}

// ------------------------------------------------------------------------------------------------ regras e acordos
/** Regras do banco de horas da empresa (prazo, limites, adicional, implantação). Só admin e RH. */
export async function salvarRegrasBanco(_prev: EstadoPonto, fd: FormData): Promise<EstadoPonto> {
  const sessao = await getSessao();
  if (!administraPonto(sessao)) return { erro: "Só Administrador e RH mudam as regras do banco de horas." };
  const tipo = texto(fd, "tipo_acordo") === "coletivo" ? "coletivo" : "individual";
  const prazo = Number(texto(fd, "prazo_meses"));
  const limPos = lerHoras(texto(fd, "limite_positivo") ?? "0");
  const limNeg = lerHoras(texto(fd, "limite_negativo") ?? "0");
  const adicional = Number((texto(fd, "adicional_pct") ?? "").replace(",", "."));
  const vigente = texto(fd, "vigente_desde") ?? null;
  const observacao = texto(fd, "observacao") ?? null;
  const erros: Record<string, string> = {};
  const max = PRAZO_MAXIMO[tipo];
  if (!Number.isInteger(prazo) || prazo < 1 || prazo > max) erros.prazo_meses = `De 1 a ${max} meses no ${tipo === "individual" ? "acordo individual (CLT art. 59 §5)" : "acordo coletivo (CLT art. 59 §2)"}.`;
  if (limPos === null || limPos > 1000 * 60) erros.limite_positivo = "Use H:MM ou horas (ex.: 40).";
  if (limNeg === null || limNeg > 1000 * 60) erros.limite_negativo = "Use H:MM ou horas (ex.: 20).";
  if (!Number.isFinite(adicional) || adicional < 50 || adicional > 200) erros.adicional_pct = "A CLT exige pelo menos 50%.";
  if (vigente && !/^\d{4}-\d{2}-\d{2}$/.test(vigente)) erros.vigente_desde = "Data inválida.";
  if (observacao && observacao.length > 500) erros.observacao = "Máximo de 500 caracteres.";
  if (Object.keys(erros).length) return { erro: "Confira os campos destacados.", erros };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ponto_banco_regras")
    .update({ tipo_acordo: tipo, prazo_meses: prazo, limite_positivo_min: limPos!, limite_negativo_min: limNeg!, adicional_pct: adicional, vigente_desde: vigente, observacao, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() })
    .eq("id", true)
    .select("id");
  if (error) return { erro: mensagemBanco(error) };
  if (!data?.length) return { erro: "Você não tem permissão para esta ação." };
  revalidatePath("/ponto", "layout");
  return { ok: "Regras do banco de horas salvas." };
}

/** Registra (ou corrige) o acordo de banco de horas assinado pelo funcionário. Só admin e RH. */
export async function salvarAcordoBanco(employeeId: string, _prev: EstadoPonto, fd: FormData): Promise<EstadoPonto> {
  const sessao = await getSessao();
  if (!administraPonto(sessao)) return { erro: "Só Administrador e RH registram o acordo." };
  const id = lerUuid(employeeId);
  const tipo = texto(fd, "tipo") === "coletivo" ? "coletivo" : "individual";
  const assinado = texto(fd, "assinado_em");
  const observacao = texto(fd, "observacao") ?? null;
  if (!id) return { erro: "Funcionário inválido." };
  if (!assinado || !/^\d{4}-\d{2}-\d{2}$/.test(assinado)) return { erro: "Informe a data em que foi assinado.", erros: { assinado_em: "Informe a data." } };
  if (assinado > hojeLocal()) return { erro: "A data de assinatura não pode ser no futuro.", erros: { assinado_em: "Data no futuro." } };
  const supabase = await createClient();
  const { error } = await supabase
    .from("ponto_banco_acordos")
    .upsert({ employee_id: id, tipo, assinado_em: assinado, observacao, registrado_por: sessao.id, registrado_em: new Date().toISOString() });
  if (error) return { erro: mensagemBanco(error) };
  revalidatePath("/ponto", "layout");
  return { ok: "Acordo registrado." };
}

export async function removerAcordoBanco(fd: FormData) {
  const sessao = await getSessao();
  if (!administraPonto(sessao)) return;
  const id = lerUuid(texto(fd, "employee_id"));
  if (!id) return;
  const supabase = await createClient();
  await supabase.from("ponto_banco_acordos").delete().eq("employee_id", id);
  revalidatePath("/ponto", "layout");
}

/**
 * Lança "Pago em folha" das horas vencidas do funcionário. O valor é recalculado aqui (não vem da tela), para não
 * pagar duas vezes nem pagar o que não venceu.
 */
export async function pagarVencidas(fd: FormData) {
  const sessao = await getSessao();
  if (!administraPonto(sessao)) return;
  const id = lerUuid(texto(fd, "employee_id"));
  if (!id) return;
  const func = await obterFuncPonto(id);
  if (!func) return;
  const [[b], regras] = await Promise.all([bancoDeHoras([func]), obterRegrasBanco()]);
  const hoje = hojeLocal();
  const v = vencimentosDo(b, regras, hoje);
  if (v.vencidas <= 0) return;
  const supabase = await createClient();
  await supabase.from("ponto_banco_movimentos").insert({
    employee_id: id,
    data: hoje,
    minutos: -v.vencidas,
    tipo: "pagamento",
    descricao: `Horas vencidas do banco (prazo de ${regras.prazoMeses} meses) pagas em folha: ${duracao(v.vencidas)} com ${regras.adicionalPct}% = ${duracao(comAdicional(v.vencidas, regras.adicionalPct))}`,
    registrado_por: sessao.id,
  });
  revalidatePath("/ponto", "layout");
}
