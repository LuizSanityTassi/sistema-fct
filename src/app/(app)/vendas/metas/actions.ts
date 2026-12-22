"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getSessao } from "@/lib/auth/session";
import { chaveMetaFilial, chaveMetaVendedor, ehTele, metasDoMes, mesmoDia, ultimoDia, vendasPorFilial, vendedoresNoPeriodo } from "@/lib/data/vendas";
import { ehUuid } from "@/lib/data/filiais";
import { chaveMetaInd, ehIndicadorMeta, INDICADORES_META, metasIndicadoresDoMes, realizadoIndicadores, type IndicadorMeta } from "@/lib/data/metas-indicadores";
import { createClient } from "@/lib/supabase/server";
import { ehPrimeiroDiaDoMes } from "@/lib/validacao/datas";

export type EstadoMetas = { erro?: string; ok?: string };

const podeEditar = (papel: string) => papel === "admin" || papel === "financeiro";

/** "12.345,67", "12345,67", "12345.67", "150.000" ou "R$ 1.000" → número; vazio → null; inválido → NaN. */
function lerValor(bruto: string): number | null {
  const s = bruto.replace(/R\$|\s/g, "");
  if (!s) return null;
  const norm = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s;
  const v = Number(norm);
  return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : Number.NaN;
}

/** De onde sai cada chave (filial, televendas, vendedor). */
function alvoDaChave(chave: string): { alvo: "filial" | "televendas" | "vendedor"; branch_id: string | null; vendedor_codigo: number | null } | null {
  if (chave === "televendas") return { alvo: "televendas", branch_id: null, vendedor_codigo: null };
  const [tipo, id] = chave.split(":");
  if (tipo === "filial" && ehUuid(id)) return { alvo: "filial", branch_id: id, vendedor_codigo: null };
  if (tipo === "vendedor" && /^\d+$/.test(id)) return { alvo: "vendedor", branch_id: null, vendedor_codigo: Number(id) };
  return null;
}

async function gravar(mes: string, valores: Map<string, number | null>, quem: string) {
  const supabase = await createClient();
  const salvar = [...valores].flatMap(([chave, valor]) => {
    const a = alvoDaChave(chave);
    return a && valor !== null ? [{ mes, chave, valor, ...a, atualizado_em: new Date().toISOString(), atualizado_por: quem }] : [];
  });
  const apagar = [...valores].filter(([, v]) => v === null).map(([chave]) => chave);
  if (salvar.length) {
    const { error } = await supabase.from("vendas_metas").upsert(salvar, { onConflict: "mes,chave" });
    if (error) return { erro: `Não consegui salvar: ${error.message}` };
  }
  if (apagar.length) {
    const { error } = await supabase.from("vendas_metas").delete().eq("mes", mes).in("chave", apagar);
    if (error) return { erro: `Não consegui apagar as metas em branco: ${error.message}` };
  }
  await registrarAuditoria(supabase, { userId: quem, acao: "editar", entidade: "vendas_metas", novo: { mes, salvas: salvar.length, apagadas: apagar.length } });
  revalidatePath("/vendas", "layout");
  return { salvas: salvar.length, apagadas: apagar.length };
}

/** Salva as metas digitadas na tela (campos "m|<chave>"); campo vazio apaga a meta. */
export async function salvarMetas(_prev: EstadoMetas, fd: FormData): Promise<EstadoMetas> {
  const sessao = await getSessao();
  if (!podeEditar(sessao.papel)) return { erro: "Só o administrador e o financeiro cadastram metas." };
  const mes = String(fd.get("mes") ?? "");
  if (!ehPrimeiroDiaDoMes(mes)) return { erro: "Mês inválido." };
  const atuais = await metasDoMes(mes);
  const valores = new Map<string, number | null>();
  for (const [campo, bruto] of fd.entries()) {
    if (!campo.startsWith("m|") || typeof bruto !== "string") continue;
    const chave = campo.slice(2);
    const v = lerValor(bruto);
    if (Number.isNaN(v)) return { erro: `Valor inválido: “${bruto}”. Use só números (ex.: 150.000,00).` };
    // só grava o que mudou
    if (v === null ? atuais.has(chave) : atuais.get(chave) !== v) valores.set(chave, v);
  }
  if (!valores.size) return { ok: "Nada mudou." };
  const r = await gravar(mes, valores, sessao.id);
  if ("erro" in r) return { erro: r.erro };
  return { ok: [r.salvas && `${r.salvas} ${r.salvas === 1 ? "meta salva" : "metas salvas"}`, r.apagadas && `${r.apagadas} ${r.apagadas === 1 ? "apagada" : "apagadas"}`].filter(Boolean).join(" e ") + "." };
}

