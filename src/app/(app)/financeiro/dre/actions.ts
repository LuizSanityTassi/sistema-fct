"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import type { ResultadoAcao } from "@/components/form/usar-acao";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { FUNCAO_NAO_EXISTE } from "@/lib/data/consulta";
import { valoresGravados } from "@/lib/data/dre-contabil";
import { ehLinhaTrier } from "@/lib/data/dre-trier";
import { ehUuid } from "@/lib/data/filiais";
import { lerConta } from "@/lib/financeiro/conta";
import { comSinalDaConta, ehLinhaDre, ehLinhaRateio, ehMesManual, MESES_MANUAIS, mesmoItemRateio, ROTULO_LINHA, valorDaDigitacao, type LinhaDre } from "@/lib/financeiro/dre-contabil";
import { CHAVE_LEMBRETE_DRE } from "@/lib/financeiro/dre-lembrete";
import { recadoDe } from "@/lib/financeiro/erros";
import { PAPEIS_FINANCEIRO, PAPEIS_LANCAR } from "@/lib/financeiro/permissoes";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { lerValor } from "@/lib/sangrias/rotulos";
import { formatarMoeda, pluralizar } from "@/lib/formatos";
import { createClient } from "@/lib/supabase/server";
import { ehMes } from "@/lib/validacao/datas";

export type EstadoRateio = { erro?: string; ok?: string };

const ROTA = "/financeiro/dre";
const texto = (fd: FormData, nome: string) => {
  const v = fd.get(nome);
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
};

/** Grava (ou troca, se o item já existe no mês, escrito igual ou quase) um valor da empresa para ratear por faturamento. */
export async function salvarRateio(_prev: EstadoRateio, fd: FormData): Promise<EstadoRateio> {
  const sessao = await sessaoPara(ROTA, PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const empresa = texto(fd, "empresa");
  const mes = texto(fd, "mes");
  const item = texto(fd, "item");
  const linha = texto(fd, "linha");
  const valor = lerValor(texto(fd, "valor")); // "59.145" = milhar, como na planilha
  const observacao = texto(fd, "observacao");
  if (!empresa || !ehMes(mes)) return { erro: "Escolha a empresa e o mês." };
  if (item.length < 2 || item.length > 60) return { erro: "Diga o que é o valor (ex.: Despesa financeira)." };
  if (!ehLinhaRateio(linha)) return { erro: "Escolha a conta da DRE." };
  if (valor === null) return { erro: "Informe o valor total do mês (sem sinal, ex.: 59.145,00)." };
  if (observacao.length > 300) return { erro: "Observação com no máximo 300 caracteres." };
  const registro = { empresa, competencia: `${mes}-01`, item, linha, valor: comSinalDaConta(linha, valor), observacao: observacao || null };
  const supabase = await createClient();
  const naoSalvou = (e: unknown) => ({ erro: recadoDe(e, "salvar rateio da DRE", "Não foi possível salvar o rateio. Tente de novo.") });
  const { data: doMes, error: erroAoLer } = await supabase.from("dre_contabil_rateios").select("id, item, linha, valor, observacao").eq("empresa", empresa).eq("competencia", registro.competencia);
  if (erroAoLer) return naoSalvou(erroAoLer);
  const [antes, ...repetidos] = doMes.filter((r) => mesmoItemRateio(r.item, item));
  if (repetidos.length) {
    const nomes = [antes, ...repetidos].map((r) => r.item);
    return { erro: `Este item já aparece ${nomes.length} vezes em ${rotuloCompetencia(mes)} (${nomes.join(", ")}), e todas contam na DRE. Deixe só uma na lista abaixo e salve de novo.` };
  }
  const { data, error } = antes
    ? await supabase.from("dre_contabil_rateios").update(registro).eq("id", antes.id).select("id").maybeSingle()
    : await supabase.from("dre_contabil_rateios").insert(registro).select("id").maybeSingle();
  if (error && error.code !== "23505") return naoSalvou(error);
  // outra pessoa lançou ou tirou o mesmo item entre a leitura e a gravação
  if (!data) return { erro: `Alguém acabou de mexer neste item em ${rotuloCompetencia(mes)}. Atualize a página, confira o valor e salve de novo se precisar.` };
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: antes ? "editar" : "criar",
    entidade: "dre_contabil_rateios",
    registroId: data.id,
    anterior: antes && { item: antes.item, linha: antes.linha, valor: antes.valor, observacao: antes.observacao },
    novo: registro,
  });
  revalidatePath(ROTA);
  return { ok: `${item} rateado entre as filiais${antes ? `, no lugar de ${antes.item} (${formatarMoeda(Math.abs(antes.valor))})` : ""}.` };
}

