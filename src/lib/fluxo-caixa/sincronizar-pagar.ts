// Sincronização do "a pagar" do fluxo de caixa direto do Omie (no lugar de exportar o relatório e importar à mão).
// Mesmas regras do script que atualizava a planilha: contas a pagar EM ABERTO (valor em aberto, sem canceladas nem
// liquidadas) pela DATA DE PREVISÃO. Cada janela (um mês) é lida inteira e só então troca o que estava gravado; se o
// número de títulos lidos não bater com o total que o Omie informa, nada é gravado. Só leitura no Omie; a gravação é
// feita pela função fin_fluxo_sincronizar_pagar (migração 0219), que só a chave de serviço executa.
// Dias anteriores a hoje nunca são tocados. A virada de sábado/domingo/feriado para o próximo dia útil é feita na leitura.
import type { SupabaseClient } from "@supabase/supabase-js";
import { categoriasComGrupoOmie, EMPRESAS_OMIE, OmieErro, pagarPorPrevisaoOmie, type Chaves, type EmpresaOmie, type TituloPagarAberto } from "@/lib/conciliacao/omie-api";
import { br, diaBrasil, somarDias } from "@/lib/financeiro/caixa-omie";
import { chavesOmieServico } from "@/lib/integracoes/segredos";
import type { Database } from "@/lib/supabase/types";

type Cliente = SupabaseClient<Database>;
export type LinhaPagarOmie = { data: string; grupo: string; categoria: string; valor: number };
type CadastroCategorias = Map<string, { categoria: string; grupo: string }>;

const EMPRESAS: EmpresaOmie[] = ["varela", "nazario"];
const NOME_FLUXO: Record<EmpresaOmie, "VARELA" | "NAZÁRIO"> = { varela: "VARELA", nazario: "NAZÁRIO" };
/** Até onde o fluxo olha para a frente (o mensal usa o ano inteiro; o importado chegava a 20 meses). */
export const MESES_A_FRENTE = 24;
/** A rodada "próximos" refaz hoje + 45 dias; a "completa" percorre o resto aos poucos. */
export const DIAS_PROXIMOS = 45;
const CHAVE_CURSOR = "fluxo_pagar_sync";