/**
 * Preenche as metas em branco da seção com a venda do mês anterior (mês inteiro) + o percentual escolhido,
 * arredondada para centenas. Não mexe no que já tem meta.
 */
export async function preencherMetas(_prev: EstadoMetas, fd: FormData): Promise<EstadoMetas> {
  const sessao = await getSessao();
  if (!podeEditar(sessao.papel)) return { erro: "Só o administrador e o financeiro cadastram metas." };
  const mes = String(fd.get("mes") ?? "");
  if (!ehPrimeiroDiaDoMes(mes)) return { erro: "Mês inválido." };
  const secao = String(fd.get("secao") ?? "");
  const filial = String(fd.get("filial") ?? "");
  const pctTxt = String(fd.get("percentual") ?? "").replace(",", ".").trim();
  const percentual = pctTxt ? Number(pctTxt) : 0;
  if (!Number.isFinite(percentual) || percentual < -90 || percentual > 300) return { erro: "Percentual inválido (ex.: 5 para 5% a mais)." };
  const ini = mesmoDia(mes, 1);
  const [a, m] = ini.split("-").map(Number);
  const fim = `${ini.slice(0, 7)}-${String(ultimoDia(a, m)).padStart(2, "0")}`;
  const fator = 1 + percentual / 100;
  const arred = (v: number) => Math.max(0, Math.round((v * fator) / 100) * 100);
  const atuais = await metasDoMes(mes);
  const base = new Map<string, number>();
  if (secao === "filiais" || secao === "televendas") {
    const lojas = await vendasPorFilial(ini, fim);
    // as centrais do tele (filiais TLV-…) ficam fora da aba Filiais; a meta da rede do tele é a soma delas
    if (secao === "filiais") for (const l of lojas.filter((x) => !ehTele(x))) base.set(chaveMetaFilial(l), l.venda);
    else base.set("televendas", lojas.filter(ehTele).reduce((s, l) => s + l.venda, 0));
  }
  if (secao === "televendas" || secao === "vendedores") {
    for (const v of await vendedoresNoPeriodo(ini, fim)) {
      if (secao === "televendas" ? v.televendas : !v.televendas && v.branchId === filial) base.set(chaveMetaVendedor(v.vendedorCodigo), v.venda);
    }
  }
  const valores = new Map<string, number | null>();
  for (const [chave, venda] of base) if (!atuais.has(chave) && venda > 0) valores.set(chave, arred(venda));
  if (!valores.size) return { ok: "Nenhuma meta em branco com venda no mês anterior para preencher." };
  const r = await gravar(mes, valores, sessao.id);
  if ("erro" in r) return { erro: r.erro };
  return { ok: `${r.salvas} ${r.salvas === 1 ? "meta preenchida" : "metas preenchidas"} com a venda do mês anterior${percentual ? ` ${percentual > 0 ? "+" : "−"} ${Math.abs(percentual)}%` : ""}. Confira e ajuste o que precisar.` };
}

// ---------- metas dos indicadores (CRM, sacola, ticket, alta rentabilidade) ----------

/** Escopo do campo: "rede" ou o id da filial. */
const ehEscopo = (e: string) => e === "rede" || ehUuid(e);