export async function excluirRateio(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoPara(ROTA, PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const id = texto(fd, "id");
  if (!ehUuid(id)) return { erro: "Rateio não encontrado." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("dre_contabil_rateios").delete().eq("id", id).select("empresa, competencia, item, linha, valor, observacao").maybeSingle();
  if (error) return { erro: recadoDe(error, "tirar rateio da DRE", "Não foi possível tirar o rateio. Tente de novo.") };
  revalidatePath(ROTA);
  if (!data) return { ok: "Este rateio já tinha sido tirado." };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "excluir", entidade: "dre_contabil_rateios", registroId: id, anterior: data });
  return { ok: `${data.item} saiu do rateio de ${rotuloCompetencia(data.competencia.slice(0, 7))}.` };
}

export type EstadoManual = { erro?: string; ok?: string };
type Digitado = { branch: string | null; linha: LinhaDre; mes: string; valor: number; formula: string | null };

/** Grava os meses juntos: ou entram todos, ou nenhum. Sem a função da migração 0330, vai mês a mês e diz o que já entrou se parar. */
async function gravarDigitados(supabase: Awaited<ReturnType<typeof createClient>>, empresa: string, digitados: Digitado[]) {
  const paraOBanco = (p: Digitado) => ({ branch_id: p.branch, linha: p.linha, valor: p.valor, formula: p.formula });
  const { error } = await supabase.rpc("dre_contabil_lancar_manual_meses", { p_empresa: empresa, p_valores: digitados.map((p) => ({ competencia: `${p.mes}-01`, ...paraOBanco(p) })) });
  if (error?.code !== FUNCAO_NAO_EXISTE) return error ? { salvos: [], erro: `${recadoDe(error, "digitar a DRE", "Não foi possível salvar.")} Nada foi salvo.` } : { salvos: digitados };
  const salvos: Digitado[] = [];
  for (const mes of new Set(digitados.map((p) => p.mes))) {
    const doMes = digitados.filter((p) => p.mes === mes);
    const { error } = await supabase.rpc("dre_contabil_lancar_manual", { p_empresa: empresa, p_competencia: `${mes}-01`, p_valores: doMes.map(paraOBanco) });
    if (error) {
      const motivo = recadoDe(error, "digitar a DRE", `Não foi possível salvar ${rotuloCompetencia(mes)}.`);
      const entraram = [...new Set(salvos.map((p) => rotuloCompetencia(p.mes)))].join(", ");
      return { salvos, erro: entraram ? `${motivo} Ficou salvo: ${entraram}. Tente de novo o que falta.` : `${motivo} Nada foi salvo.` };
    }
    salvos.push(...doMes);
  }
  return { salvos };
}

/**
 * O contador digita valores da DRE: campos "v:<filial ou empresa>:<conta>:<aaaa-mm>" (aba Lançar mês e demonstrativo).
 * Grava só o que mudou, marcado como digitado (a importação da planilha não passa por cima).
 */