const r2 = (v: number) => Math.round(v * 100) / 100;
const dataIso = (dBr?: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(dBr ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
export const fimDoMes = (dia: string) => {
  const [a, m] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};
export class TempoEsgotado extends Error {}

/** Títulos em aberto → soma por dia de previsão, grupo e categoria (rateio por categoria pelos percentuais do Omie). */
export function linhasPagar(movs: TituloPagarAberto[], cats: CadastroCategorias, de: string, ate: string): LinhaPagarOmie[] {
  const soma = new Map<string, LinhaPagarOmie>();
  for (const m of movs) {
    const d = m.detalhes ?? {};
    if (d.cStatus === "CANCELADO" || m.resumo?.cLiquidado === "S") continue;
    const valor = Number(m.resumo?.nValAberto ?? 0);
    const data = dataIso(d.dDtPrevisao);
    if (!(valor > 0) || !data || data < de || data > ate) continue;
    const lista = (m.categorias ?? []).map((c) => ({ cod: String(c.cCodCateg ?? ""), p: Math.max(0, Number(c.nDistrPercentual ?? 0)) })).filter((c) => c.p > 0);
    const total = lista.reduce((t, c) => t + c.p, 0);
    const fatias = total > 0 ? lista.map((c) => ({ cod: c.cod, p: c.p / total })) : [{ cod: String(d.cCodCateg ?? ""), p: 1 }];
    for (const f of fatias) {
      const c = cats.get(f.cod) ?? { categoria: f.cod || "(sem categoria)", grupo: "" };
      const k = `${data}|${c.grupo}|${c.categoria}`;
      const l = soma.get(k) ?? { data, grupo: c.grupo, categoria: c.categoria, valor: 0 };
      l.valor += valor * f.p;
      soma.set(k, l);
    }
  }
  return [...soma.values()].map((l) => ({ ...l, valor: r2(l.valor) })).filter((l) => l.valor > 0).sort((a, b) => a.data.localeCompare(b.data) || b.valor - a.valor);
}

/** Lê a janela inteira de uma empresa; confere o total de títulos com o que o Omie informa. */
async function lerJanela(ch: Chaves, emp: EmpresaOmie, de: string, ate: string, prazo: number) {
  const movs: TituloPagarAberto[] = [];
  let total = 0;
  for (let pagina = 1, paginas = 1; pagina <= paginas; pagina++) {
    if (Date.now() > prazo) throw new TempoEsgotado();
    const r = await pagarPorPrevisaoOmie(ch, emp, br(de), br(ate), pagina);
    paginas = r.paginas;
    total = r.total;
    movs.push(...r.movimentos);
  }
  if (movs.length !== total) throw new OmieErro(`${EMPRESAS_OMIE[emp]} ${br(de)} a ${br(ate)}: li ${movs.length} títulos e o Omie informa ${total}; a janela fica para a próxima rodada.`);
  return movs;
}

/** Janelas de no máximo um mês, de `de` até `ate`. */
export function janelas(de: string, ate: string) {
  const out: [string, string][] = [];
  for (let d = de; d <= ate; d = somarDias(fimDoMes(d), 1)) out.push([d, fimDoMes(d) < ate ? fimDoMes(d) : ate]);
  return out;
}

export type ResultadoSincronia = {
  modo: "proximos" | "completo";
  simulado: boolean;
  feitos: { empresa: string; de: string; ate: string; titulos: number; linhas: number; total: number }[];
  erros: string[];
  proximo?: string | null;
  amostra?: LinhaPagarOmie[];
};

/** Uma rodada: "proximos" (hoje + 45 dias) ou "completo" (o resto até 24 meses, de onde parou). */
export async function sincronizarPagarOmie(admin: Cliente, opt: { modo: "proximos" | "completo"; prazoMs: number; simular?: boolean; empresas?: EmpresaOmie[]; agora?: Date; /** só com simular: lê apenas este período e devolve todas as linhas */ janela?: [string, string] }): Promise<ResultadoSincronia> {
  const prazo = Date.now() + opt.prazoMs;
  const hoje = diaBrasil(opt.agora ?? new Date());
  const fimProximos = somarDias(hoje, DIAS_PROXIMOS);
  const horizonte = fimDoMes(somarDias(hoje, MESES_A_FRENTE * 31));
  const out: ResultadoSincronia = { modo: opt.modo, simulado: !!opt.simular, feitos: [], erros: [] };

  let de = hoje;
  let ate = fimProximos;
  if (opt.modo === "completo") {
    const { data: cfg } = await admin.from("sistema_config").select("valor").eq("chave", CHAVE_CURSOR).maybeSingle();
    const guardado = (cfg?.valor as { proximo?: string } | null)?.proximo;
    de = guardado && guardado > somarDias(fimProximos, 1) && guardado <= horizonte ? guardado : somarDias(fimProximos, 1);
    ate = horizonte;
  }
  if (opt.simular && opt.janela) {
    de = opt.janela[0];
    ate = opt.janela[1];
  }
  const empresas = opt.empresas ?? EMPRESAS;
  const chaves = new Map<EmpresaOmie, Chaves | null>();
  const cadastros = new Map<EmpresaOmie, CadastroCategorias>();
  const parou = new Set<EmpresaOmie>();

  for (const [ini, fim] of janelas(de, ate)) {
    if (Date.now() > prazo - 20_000) break;
    let completa = true;
    for (const emp of empresas) {
      if (parou.has(emp)) {
        completa = false;
        continue;
      }
      try {
        if (!chaves.has(emp)) chaves.set(emp, await chavesOmieServico(admin, emp));
        const ch = chaves.get(emp);
        if (!ch) throw new OmieErro(`${EMPRESAS_OMIE[emp]}: chaves da Omie não configuradas (Administração → Integrações).`);
        if (!cadastros.has(emp)) cadastros.set(emp, await categoriasComGrupoOmie(ch, emp));
        const movs = await lerJanela(ch, emp, ini, fim, prazo - 15_000);
        const linhas = linhasPagar(movs, cadastros.get(emp)!, ini, fim);
        const total = r2(linhas.reduce((t, l) => t + l.valor, 0));
        if (!opt.simular) {
          const { error } = await admin.rpc("fin_fluxo_sincronizar_pagar", { p_empresa: NOME_FLUXO[emp], p_de: ini, p_ate: fim, p_linhas: linhas });
          if (error) throw new Error(`${EMPRESAS_OMIE[emp]}: ${error.message}`);
        } else if (opt.janela) out.amostra = [...(out.amostra ?? []), ...linhas.map((l) => ({ ...l, grupo: `${NOME_FLUXO[emp]} · ${l.grupo}` }))].slice(0, 120);
        else if (!out.amostra && linhas.length) out.amostra = linhas.slice(0, 12);
        out.feitos.push({ empresa: NOME_FLUXO[emp], de: ini, ate: fim, titulos: movs.length, linhas: linhas.length, total });
      } catch (e) {
        completa = false;
        if (e instanceof TempoEsgotado) return out;
        const msg = e instanceof Error ? e.message : String(e);
        out.erros.push(msg);
        // API bloqueada ou sem conexão: não insiste com essa empresa nesta rodada
        if (/bloqueada|conex|consumo|chaves/i.test(msg)) parou.add(emp);
      }
    }
    if (opt.modo === "completo" && completa && !opt.simular) {
      const proximo = fim >= horizonte ? null : somarDias(fim, 1);
      await admin.from("sistema_config").upsert({ chave: CHAVE_CURSOR, valor: { proximo }, atualizado_em: new Date().toISOString() }, { onConflict: "chave" });
      out.proximo = proximo;
    }
    if (!completa && opt.modo === "completo") break; // não pula janela com erro: tenta de novo na próxima rodada
  }
  return out;
}