/** Salva as metas dos indicadores (campos "i|<escopo>|<indicador>"); campo vazio apaga a meta. */
export async function salvarMetasIndicadores(_prev: EstadoMetas, fd: FormData): Promise<EstadoMetas> {
  const sessao = await getSessao();
  if (!podeEditar(sessao.papel)) return { erro: "Só o administrador e o financeiro cadastram metas." };
  const mes = String(fd.get("mes") ?? "");
  if (!ehPrimeiroDiaDoMes(mes)) return { erro: "Mês inválido." };
  const atuais = await metasIndicadoresDoMes(mes);
  const salvar: { mes: string; escopo: string; branch_id: string | null; indicador: IndicadorMeta; valor: number; atualizado_em: string; atualizado_por: string }[] = [];
  const apagar: { escopo: string; indicador: IndicadorMeta }[] = [];
  for (const [campo, bruto] of fd.entries()) {
    if (!campo.startsWith("i|") || typeof bruto !== "string") continue;
    const [, escopo, indicador] = campo.split("|");
    if (!ehEscopo(escopo) || !ehIndicadorMeta(indicador)) continue;
    const def = INDICADORES_META.find((i) => i.chave === indicador)!;
    const v = lerValor(bruto.replace("%", ""));
    if (Number.isNaN(v) || (v !== null && v > def.max)) return { erro: `Valor inválido em ${def.titulo}: “${bruto}”.` };
    const atual = atuais.get(chaveMetaInd(escopo, indicador));
    if (v === null) {
      if (atual !== undefined) apagar.push({ escopo, indicador });
    } else if (atual !== v) {
      salvar.push({ mes, escopo, branch_id: escopo === "rede" ? null : escopo, indicador, valor: v, atualizado_em: new Date().toISOString(), atualizado_por: sessao.id });
    }
  }
  if (!salvar.length && !apagar.length) return { ok: "Nada mudou." };
  const supabase = await createClient();
  if (salvar.length) {
    const { error } = await supabase.from("vendas_metas_indicadores").upsert(salvar, { onConflict: "mes,escopo,indicador" });
    if (error) return { erro: `Não consegui salvar: ${error.message}` };
  }
  for (const a of apagar) {
    const { error } = await supabase.from("vendas_metas_indicadores").delete().eq("mes", mes).eq("escopo", a.escopo).eq("indicador", a.indicador);
    if (error) return { erro: `Não consegui apagar a meta em branco: ${error.message}` };
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "vendas_metas_indicadores", novo: { mes, salvas: salvar.length, apagadas: apagar.length } });
  revalidatePath("/vendas", "layout");
  return { ok: [salvar.length && `${salvar.length} ${salvar.length === 1 ? "meta salva" : "metas salvas"}`, apagar.length && `${apagar.length} ${apagar.length === 1 ? "apagada" : "apagadas"}`].filter(Boolean).join(" e ") + "." };
}

/** Preenche as metas em branco dos indicadores (rede e filiais) com o realizado do mês anterior. Não mexe no que já tem meta. */
export async function preencherMetasIndicadores(_prev: EstadoMetas, fd: FormData): Promise<EstadoMetas> {
  const sessao = await getSessao();
  if (!podeEditar(sessao.papel)) return { erro: "Só o administrador e o financeiro cadastram metas." };
  const mes = String(fd.get("mes") ?? "");
  if (!ehPrimeiroDiaDoMes(mes)) return { erro: "Mês inválido." };
  const ini = mesmoDia(mes, 1);
  const [a, m] = ini.split("-").map(Number);
  const fim = `${ini.slice(0, 7)}-${String(ultimoDia(a, m)).padStart(2, "0")}`;
  const [atuais, real] = await Promise.all([metasIndicadoresDoMes(mes), realizadoIndicadores(ini, fim)]);
  const agora = new Date().toISOString();
  const salvar = [{ escopo: "rede", real: real.rede }, ...real.lojas.map((l) => ({ escopo: l.branchId, real: l.real }))].flatMap(({ escopo, real: r }) =>
    INDICADORES_META.flatMap((i) => {
      const v = r[i.chave];
      if (v === null || v <= 0 || atuais.has(chaveMetaInd(escopo, i.chave))) return [];
      const f = 10 ** i.casas;
      return [{ mes, escopo, branch_id: escopo === "rede" ? null : escopo, indicador: i.chave, valor: Math.min(i.max, Math.round(v * f) / f), atualizado_em: agora, atualizado_por: sessao.id }];
    }),
  );
  if (!salvar.length) return { ok: "Nenhuma meta em branco com realizado no mês anterior para preencher." };
  const supabase = await createClient();
  const { error } = await supabase.from("vendas_metas_indicadores").upsert(salvar, { onConflict: "mes,escopo,indicador" });
  if (error) return { erro: `Não consegui salvar: ${error.message}` };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "vendas_metas_indicadores", novo: { mes, preenchidas: salvar.length } });
  revalidatePath("/vendas", "layout");
  return { ok: `${salvar.length} ${salvar.length === 1 ? "meta preenchida" : "metas preenchidas"} com o realizado do mês anterior. Confira e ajuste o que precisar.` };
}
