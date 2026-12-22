// Coleta das vendas do Trier (só servidor): pede ao robô os relatórios de vendas e grava cada Excel em vendas_coletas
// assim que chega (se a função for interrompida, o que já veio fica salvo) e já passa pelo leitor, que troca os
// números do dia nas tabelas de vendas.
// - relatórios diários (por filial, grupos, laboratórios, vendedores, tele-entrega): um pedido por dia;
// - vendedor por grupo: o mês do dia 1 até a data (base da premiação), refeito a cada dia.
// Coleta PARCIAL = o dia de hoje, buscado a cada 10 minutos pelo robô de hoje: não conta como feita (a madrugada busca o
// dia inteiro de novo) e de cada relatório fica só a última.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buscarVendasTrier, RELATORIOS_VENDAS, type PedidoVendasTrier, type RelatorioVendas } from "@/lib/conciliacao/trier-robo";
import { dados, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import type { CredenciaisTrier } from "@/lib/integracoes/segredos";
import type { Database } from "@/lib/supabase/types";
import { diasAtras } from "@/lib/validacao/datas";
import { ehChaveDe } from "@/lib/validacao/parametros";
import { excelGuardados, lerColetaAnotando, lerGuardados, mapaFiliaisTrier } from "./leitura";

type Cliente = SupabaseClient<Database>;

export const RELATORIOS_COLETA = Object.keys(RELATORIOS_VENDAS) as RelatorioVendas[];
/** Relatórios de mês: vendedores por grupo (do dia 1 até a data) e a receita e as devoluções da DRE (só mês fechado). */
const RELATORIOS_DE_MES: RelatorioVendas[] = ["vendedores", "receita", "devolucoes"];
/** Relatórios da DRE (mês fechado, Vendas Produtos): receita + CMV e devoluções. */
const RELATORIOS_DRE = ["receita", "devolucoes"] as const;
export const RELATORIOS_DIARIOS = RELATORIOS_COLETA.filter((r) => !RELATORIOS_DE_MES.includes(r));
export const ehRelatorioVendas = (v: string): v is RelatorioVendas => ehChaveDe(RELATORIOS_VENDAS, v);

/** Primeiro dia do histórico (gráfico do ano contra o ano anterior). */
export const INICIO_HISTORICO = "2025-01-01";
/** Do histórico, só o que os gráficos de meses usam (venda, atendimentos, grupos/CMV). */
const RELATORIOS_HISTORICO: RelatorioVendas[] = ["filiais", "grupos"];

export type ResultadoColetaVendas = { ok: number; vazios: number; erros: { relatorio: RelatorioVendas; de: string; ate: string; erro: string }[]; avisos: string[]; restantes: PedidoVendasTrier[]; ms: number };

export async function coletarVendas(client: Cliente, cred: CredenciaisTrier, pedidos: PedidoVendasTrier[], quem: string | null, prazoMs: number, parcial = false): Promise<ResultadoColetaVendas> {
  let ok = 0;
  let vazios = 0;
  const erros: ResultadoColetaVendas["erros"] = [];
  const avisos: string[] = [];
  const filiais = await mapaFiliaisTrier(client);
  const r = await buscarVendasTrier(
    cred,
    pedidos,
    async (resp) => {
      const status = resp.xlsx ? "ok" : resp.semMovimento ? "vazio" : "erro";
      const arquivo_b64 = resp.xlsx?.toString("base64") ?? null;
      const { data, error } = await client
        .from("vendas_coletas")
        .insert({ relatorio: resp.relatorio, de: resp.de, ate: resp.ate, status, erro: resp.erro ?? null, ms: resp.ms, tamanho: resp.xlsx?.length ?? null, arquivo_b64, criado_por: quem, parcial })
        .select("id")
        .single();
      let erro = error ? `não consegui gravar: ${error.message}` : resp.erro;
      if (!erro && data && arquivo_b64) {
        const lida = await lerColetaAnotando(client, { id: data.id, relatorio: resp.relatorio, de: resp.de, ate: resp.ate, arquivo_b64 }, filiais);
        erro = lida.erro ?? undefined;
        avisos.push(...lida.avisos);
      }
      if (erro) {
        erros.push({ relatorio: resp.relatorio, de: resp.de, ate: resp.ate, erro });
        return;
      }
      // parcial lida: as leituras parciais anteriores do mesmo relatório e período saem (os números já são os desta)
      if (data && parcial) {
        const { error: sobrou } = await client.from("vendas_coletas").delete().eq("parcial", true).eq("relatorio", resp.relatorio).eq("de", resp.de).eq("ate", resp.ate).neq("id", data.id);
        if (sobrou) console.error("[vendas] não consegui apagar a leitura parcial anterior:", mensagemDoErro(sobrou)); // sai na próxima rodada
      }
      if (status === "ok") ok++;
      else vazios++;
    },
    prazoMs,
  );
  return { ok, vazios, erros, avisos, restantes: r.restantes, ms: r.ms };
}

const diaBrasil = (agora: Date, dias: number) => diasAtras(dias, agora);
export const ontemNoBrasil = (agora = new Date()) => diaBrasil(agora, 1);

function diasEntre(de: string, ate: string) {
  const dias: string[] = [];
  for (let t = Date.parse(`${de}T12:00:00Z`); t <= Date.parse(`${ate}T12:00:00Z`); t += 86_400_000) dias.push(new Date(t).toISOString().slice(0, 10));
  return dias;
}
const fimDoMes = (dia: string) => {
  const [a, m] = dia.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};

/** Mês inteiro (dia 1 ao último dia) de cada mês do período que já fechou até `ate`: a receita da DRE é sempre do mês todo. */
function mesesFechados(de: string, ate: string) {
  return [...new Set(diasEntre(de, ate).map((d) => d.slice(0, 7)))].map((mes) => ({ de: `${mes}-01`, ate: fimDoMes(`${mes}-01`) })).filter((m) => m.ate <= ate).reverse();
}

/** Pedidos de um período: os diários dia a dia (mais recente primeiro), o de vendedores por grupo mês a mês e a receita
 * de cada mês fechado. */
export function pedidosDoPeriodo(de: string, ate: string, relatorios: RelatorioVendas[]): PedidoVendasTrier[] {
  const dias = diasEntre(de, ate).reverse();
  const diarios = dias.flatMap((dia) => relatorios.filter((r) => !RELATORIOS_DE_MES.includes(r)).map((relatorio) => ({ relatorio, de: dia, ate: dia })));
  const meses = relatorios.includes("vendedores") ? [...new Set(dias.map((d) => d.slice(0, 7)))] : [];
  const receita = RELATORIOS_DRE.filter((r) => relatorios.includes(r)).flatMap((relatorio) => mesesFechados(de, ate).map((m) => ({ relatorio, ...m })));
  return [...receita, ...meses.map((mes) => ({ relatorio: "vendedores" as const, de: `${mes}-01`, ate: fimDoMes(`${mes}-01`) < ate ? fimDoMes(`${mes}-01`) : ate })), ...diarios];
}

/** O mês que acabou de fechar (no Brasil): no dia 1º de novembro, outubro inteiro. */
export function mesAnteriorFechado(agora = new Date()) {
  const [a, m] = diaBrasil(agora, 0).split("-").map(Number);
  const inicio = m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, "0")}-01`;
  return { de: inicio, ate: fimDoMes(inicio) };
}

const chaveDe = (p: { relatorio: string; de: string; ate: string }) => `${p.relatorio}|${p.de}|${p.ate}`;

/** Tira os pedidos que já estão prontos: relatório lido (ou sem movimento) do mesmo período. O que veio do Trier e não deu
 * para ler conta como não feito. A leitura parcial (dia ainda correndo) também. */
export async function pedidosPendentes(client: Cliente, pedidos: PedidoVendasTrier[]) {
  if (!pedidos.length) return [];
  const datas = pedidos.map((p) => p.de).sort();
  const buscas = await lerTudo((a, b) =>
    client.from("vendas_coletas").select("relatorio, de, ate, status, lido_em").in("status", ["ok", "vazio"]).eq("parcial", false).gte("de", datas[0]).lte("de", datas[datas.length - 1]).order("id").range(a, b),
  );
  const prontos = new Set(buscas.filter((c) => c.lido_em || c.status === "vazio").map(chaveDe));
  return pedidos.filter((p) => !prontos.has(chaveDe(p)));
}

/** Dos pedidos, os que ainda não foram ao Trier desde esse instante, com sucesso ou não: numa busca em várias rodadas, cada um vai uma vez. */
export async function naoTentados(client: Cliente, pedidos: PedidoVendasTrier[], desde: string) {
  const feitas = await lerTudo((a, b) => client.from("vendas_coletas").select("relatorio, de, ate").eq("parcial", false).gte("coletado_em", desde).order("id").range(a, b));
  const tentados = new Set(feitas.map(chaveDe));
  return pedidos.filter((p) => !tentados.has(chaveDe(p)));
}

const HORA_MS = 60 * 60_000;
/** Excel que chegou há mais tempo e segue sem ler espera uma busca nova ou o botão da tela: o robô não o relê para sempre. */
const RELER_ATE_MS = 48 * HORA_MS;
const idade = (instante: string, agora: Date) => agora.getTime() - Date.parse(instante);

/**
 * Antes de ir ao Trier, o robô da madrugada lê de novo o Excel que veio e ficou sem ler. O que falhar pela segunda vez continua sem
 * leitura, então pedidosPendentes manda buscar outra vez.
 */
export async function lerOQueFicou(admin: Cliente, prazoMs: number, agora = new Date()) {
  const guardados = await excelGuardados(admin, { soNaoLidos: true });
  return lerGuardados(admin, guardados.filter((c) => !c.parcial && idade(c.coletado_em, agora) < RELER_ATE_MS), prazoMs);
}

/** Quantos dias para trás o robô diário confere (dia que ficou sem leitura por Trier fora do ar, por exemplo). */
export const DIAS_CONFERIDOS = 7;

/**
 * Pedidos do robô diário, em ordem de prioridade: a receita do mês que fechou (para a DRE: sai no dia 1º e, se falhar,
 * tenta de novo nos dias seguintes até vir), os relatórios diários dos últimos dias que ainda não têm leitura,
 * o mês dos vendedores por grupo até ontem, o resto deste mês e do mês anterior (todos os relatórios: é a base das
 * telas e das comparações) e, no tempo que sobrar, o histórico (venda e grupos) desde INICIO_HISTORICO, do mais
 * recente para o mais antigo.
 */
export async function pedidosDoRoboVendas(admin: Cliente, agora = new Date()): Promise<PedidoVendasTrier[]> {
  const ontem = ontemNoBrasil(agora);
  const corte = diaBrasil(agora, DIAS_CONFERIDOS);
  const inicioMesAnt = (() => {
    const [a, m] = ontem.split("-").map(Number);
    return m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, "0")}-01`;
  })();
  const receita = await pedidosPendentes(admin, RELATORIOS_DRE.map((relatorio) => ({ relatorio, ...mesAnteriorFechado(agora) })));
  // erro na conferência com a venda por horário não para o robô
  const divergentes = await diasDivergentes(admin, agora)
    .then((d) => d.pedidos)
    .catch((e) => {
      console.error("[vendas] conferência com a venda por horário", e instanceof Error ? e.message : String(e));
      return [] as PedidoVendasTrier[];
    });
  const recentes = await pedidosPendentes(admin, pedidosDoPeriodo(corte, ontem, RELATORIOS_DIARIOS));
  const mes = await pedidosPendentes(admin, [{ relatorio: "vendedores", de: `${ontem.slice(0, 7)}-01`, ate: ontem }]);
  // (o mês corrente dos vendedores já vai acima, até ontem; a receita também)
  const semReceita = RELATORIOS_COLETA.filter((r) => !(RELATORIOS_DRE as readonly string[]).includes(r));
  const doisMeses = corte > inicioMesAnt ? await pedidosPendentes(admin, pedidosDoPeriodo(inicioMesAnt, diaBrasil(agora, DIAS_CONFERIDOS + 1), semReceita).filter((p) => !(p.relatorio === "vendedores" && p.de === `${ontem.slice(0, 7)}-01`))) : [];
  const historico = await pedidosPendentes(admin, pedidosDoPeriodo(INICIO_HISTORICO, diaBrasil(agora, DIAS_CONFERIDOS + 1), RELATORIOS_HISTORICO));
  const lista: PedidoVendasTrier[] = [];
  const vistos = new Set<string>();
  for (const p of [...receita, ...divergentes, ...recentes, ...mes, ...doisMeses, ...historico]) {
    const chave = `${p.relatorio}|${p.de}|${p.ate}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    lista.push(p);
  }
  return lista;
}

/** Até quantos dias divergentes o robô diário relê por rodada (os mais recentes primeiro; o resto fica para a próxima). */
const MAX_DIVERGENTES = 10;

/**
 * Dias que o painel leu e que não batem com a venda por horário buscada depois (loja que mandou a venda para o Trier
 * atrasada): o robô diário busca de novo os relatórios diários desse dia e, se o dia é de um mês que já fechou, o vendedor
 * por grupo daquele mês. A receita da DRE (mês fechado) não é buscada de novo aqui. A função do banco só devolve o dia
 * enquanto a venda por horário for mais nova que a leitura do painel: depois de relido, o dia não volta sozinho.
 */
export async function diasDivergentes(admin: Cliente, agora = new Date()) {
  const hoje = diaBrasil(agora, 0);
  const [a, m] = hoje.split("-").map(Number);
  const inicio = m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, "0")}-01`;
  const { data, error } = await admin.rpc("vendas_divergencias_horario", { p_de: inicio });
  if (error) throw new Error(error.message);
  const dias = (data ?? []).filter((d) => d.data < hoje).slice(0, MAX_DIVERGENTES);
  const meses = [...new Set(dias.map((d) => d.data.slice(0, 7)).filter((mes) => mes < hoje.slice(0, 7)))];
  const pedidos: PedidoVendasTrier[] = [
    ...dias.flatMap((d) => pedidosDoPeriodo(d.data, d.data, RELATORIOS_DIARIOS)),
    ...meses.map((mes) => ({ relatorio: "vendedores" as const, de: `${mes}-01`, ate: fimDoMes(`${mes}-01`) })),
  ];
  return { dias, pedidos };
}

