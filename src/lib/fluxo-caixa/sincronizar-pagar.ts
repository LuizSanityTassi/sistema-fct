// Sincronização do "a pagar" do fluxo de caixa direto do Omie (no lugar de exportar o relatório e importar à mão).
// Mesmas regras do script que atualizava a planilha: contas a pagar EM ABERTO (valor em aberto, sem canceladas nem
// liquidadas) pela DATA DE PREVISÃO. Cada janela (um mês) é lida inteira e só então troca o que estava gravado; se a
// lista mudar durante a leitura, nada é gravado. Só leitura no Omie; a gravação é feita pela função
// fin_fluxo_sincronizar_pagar (migração 0219), que só a chave de serviço executa.
// Dias anteriores a hoje nunca são tocados. A virada de sábado/domingo/feriado para o próximo dia útil é feita na leitura.
// As empresas andam em separado: a que falha não segura a outra, e a rodada devolve o que ficou de fora.
import type { SupabaseClient } from "@supabase/supabase-js";
import { categoriasComGrupoOmie, OmieErro, pagarPorPrevisaoOmie, type Chaves, type EmpresaOmie, type TituloPagarAberto } from "@/lib/conciliacao/omie-api";
import { dados, mensagemDoErro } from "@/lib/data/consulta";
import { br, diaBrasil, somarDias } from "@/lib/financeiro/caixa-omie";
import { chavesOmieServico } from "@/lib/integracoes/segredos";
import { comRegistro, type ResultadoRodada } from "@/lib/robos/execucao";
import type { Database } from "@/lib/supabase/types";

type Cliente = SupabaseClient<Database>;
export type LinhaPagarOmie = { data: string; grupo: string; categoria: string; valor: number };
type CadastroCategorias = Map<string, { categoria: string; grupo: string }>;
type Janela = [de: string, ate: string];

const EMPRESAS: EmpresaOmie[] = ["varela", "nazario"];
const NOME_FLUXO: Record<EmpresaOmie, "VARELA" | "NAZÁRIO"> = { varela: "VARELA", nazario: "NAZÁRIO" };
/** Até onde o fluxo olha para a frente (o mensal usa o ano inteiro; o importado chegava a 20 meses). */
export const MESES_A_FRENTE = 24;
/** A rodada "próximos" refaz hoje + 45 dias; a "completa" percorre o resto aos poucos. */
export const DIAS_PROXIMOS = 45;
const CHAVE_CURSOR = "fluxo_pagar_sync";
/** Erro que vale para a empresa inteira: não adianta insistir com ela nesta rodada. */
const PARA_A_EMPRESA = /bloquead|conex|consumo|chave|falar com a omie/i;
const MAX_ERROS_SEGUIDOS = 3;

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

/** Lê a janela inteira de uma empresa; confere os títulos com o total que o Omie informa. */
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
  // título que troca de página no meio da leitura vem duas vezes e outro deixa de vir: a quantidade fecha, os códigos não
  const codigos = movs.flatMap((m) => m.detalhes?.nCodTitulo ?? []);
  const repetidos = codigos.length - new Set(codigos).size;
  if (movs.length !== total || repetidos) throw new OmieErro(`a lista do Omie mudou durante a leitura (${movs.length} títulos lidos, ${repetidos} repetidos, de ${total})`);
  return movs;
}

/** Janelas de no máximo um mês, de `de` até `ate`. */
export function janelas(de: string, ate: string) {
  const out: Janela[] = [];
  for (let d = de; d <= ate; d = somarDias(fimDoMes(d), 1)) out.push([d, fimDoMes(d) < ate ? fimDoMes(d) : ate]);
  return out;
}

/** Janelas encostadas viram um período só. */
function juntar(lista: Janela[]) {
  const out: Janela[] = [];
  for (const [de, ate] of [...lista].sort((a, b) => a[0].localeCompare(b[0]))) {
    const ultima = out.at(-1);
    if (ultima && somarDias(ultima[1], 1) === de) ultima[1] = ate;
    else out.push([de, ate]);
  }
  return out;
}

export type Periodo = { empresa: string; de: string; ate: string };
export type ResultadoSincronia = {
  modo: "proximos" | "completo";
  simulado: boolean;
  feitos: (Periodo & { titulos: number; linhas: number; total: number })[];
  /** O que esta rodada tinha de ler e não leu: deu erro ou o tempo acabou. */
  faltaram: Periodo[];
  /** Os motivos, em português. Falta de tempo não entra aqui. */
  erros: string[];
  amostra?: LinhaPagarOmie[];
};

/** Onde a rodada completa está em cada empresa: o próximo dia a ler e os meses que deram erro, para tentar de novo. */
type Posicao = { proximo: string | null; refazer: Janela[] };