export async function lancarManual(_prev: EstadoManual, fd: FormData): Promise<EstadoManual> {
  const sessao = await sessaoPara(ROTA, PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const empresa = texto(fd, "empresa");
  if (!empresa) return { erro: "Escolha a empresa." };
  const pedidos: Digitado[] = [];
  for (const [nome, bruto] of fd.entries()) {
    const m = /^v:([0-9a-f-]{36}|empresa):([a-z_]+):(\d{4}-\d{2})$/i.exec(nome);
    if (!m || typeof bruto !== "string") continue;
    const [, filial, linha, mes] = m;
    if (!ehLinhaDre(linha) || !ehMes(mes) || (filial !== "empresa" && !ehUuid(filial))) return { erro: "Campo inválido." };
    // número ou conta ("1.200+350-80"), sem sinal como na planilha ou com o "-" da tela; a conta fica guardada (memória de cálculo)
    const lido = bruto.trim() ? lerConta(bruto.slice(0, 500)) : { valor: 0, conta: null };
    if (!lido) return { erro: `Valor inválido em ${ROTULO_LINHA[linha]} (${mes}): "${bruto}". Use 12.345,67 ou uma conta como 1.200+350-80.` };
    pedidos.push({ branch: filial === "empresa" ? null : filial, linha, mes, valor: Math.round(valorDaDigitacao(linha, bruto, lido.valor) * 100) / 100, formula: lido.conta });
  }
  const motivo = texto(fd, "motivo").slice(0, 500);
  const meses = [...new Set(pedidos.map((p) => p.mes))];
  let atuais: Awaited<ReturnType<typeof valoresGravados>>;
  try {
    atuais = await valoresGravados(empresa, meses);
  } catch (e) {
    return { erro: recadoDe(e, "digitar a DRE", "Não foi possível ler os valores já gravados. Nada foi salvo; tente de novo.") };
  }
  const mudou = pedidos.filter((p) => {
    const antes = atuais.get(`${p.branch ?? ""}|${p.mes}|${p.linha}`);
    return Math.abs(p.valor - (antes?.valor ?? 0)) >= 0.005 || (p.formula ?? null) !== (antes?.formula ?? null);
  });
  if (!mudou.length) return { ok: "Nada mudou." };
  const supabase = await createClient();
  const { salvos, erro } = await gravarDigitados(supabase, empresa, mudou);
  if (salvos.length) {
    await registrarAuditoria(supabase, {
      userId: sessao.id,
      acao: "editar",
      entidade: "dre_contabil",
      novo: { empresa, ...(motivo ? { motivo } : {}), lancamento_manual: salvos.map((p) => ({ ...p, antes: atuais.get(`${p.branch ?? ""}|${p.mes}|${p.linha}`)?.valor ?? 0 })) },
    });
    revalidatePath(ROTA);
  }
  return erro ? { erro } : { ok: `${empresa}: ${pluralizar(salvos.length, "valor alterado", "valores alterados")}.` };
}

/** Troca o valor digitado de uma célula (venda, custo ou devolução) pelo último número do Trier. O histórico é gravado junto, no banco. */
export async function voltarAoTrier(_prev: EstadoManual, fd: FormData): Promise<EstadoManual> {
  const sessao = await sessaoPara(ROTA, PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const [empresa, filial, mes, linha, motivo] = ["empresa", "filial", "mes", "linha", "motivo"].map((k) => texto(fd, k));
  if (!empresa || !ehUuid(filial) || !ehMes(mes) || !ehLinhaTrier(linha)) return { erro: "Valor não encontrado. Atualize a página." };
  if (motivo.length < 5) return { erro: "Escreva o motivo da troca." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dre_voltar_ao_trier", { p_empresa: empresa, p_competencia: `${mes}-01`, p_branch: filial, p_linha: linha, p_motivo: motivo });
  if (error) return { erro: recadoDe(error, "voltar ao número do Trier", "Não foi possível trocar. Nada mudou; tente de novo.") };
  revalidatePath(ROTA);
  return { ok: `${ROTULO_LINHA[linha]} de ${rotuloCompetencia(mes)} voltou ao número do Trier: ${formatarMoeda(data)}.` };
}

/** Uma célula do demonstrativo (clique, digita, Enter ou sai do campo): mesma gravação e mesmas regras de lancarManual. */
export async function salvarCelulaDre(fd: FormData): Promise<{ ok?: true; erro?: string }> {
  const dados = new FormData();
  dados.set("empresa", texto(fd, "empresa"));
  dados.set(`v:${texto(fd, "filial")}:${texto(fd, "linha")}:${texto(fd, "mes")}`, String(fd.get("valor") ?? ""));
  const r = await lancarManual({}, dados);
  return r.erro ? { erro: r.erro } : { ok: true };
}

/**
 * Refaz as contas do plano (devoluções, comissões = Premiação, outras receitas, receita financeira, despesas de pessoal,
 * administrativas, comerciais, outras e financeiras) de um mês liberado a partir dos lançamentos do Omie, filial por
 * filial. A depreciação fica como está.
 */
export async function preencherOmie(fd: FormData): Promise<ResultadoAcao> {
  const sessao = await sessaoPara(ROTA, PAPEIS_LANCAR);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const mes = texto(fd, "mes");
  if (!ehMesManual(mes)) return { erro: `Só dá para preencher pelo Omie ${MESES_MANUAIS.map(rotuloCompetencia).join(" e ")}.` };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dre_contabil_preencher_omie", { p_competencia: `${mes}-01` });
  if (error) return { erro: recadoDe(error, "preencher a DRE pelo Omie", "Não foi possível preencher pelo Omie. Nada mudou na DRE; tente de novo.") };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "dre_contabil", novo: { competencia: mes, preenchido_pelo_omie: data } });
  revalidatePath(ROTA);
  return { ok: `${rotuloCompetencia(mes)}: ${pluralizar(data, "valor preenchido", "valores preenchidos")} pelo Omie.` };
}

export type EstadoLembrete = { erro?: string; ok?: string };

/** Liga/desliga o lembrete no sino e escolhe o dia do mês a partir do qual a DRE do mês anterior conta como atrasada. */
export async function salvarLembreteDre(_prev: EstadoLembrete, fd: FormData): Promise<EstadoLembrete> {
  const sessao = await sessaoPara(ROTA, PAPEIS_FINANCEIRO);
  if (!sessao) return { erro: SEM_PERMISSAO };
  const dia = Number(texto(fd, "dia"));
  const ligado = fd.get("ligado") === "on";
  if (!Number.isInteger(dia) || dia < 1 || dia > 28) return { erro: "Escolha um dia de 1 a 28." };
  const valor = { ligado, dia };
  const supabase = await createClient();
  const { error } = await supabase.from("sistema_config").upsert({ chave: CHAVE_LEMBRETE_DRE, valor, atualizado_por: sessao.id, atualizado_em: new Date().toISOString() });
  if (error) return { erro: recadoDe(error, "lembrete da DRE", "Não foi possível salvar o lembrete. Tente de novo.") };
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "editar", entidade: "sistema_config", novo: { chave: CHAVE_LEMBRETE_DRE, ...valor } });
  revalidatePath("/financeiro/dre/importar");
  return { ok: ligado ? `Lembrete ligado: a partir do dia ${dia}, o sino avisa se a DRE do mês anterior não tiver sido importada.` : "Lembrete desligado." };
}