/**
 * Receita do mês que fechou, para o robô de 10 em 10 minutos: só se ainda não foi lida. Depois de um erro do Trier, tenta de novo em
 * meia hora. Se o Excel veio e não deu para ler, busca outro depois da segunda leitura (uma hora) e no máximo dois por dia: são
 * relatórios do mês inteiro, e um motivo que não muda não pode virar um pedido atrás do outro.
 */
export async function receitaPendente(admin: Cliente, agora = new Date()): Promise<PedidoVendasTrier[]> {
  // todos os meses fechados desde o primeiro da DRE pelo Trier, do mais recente para trás
  const meses: { de: string; ate: string }[] = [];
  for (let m = mesAnteriorFechado(agora); m.de >= INICIO_RECEITA_DRE; m = mesAnteriorFechado(new Date(`${m.de}T15:00:00Z`))) meses.push(m);
  // devoluções só desde outubro/2026 (setembro para trás já estava travado pelo contador quando entraram)
  const pend = await pedidosPendentes(admin, [
    ...meses.map((m) => ({ relatorio: "receita" as const, ...m })),
    ...meses.filter((m) => m.de >= INICIO_DEVOLUCOES_DRE).map((m) => ({ relatorio: "devolucoes" as const, ...m })),
  ]);
  if (!pend.length) return [];
  const doDia = await dados(
    admin.from("vendas_coletas").select("relatorio, de, status, lido_em, coletado_em").in("relatorio", [...RELATORIOS_DRE]).gt("coletado_em", new Date(agora.getTime() - 24 * HORA_MS).toISOString()),
  );
  return pend.filter((p) => {
    const tentativas = doDia.filter((c) => c.relatorio === p.relatorio && c.de === p.de);
    const semLer = tentativas.filter((c) => c.status === "ok" && !c.lido_em).length;
    return semLer < 2 && !tentativas.some((c) => idade(c.coletado_em, agora) < (semLer ? 55 : 25) * 60_000);
  });
}

