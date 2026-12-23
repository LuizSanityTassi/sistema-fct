"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { SEM_PERMISSAO, sessaoPara } from "@/lib/auth/session";
import { credenciaisTrier, motivoSemTrier } from "@/lib/integracoes/segredos";
import { createClient } from "@/lib/supabase/server";
import { ehData } from "@/lib/validacao/datas";
import { coletarVendas, ehRelatorioVendas, naoTentados, ontemNoBrasil, pedidosDoPeriodo, pedidosPendentes } from "@/lib/vendas/coleta";
import { relerColetas } from "@/lib/vendas/leitura";

/** A busca em andamento, de uma rodada para a outra: o que foi pedido, quando começou e o que já deu. */
type BuscaEmCurso = { pedido: string; desde: string; lidos: number; vazios: number; erros: number; avisos: string[]; trocas: string[] };
export type EstadoBuscaVendas = { erro?: string; ok?: string; avisos?: string[]; restantes?: number; rodada?: number; busca?: BuscaEmCurso };

const DIAS_MAX = 800;
const quemRoda = () => sessaoPara("/vendas/robo", ["admin"]);

/**
 * Busca no Trier os relatórios marcados do período (todas as filiais) e já lê cada um. Pula o que já foi lido (a não ser
 * com "buscar de novo"). Faz o que couber em ~4,5 min e devolve quantos faltam: a tela chama de novo sozinha até
 * acabar. As rodadas seguintes continuam a mesma busca: cada relatório vai ao Trier uma vez só.
 */
export async function buscarVendasAgora(prev: EstadoBuscaVendas, fd: FormData): Promise<EstadoBuscaVendas> {
  const sessao = await quemRoda();
  if (!sessao) return { erro: SEM_PERMISSAO };
  const de = String(fd.get("de") ?? "");
  const ate = String(fd.get("ate") ?? "");
  if (!ehData(de) || !ehData(ate)) return { erro: "Escolha o período." };
  if (ate < de) return { erro: "A data final vem antes da inicial." };
  if (ate > ontemNoBrasil()) return { erro: "Vai até ontem no máximo: o dia de hoje ainda não fechou." };
  if ((Date.parse(ate) - Date.parse(de)) / 86_400_000 + 1 > DIAS_MAX) return { erro: `Período de no máximo ${DIAS_MAX} dias por busca.` };
  const relatorios = fd.getAll("relatorio").map(String).filter(ehRelatorioVendas);
  if (!relatorios.length) return { erro: "Marque pelo menos um relatório." };
  const forcar = fd.get("forcar") === "1";
  const pedido = JSON.stringify([de, ate, relatorios, forcar]);
  const emCurso = prev.restantes && prev.busca?.pedido === pedido && !Number.isNaN(Date.parse(prev.busca.desde)) ? prev.busca : null;
  const desde = emCurso?.desde ?? new Date().toISOString();
  const supabase = await createClient();
  const cred = await credenciaisTrier(supabase);
  if (!cred.usuario || !cred.senha) return { erro: motivoSemTrier(cred) };
  const todos = pedidosDoPeriodo(de, ate, relatorios);
  const base = forcar ? todos : await pedidosPendentes(supabase, todos);
  const pedidos = emCurso ? await naoTentados(supabase, base, desde) : base;
  if (!pedidos.length && !emCurso) return { ok: "Esse período já foi todo buscado. Marque “buscar de novo” para trazer outra vez." };
  let r;
  try {
    r = await coletarVendas(supabase, cred, pedidos, sessao.id, 265_000);
  } catch (e) {
    return { erro: `O robô não conseguiu entrar no Trier: ${e instanceof Error ? e.message : String(e)}` };
  }
  await registrarAuditoria(supabase, { userId: sessao.id, acao: "criar", entidade: "vendas_coletas", novo: { de, ate, relatorios, ok: r.ok, erros: r.erros.length, faltam: r.restantes.length } });
  revalidatePath("/vendas/robo");
  // a tela mostra a busca inteira, não só a última rodada
  const busca: BuscaEmCurso = {
    pedido,
    desde,
    lidos: (emCurso?.lidos ?? 0) + r.ok,
    vazios: (emCurso?.vazios ?? 0) + r.vazios,
    erros: (emCurso?.erros ?? 0) + r.erros.length,
    avisos: [...(emCurso?.avisos ?? []), ...r.erros.map((e) => `${e.relatorio} ${e.de}${e.de !== e.ate ? ` a ${e.ate}` : ""}: ${e.erro}`)].slice(0, 8),
    trocas: [...(emCurso?.trocas ?? []), ...r.avisos],
  };
  const avisos = [...busca.trocas, ...busca.avisos, ...(busca.erros > busca.avisos.length ? [`… e mais ${busca.erros - busca.avisos.length} erro(s).`] : [])];
  const parou = r.restantes.length > 0 && r.ok + r.vazios === 0;
  if (parou) return { erro: "O Trier não devolveu nenhum relatório nesta rodada.", avisos };
  const fim = busca.erros ? ` Terminou, mas ${busca.erros} não deu certo: veja abaixo.` : " Pronto.";
  return {
    ok: `${busca.lidos} relatório(s) guardado(s) e lido(s)${busca.vazios ? `, ${busca.vazios} sem movimento` : ""}.${r.restantes.length ? ` Faltam ${r.restantes.length}: continuando…` : fim}`,
    avisos,
    restantes: r.restantes.length,
    rodada: (emCurso ? (prev.rodada ?? 0) : 0) + 1,
    busca,
  };
}

/** `parou`: onde a rodada anterior ficou quando o tempo acabou. O clique seguinte no mesmo botão continua dali. */
export type EstadoReler = { erro?: string; ok?: string; avisos?: string[]; parou?: { todas: boolean; coletado_em: string; id: string } };

/** Lê de novo os Excel já guardados (depois de uma correção no leitor), sem ir ao Trier. */
export async function relerVendas(prev: EstadoReler, fd: FormData): Promise<EstadoReler> {
  if (!(await quemRoda())) return { erro: SEM_PERMISSAO };
  const todas = fd.get("todas") === "1";
  const depoisDe = prev.parou?.todas === todas ? prev.parou : null;
  const supabase = await createClient();
  try {
    const r = await relerColetas(supabase, { soNaoLidas: !todas, prazoMs: 250_000, depoisDe });
    revalidatePath("/vendas/robo");
    if (!r.total) return { ok: depoisDe ? "Pronto: não faltava mais nada." : todas ? "Não há Excel guardado para ler de novo." : "Nada para ler: tudo que foi buscado já está lido." };
    const fim = r.faltam ? ` O tempo acabou e faltam ${r.faltam}: clique de novo para continuar de onde parou.` : r.erros.length ? "" : " Pronto.";
    return { ok: `${r.lidas} de ${r.total} busca(s) lida(s).${fim}`, avisos: [...r.avisos, ...r.erros.slice(0, 8)], ...(r.parou && { parou: { todas, ...r.parou } }) };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
}