async function lerPosicoes(admin: Cliente, inicio: string, horizonte: string): Promise<Record<EmpresaOmie, Posicao>> {
  const cfg = await dados(admin.from("sistema_config").select("valor").eq("chave", CHAVE_CURSOR).maybeSingle());
  // até dezembro de 2026 a posição era uma só para as duas empresas: { proximo }
  const guardado = (cfg?.valor ?? {}) as Partial<Posicao> & Partial<Record<EmpresaOmie, Partial<Posicao>>>;
  const posicao = (emp: EmpresaOmie): Posicao => {
    const p = guardado[emp] ?? { proximo: guardado.proximo };
    const proximo = p.proximo && p.proximo > inicio && p.proximo <= horizonte ? p.proximo : inicio;
    // o mês anotado que já entrou nos próximos 45 dias é da outra rodada; o que vem depois da posição será lido de qualquer jeito
    const refazer = (p.refazer ?? []).filter(([, ate]) => ate >= inicio && ate < proximo).map(([de, ate]): Janela => [de > inicio ? de : inicio, ate]);
    return { proximo, refazer };
  };
  return { varela: posicao("varela"), nazario: posicao("nazario") };
}

type Opcoes = {
  modo: "proximos" | "completo";
  prazoMs: number;
  simular?: boolean;
  empresas?: EmpresaOmie[];
  agora?: Date;
  /** só com simular: lê apenas este período e devolve todas as linhas */
  janela?: Janela;
};

/** Uma rodada: "proximos" (hoje + 45 dias) ou "completo" (o resto até 24 meses, de onde cada empresa parou). */
export async function sincronizarPagarOmie(admin: Cliente, opt: Opcoes): Promise<ResultadoSincronia> {
  const prazo = Date.now() + opt.prazoMs;
  const hoje = diaBrasil(opt.agora ?? new Date());
  const fimProximos = somarDias(hoje, DIAS_PROXIMOS);
  const inicio = somarDias(fimProximos, 1);
  const horizonte = fimDoMes(somarDias(hoje, MESES_A_FRENTE * 31));
  const empresas = opt.empresas ?? EMPRESAS;
  const out: ResultadoSincronia = { modo: opt.modo, simulado: !!opt.simular, feitos: [], faltaram: [], erros: [] };

  let posicoes: Record<EmpresaOmie, Posicao> | null = null;
  if (opt.modo === "completo") {
    try {
      posicoes = await lerPosicoes(admin, inicio, horizonte);
    } catch (e) {
      console.error("[a pagar do Omie] onde parou:", mensagemDoErro(e));
      out.erros.push("Não foi possível consultar onde a última leitura parou.");
      out.faltaram = empresas.map((emp) => ({ empresa: NOME_FLUXO[emp], de: inicio, ate: horizonte }));
      return out;
    }
  }
  const fila = (emp: EmpresaOmie): Janela[] => {
    if (opt.simular && opt.janela) return janelas(...opt.janela);
    const p = posicoes?.[emp];
    return p ? [...janelas(p.proximo ?? inicio, horizonte), ...p.refazer] : janelas(hoje, fimProximos);
  };
  const trabalho = empresas.map((emp) => ({ emp, fila: fila(emp), faltou: [] as Janela[], seguidos: 0, chaves: null as Chaves | null, categorias: null as CadastroCategorias | null }));

  const sincronizar = async (t: (typeof trabalho)[number], [de, ate]: Janela) => {
    const nome = NOME_FLUXO[t.emp];
    t.chaves ??= await chavesOmieServico(admin, t.emp).catch((e: unknown) => {
      console.error(`[a pagar do Omie] chaves de ${nome}:`, mensagemDoErro(e));
      throw new OmieErro("não foi possível ler as chaves da Omie agora");
    });
    if (!t.chaves) throw new OmieErro("as chaves da Omie não estão configuradas (Administração → Integrações)");
    t.categorias ??= await categoriasComGrupoOmie(t.chaves, t.emp);
    const movs = await lerJanela(t.chaves, t.emp, de, ate, prazo - 15_000);
    const linhas = linhasPagar(movs, t.categorias, de, ate);
    if (!opt.simular) {
      const { error } = await admin.rpc("fin_fluxo_sincronizar_pagar", { p_empresa: nome, p_de: de, p_ate: ate, p_linhas: linhas });
      if (error) {
        console.error(`[a pagar do Omie] gravar ${nome} ${de}..${ate}:`, mensagemDoErro(error));
        throw new OmieErro("não foi possível gravar no portal agora");
      }
    } else if (opt.janela) out.amostra = [...(out.amostra ?? []), ...linhas.map((l) => ({ ...l, grupo: `${nome} · ${l.grupo}` }))].slice(0, 120);
    else if (!out.amostra && linhas.length) out.amostra = linhas.slice(0, 12);
    out.feitos.push({ empresa: nome, de, ate, titulos: movs.length, linhas: linhas.length, total: r2(linhas.reduce((s, l) => s + l.valor, 0)) });
  };

  /** Guarda onde a empresa está na rodada completa (a dos próximos dias começa sempre de hoje). */
  const anotar = async (emp: EmpresaOmie, janela: Janela, leu: boolean) => {
    if (!posicoes || opt.simular) return;
    const p = posicoes[emp];
    p.refazer = p.refazer.filter((j) => j[1] !== janela[1]);
    if (!leu) p.refazer.push(janela);
    if (p.proximo && janela[1] >= p.proximo) p.proximo = janela[1] >= horizonte ? null : somarDias(janela[1], 1);
    const { error } = await admin.from("sistema_config").upsert({ chave: CHAVE_CURSOR, valor: posicoes, atualizado_em: new Date().toISOString() }, { onConflict: "chave" });
    if (!error) return;
    console.error("[a pagar do Omie] guardar onde parou:", mensagemDoErro(error));
    const aviso = "Não foi possível guardar onde a leitura parou: a próxima rodada repete meses já lidos.";
    if (!out.erros.includes(aviso)) out.erros.push(aviso);
  };

  // uma janela de cada empresa por vez, cada uma na sua fila
  let temTempo = true;
  while (temTempo && trabalho.some((t) => t.fila.length)) {
    for (const t of trabalho) {
      const janela = t.fila[0];
      if (!janela) continue;
      temTempo = Date.now() <= prazo - 20_000;
      if (!temTempo) break;
      try {
        await sincronizar(t, janela);
        t.fila.shift();
        t.seguidos = 0;
        await anotar(t.emp, janela, true);
      } catch (e) {
        temTempo = !(e instanceof TempoEsgotado);
        if (!temTempo) break;
        if (!(e instanceof OmieErro)) console.error(`[a pagar do Omie] ${NOME_FLUXO[t.emp]}:`, mensagemDoErro(e));
        const motivo = e instanceof OmieErro ? e.message.replace(/[.\s]+$/, "") : "a leitura falhou";
        const daEmpresa = PARA_A_EMPRESA.test(motivo);
        out.erros.push(daEmpresa ? `${NOME_FLUXO[t.emp]}: ${motivo}.` : `${NOME_FLUXO[t.emp]}, ${br(janela[0])} a ${br(janela[1])}: ${motivo}.`);
        if (!daEmpresa) {
          // o mês com problema fica anotado para depois, e os seguintes continuam
          t.faltou.push(...t.fila.splice(0, 1));
          await anotar(t.emp, janela, false);
        }
        if (daEmpresa || ++t.seguidos >= MAX_ERROS_SEGUIDOS) t.faltou.push(...t.fila.splice(0));
      }
    }
  }
  for (const t of trabalho) out.faltaram.push(...juntar([...t.faltou, ...t.fila]).map(([de, ate]) => ({ empresa: NOME_FLUXO[t.emp], de, ate })));
  return out;
}