/** Primeiro mês com a receita da DRE vinda do Trier (pedido do Luiz em 05/11/2026: setembro e outubro de 2026). */
export const INICIO_RECEITA_DRE = "2026-09-01";
/** Primeiro mês com as devoluções da DRE vindas do Trier (pedido do Luiz em 10/11/2026). */
export const INICIO_DEVOLUCOES_DRE = "2026-10-01";

/**
 * Receitas guardadas e ainda não lidas: lê de novo o Excel guardado, sem ir ao Trier. A que já deu erro volta a ser lida uma vez por hora
 * (filial que faltava cadastrar, leitor corrigido), e não a cada rodada de 10 minutos.
 */
export async function lerReceitasGuardadas(admin: Cliente, agora = new Date()) {
  const guardados = await excelGuardados(admin, { soNaoLidos: true, relatorios: RELATORIOS_DRE });
  const daVez = guardados.filter((c) => idade(c.coletado_em, agora) < RELER_ATE_MS && (!c.erro || agora.getUTCMinutes() < 10));
  return lerGuardados(admin, daVez.slice(0, 3), 60_000);
}

/** Relatórios de Excel grande (laboratórios, vendedor por grupo do mês): no robô de hoje entram uma vez por hora. */
const PESADOS_DE_HOJE: RelatorioVendas[] = ["laboratorios", "vendedores"];

/** Pedidos do robô de hoje (a cada 10 minutos): os relatórios diários do dia corrente e, se a última leitura parcial
 * deles tem mais de 55 minutos, os pesados (vendedores por grupo do dia 1 até hoje). */
export async function pedidosDeHoje(admin: Cliente, agora = new Date()): Promise<PedidoVendasTrier[]> {
  const hoje = diaBrasil(agora, 0);
  const { data, error } = await admin.from("vendas_coletas").select("relatorio").eq("parcial", true).eq("ate", hoje).in("relatorio", PESADOS_DE_HOJE).in("status", ["ok", "vazio"]).gt("coletado_em", new Date(agora.getTime() - 55 * 60_000).toISOString());
  if (error) throw new Error(error.message);
  const recentes = new Set((data ?? []).map((c) => c.relatorio));
  return [
    ...RELATORIOS_DIARIOS.filter((r) => !PESADOS_DE_HOJE.includes(r)).map((relatorio) => ({ relatorio, de: hoje, ate: hoje })),
    ...PESADOS_DE_HOJE.filter((r) => !recentes.has(r)).map((relatorio) => ({ relatorio, de: relatorio === "vendedores" ? `${hoje.slice(0, 7)}-01` : hoje, ate: hoje })),
  ];
}
