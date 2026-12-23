// Filial 360° (servidor): as abas que leem outros módulos só quando são abertas — vendas, ponto, manutenção, auditorias e histórico.
// Os números saem das mesmas funções das telas de origem, e quem vê o quê continua com a RLS. Consulta que falhar vira exceção: quem
// chama decide se a aba inteira ou só o bloco fica indisponível (criarLeitor).
import { situacaoGasto } from "@/lib/chamados/gastos";
import { filtrarSituacao } from "@/lib/chamados/situacoes";
import { rotuloTipo } from "@/lib/chamados/tipos";
import { CATEGORIA_CHAMADO_LABEL } from "@/lib/chamados/rotulos";
import { dados, lerTudo } from "@/lib/data/consulta";
import { getSessao } from "@/lib/auth/session";
import { apurar, listarAjustes, listarEquipe, listarFechamentos, mesAnterior, meuFuncionario, paraDecidir } from "@/lib/data/ponto";
import { chaveMetaFilial, diasSemVendas, mesmoDia, metasDoMes, serieVendasFilial, somarDias, ultimoDia, ultimoDiaVendas, vendasPorFilial } from "@/lib/data/vendas";
import { hojeLocal } from "@/lib/ponto/calculo";
import { createClient } from "@/lib/supabase/server";
import { hojeBrasil, somarMeses } from "@/lib/validacao/datas";

const MESES_DE_VENDA = 6;
const LINHAS = 10;

/** Mês corrente até o último dia fechado (o de hoje ainda está entrando), contra os mesmos dias do mês anterior. */
export async function vendasDaFicha(branchId: string) {
  const ultimo = await ultimoDiaVendas();
  const ate = ultimo.parcial ? somarDias(ultimo.dia, -1) : ultimo.dia;
  const mes = ate.slice(0, 7);
  const de = `${mes}-01`;
  const [ano, m] = mes.split("-").map(Number);
  const primeiroMes = `${somarMeses(mes, -(MESES_DE_VENDA - 1))}-01`;
  const [atuais, anteriores, metas, serie, faltam] = await Promise.all([
    vendasPorFilial(de, ate),
    vendasPorFilial(mesmoDia(de, 1), mesmoDia(ate, 1)),
    metasDoMes(de),
    serieVendasFilial(branchId, primeiroMes, ate, "mes"),
    diasSemVendas(de, ate),
  ]);
  const loja = atuais.find((l) => l.branchId === branchId) ?? null;
  const antes = anteriores.find((l) => l.branchId === branchId) ?? null;
  const meta = (loja && metas.get(chaveMetaFilial(loja))) || metas.get(`filial:${branchId}`) || null;
  const pctDoMes = (Number(ate.slice(8, 10)) / ultimoDia(ano, m)) * 100;
  const meses = [...serie].map(([periodo, v]) => ({ mes: periodo.slice(0, 7), venda: v.venda })).sort((a, b) => b.mes.localeCompare(a.mes));
  return { de, ate, mes, loja, antes, meta, pctMeta: loja && meta ? (loja.venda / meta) * 100 : null, pctDoMes, meses, faltam };
}

/** Ajustes de ponto da filial que esta pessoa pode decidir: o pedido dela ou sobre o ponto dela é de outra pessoa (regra da tela de ajustes). */
export async function ajustesParaDecidir(branchId: string) {
  const [sessao, eu, pendentes] = await Promise.all([getSessao(), meuFuncionario(), listarAjustes({ status: "pendente", filial: branchId })]);
  return paraDecidir(pendentes, sessao.id, eu?.id).length;
}

/** Do dia 1º até hoje, com a mesma apuração do Ponto por filial, e se o mês anterior já fechou. */
export async function pontoDaFicha(branchId: string, decide: boolean) {
  const hoje = hojeLocal();
  const mes = hoje.slice(0, 7);
  const anterior = mesAnterior(mes);
  const equipe = await listarEquipe({ filial: branchId });
  const [apuracoes, ajustes, fechamentos] = await Promise.all([apurar(equipe, `${mes}-01`, hoje, { comoFechado: true }), decide ? ajustesParaDecidir(branchId) : null, listarFechamentos([`${anterior}-01`])]);
  const soma = (k: "faltas" | "extra" | "saldo" | "inconsistencias") => apuracoes.reduce((s, a) => s + a.totais[k], 0);
  return {
    mes,
    anterior,
    apuracoes: apuracoes.toSorted((a, b) => b.totais.inconsistencias - a.totais.inconsistencias || a.func.nome.localeCompare(b.func.nome, "pt-BR")),
    marcaram: apuracoes.filter((a) => a.totais.diasTrabalhados > 0).length,
    // jornada ou escala e nenhuma marcação: cada dia previsto conta como falta, e isso muda a leitura do saldo
    previstosSemMarcar: apuracoes.filter((a) => a.totais.diasTrabalhados === 0 && a.totais.previsto > 0).length,
    faltas: soma("faltas"),
    extra: soma("extra"),
    saldo: soma("saldo"),
    inconsistencias: soma("inconsistencias"),
    ajustes,
    fechamento: fechamentos.find((f) => f.branch_id === branchId) ?? null,
  };
}