const lista = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/** A rodada numa frase, para a tela e para o registro dos robôs: o que foi lido ou o que ficou de fora, e por quê. */
function resumoSincronia(r: ResultadoSincronia): ResultadoRodada {
  const detalhes = { modo: r.modo, feitos: r.feitos.map((f) => `${f.empresa} ${f.de}..${f.ate}: ${f.titulos} títulos`), faltaram: r.faltaram, erros: r.erros.slice(0, 6) };
  if (!r.faltaram.length && !r.erros.length)
    return { situacao: "ok", resumo: `A pagar do Omie atualizado para ${r.modo === "proximos" ? "os próximos 45 dias" : "os meses seguintes"}: ${lista.format(new Set(r.feitos.map((f) => f.empresa)))}.`, detalhes };
  const motivos = r.erros.slice(0, 3).join(" ");
  if (!r.feitos.length) return { situacao: "erro", resumo: motivos ? `Nada foi atualizado. ${motivos}` : "Nada foi atualizado: o tempo acabou antes de o Omie responder tudo.", detalhes };
  const fora = r.faltaram.length ? `Ficou de fora: ${lista.format(r.faltaram.map((p) => `${p.empresa} de ${br(p.de)} a ${br(p.ate)}`))}.` : "";
  return { situacao: "parcial", resumo: [fora, motivos || "O tempo da leitura acabou.", fora && "O resto foi atualizado."].filter(Boolean).join(" "), detalhes };
}

/** Uma rodada com registro: serve à saúde dos robôs, ao aviso na tela do fluxo e a quem clicar enquanto outra está em andamento. */
export const rodarSincronia = (admin: Cliente, opt: Opcoes) =>
  comRegistro(admin, "pagar-omie", async () => {
    const sincronia = await sincronizarPagarOmie(admin, opt);
    return { ...resumoSincronia(sincronia), sincronia };
  });

/** Quando começou a leitura que ainda está em andamento (do robô ou de outra pessoa). O servidor corta cada uma em 5 minutos. */
export async function sincroniaEmAndamento(admin: Cliente): Promise<string | null> {
  const { data, error } = await admin
    .from("robo_execucoes")
    .select("iniciada_em")
    .eq("rotina", "pagar-omie")
    .eq("situacao", "rodando")
    .gt("iniciada_em", new Date(Date.now() - 6 * 60_000).toISOString())
    .order("iniciada_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) console.error("[a pagar do Omie] leitura em andamento:", mensagemDoErro(error)); // sem o registro (migração 0238) não dá para saber
  return data?.iniciada_em ?? null;
}