const umAnoAtras = () => `${somarMeses(hojeBrasil().slice(0, 7), -11)}-01`;

/** Chamados de manutenção em aberto. */
export async function manutencaoDaFicha(branchId: string) {
  const supabase = await createClient();
  return lerTudo((de, ate) =>
    filtrarSituacao(supabase.from("tickets").select("id, numero, titulo, subcategoria, prioridade, status, created_at"), "abertos")
      .eq("branch_id", branchId)
      .eq("categoria", "manutencao")
      .order("prioridade", { ascending: false })
      .order("created_at")
      .order("id")
      .range(de, ate),
  );
}

/** Gastos aprovados e à espera de aprovação dos últimos 12 meses, pela data do gasto (mesma regra da tela de Gastos). */
export async function gastosDaFicha(branchId: string) {
  const supabase = await createClient();
  const desde = umAnoAtras();
  const linhas = await lerTudo((de, ate) =>
    supabase
      .from("ticket_gastos")
      .select("id, valor, descricao, data_gasto, aprovado_em, ticket:tickets!inner(id, numero, titulo, status, branch_id)")
      .eq("ticket.branch_id", branchId)
      .gte("data_gasto", desde)
      .order("data_gasto", { ascending: false })
      .order("id")
      .range(de, ate),
  );
  const por = (s: "aprovados" | "pendentes") => linhas.filter((g) => situacaoGasto(g, g.ticket.status) === s);
  const total = (ls: typeof linhas) => Math.round(ls.reduce((s, g) => s + Number(g.valor), 0) * 100) / 100;
  const aprovados = por("aprovados");
  const pendentes = por("pendentes");
  return { desde, aprovados: { total: total(aprovados), quantidade: aprovados.length, ultimos: aprovados.slice(0, LINHAS) }, pendentes: { total: total(pendentes), quantidade: pendentes.length } };
}

export async function checklistsDaFicha(branchId: string) {
  const supabase = await createClient();
  return dados(supabase.from("aud_checklists").select("id, numero, auditor_nome, finalizado_em, situacao, respostas").eq("branch_id", branchId).order("finalizado_em", { ascending: false }).order("id").limit(LINHAS));
}
export async function precificacoesDaFicha(branchId: string) {
  const supabase = await createClient();
  return dados(
    supabase.from("aud_precificacoes").select("id, numero, auditor_nome, aberto_em, situacao, qtd_verificada, qtd_divergente").eq("branch_id", branchId).order("aberto_em", { ascending: false }).order("id").limit(LINHAS),
  );
}
export async function estoquesDaFicha(branchId: string) {
  const supabase = await createClient();
  return dados(supabase.from("aud_estoques").select("id, codigo, setor, situacao, criado_por_nome, criado_em, total_produtos").eq("branch_id", branchId).order("criado_em", { ascending: false }).order("id").limit(LINHAS));
}
export async function visitasDaFicha(branchId: string) {
  const supabase = await createClient();
  return dados(supabase.from("coord_checklists").select("id, data, coordenador_nome, media, situacao").eq("branch_id", branchId).order("data", { ascending: false }).order("id").limit(LINHAS));
}

/** Os últimos chamados encerrados e os assuntos que mais se repetem em 12 meses (de qualquer situação, menos os cancelados). */
export async function chamadosPassadosDaFicha(branchId: string) {
  const supabase = await createClient();
  const desde = umAnoAtras();
  const [encerrados, doAno] = await Promise.all([
    dados(
      filtrarSituacao(supabase.from("tickets").select("id, numero, titulo, categoria, subcategoria, status, created_at, resolved_at"), "encerrados")
        .eq("branch_id", branchId)
        .order("created_at", { ascending: false })
        .order("id")
        .limit(LINHAS),
    ),
    lerTudo((de, ate) => supabase.from("tickets").select("id, categoria, subcategoria").eq("branch_id", branchId).neq("status", "cancelado").gte("created_at", `${desde}T00:00:00-03:00`).order("id").range(de, ate)),
  ]);
  const assuntos = new Map<string, number>();
  for (const t of doAno) {
    const nome = rotuloTipo(t.subcategoria) ?? CATEGORIA_CHAMADO_LABEL[t.categoria];
    assuntos.set(nome, (assuntos.get(nome) ?? 0) + 1);
  }
  return { desde, encerrados, total: doAno.length, assuntos: [...assuntos].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR")).slice(0, 8) };
}
