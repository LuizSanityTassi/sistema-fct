// Retiradas de caixa × depósitos declarados (servidor) — a tela "Pesquisar Retirada de Caixa" da Zanini.
// Retirada = cada "RETIRADA DE CAIXA P/ DEPOSITO" (saída) da "Movimentos Caixa Balcão" do Trier (caixa_movimentos), pela
// data do movimento. Até 02/12/2026 era o "informado" do dinheiro no fechamento (Relatório de Diferenças), que não pega
// a retirada feita durante o dia (F422 27–28/11/2026: Trier 8.027,00 × portal 1.235,00).
// Declarado = as sangrias da loja (não canceladas) pela data do depósito. Diferença = retirada − declarado.
import { dados, lerTudo } from "@/lib/data/consulta";
import { proximoDiaUtil } from "@/lib/financeiro/retiradas";
import { createClient } from "@/lib/supabase/server";
import { diasAtras, ehData, somarDias } from "@/lib/validacao/datas";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const centavos = (v: number) => Math.round(v * 100) / 100;

export type FiltrosRetiradas = { filial?: string; conta?: string; retDe: string; retAte: string; depDe: string; depAte: string };

/** Padrão: retiradas dos últimos 7 dias (até ontem) × depósitos um dia depois (o depósito sai no dia seguinte). */
export function lerFiltrosRetiradas(sp: Record<string, string | string[] | undefined>): FiltrosRetiradas {
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k].trim() : "");
  const data = (k: string, padrao: string) => (ehData(s(k)) ? s(k) : padrao);
  const ordem = (a: string, b: string) => (a <= b ? [a, b] : [b, a]);
  const [retDe, retAte] = ordem(data("ret_de", diasAtras(7)), data("ret_ate", diasAtras(1)));
  const [depDe, depAte] = ordem(data("dep_de", diasAtras(6)), data("dep_ate", diasAtras(0)));
  return { filial: UUID.test(s("filial")) ? s("filial") : undefined, conta: UUID.test(s("conta")) ? s("conta") : undefined, retDe, retAte, depDe, depAte };
}

export const paramsRetiradas = (f: FiltrosRetiradas) => ({ filial: f.filial, conta: f.conta, ret_de: f.retDe, ret_ate: f.retAte, dep_de: f.depDe, dep_ate: f.depAte });

export type Retirada = { id: string; branchId: string; caixa: number | null; data: string; hora: string | null; operador: string; valor: number };
export type Declarado = { id: string; branchId: string; deposito: string; retirada: string; contaId: string | null; banco: string; numero: string | null; valor: number; situacao: string; observacao: string | null };

async function buscarRetiradas(f: FiltrosRetiradas, filial?: string): Promise<Retirada[]> {
  const supabase = await createClient();
  const linhas = await lerTudo((de, ate) => {
    const q = supabase
      .from("caixa_movimentos")
      .select("id, branch_id, numero_caixa, data, hora, operador, valor")
      .eq("tipo", "S")
      .or("historico_cod.eq.2,historico.ilike.%RETIRADA%")
      .gte("data", f.retDe)
      .lte("data", f.retAte);
    return (filial ? q.eq("branch_id", filial) : q).order("data").order("hora").order("id").range(de, ate);
  });
  return linhas.map((c) => ({ id: c.id, branchId: c.branch_id, caixa: c.numero_caixa, data: c.data, hora: c.hora ? c.hora.slice(0, 8) : null, operador: c.operador ?? "—", valor: Number(c.valor) }));
}

/** Os depósitos do período em todos os bancos; quem chama separa os do banco escolhido (`doBanco`). */
async function buscarDeclarado(f: FiltrosRetiradas, filial?: string): Promise<Declarado[]> {
  const supabase = await createClient();
  const linhas = await lerTudo((de, ate) => {
    let q = supabase
      .from("caixa_sangrias")
      .select("id, branch_id, data_deposito, data_retirada, conta_id, conta_apelido, numero_deposito, valor, situacao, observacao")
      .neq("situacao", "cancelada")
      .gte("data_deposito", f.depDe)
      .lte("data_deposito", f.depAte);
    if (filial) q = q.eq("branch_id", filial);
    return q.order("data_deposito").order("criada_em").order("id").range(de, ate);
  });
  return linhas.map((s) => ({
    id: s.id,
    branchId: s.branch_id,
    deposito: s.data_deposito,
    retirada: s.data_retirada,
    contaId: s.conta_id,
    banco: s.conta_apelido,
    numero: s.numero_deposito,
    valor: Number(s.valor),
    situacao: s.situacao,
    observacao: s.observacao,
  }));
}

const doBanco = (f: FiltrosRetiradas) => (d: Declarado) => !f.conta || d.contaId === f.conta;
const somar = (l: { valor: number }[]) => centavos(l.reduce((a, x) => a + x.valor, 0));
export type Parcela = { valor: number; quantidade: number };
const parcela = (l: { valor: number }[]): Parcela => ({ valor: somar(l), quantidade: l.length });

/** O que, na diferença, pode ser só data: não é dinheiro faltando nem muda a conta, serve para a pessoa saber onde olhar. */
export type Prazos = {
  /** Retiradas do período que a loja depositou fora das datas de depósito pesquisadas. */
  depositadoFora: Parcela;
  /** Depósitos do período que são de retiradas de outros dias. */
  deOutrosDias: Parcela;
  /** Depósitos do período que o financeiro ainda não achou no extrato. */
  aConferir: Parcela;
  /** Primeiro dia útil para depositar as últimas retiradas, quando ele cai depois da data final de depósito pesquisada. */
  depositoSoEm: string | null;
};

async function prazosDosDepositos(f: FiltrosRetiradas, declarados: Declarado[], filial?: string): Promise<Prazos> {
  const supabase = await createClient();
  const [doPeriodo, feriados] = await Promise.all([
    lerTudo((de, ate) => {
      const q = supabase.from("caixa_sangrias").select("id, data_deposito, valor").neq("situacao", "cancelada").gte("data_retirada", f.retDe).lte("data_retirada", f.retAte);
      return (filial ? q.eq("branch_id", filial) : q).order("id").range(de, ate);
    }),
    dados(supabase.from("ponto_feriados").select("data").is("branch_id", null).gte("data", f.retAte).lte("data", somarDias(f.retAte, 15))),
  ]);
  const prazo = proximoDiaUtil(f.retAte, feriados.map((x) => x.data));
  return {
    depositadoFora: parcela(doPeriodo.filter((s) => s.data_deposito < f.depDe || s.data_deposito > f.depAte).map((s) => ({ valor: Number(s.valor) }))),
    deOutrosDias: parcela(declarados.filter((d) => d.retirada < f.retDe || d.retirada > f.retAte)),
    aConferir: parcela(declarados.filter((d) => d.situacao === "pendente")),
    depositoSoEm: prazo > f.depAte ? prazo : null,
  };
}

/** De que dia a que dia as retiradas (movimentos de caixa) já foram buscadas no Trier (fora disso a retirada sai menor). */
export async function caixasColetados() {
  const supabase = await createClient();
  const [ult, pri] = await Promise.all([
    dados(supabase.from("caixa_movimentos_coletas").select("dia").is("erro", null).order("dia", { ascending: false }).limit(1).maybeSingle()),
    dados(supabase.from("caixa_movimentos_coletas").select("dia").is("erro", null).order("dia", { ascending: true }).limit(1).maybeSingle()),
  ]);
  return { de: pri?.dia ?? null, ate: ult?.dia ?? null };
}

const COLUNAS_CONF = "id, branch_id, retirada_de, retirada_ate, deposito_de, deposito_ate, conta_id, total_retirada, total_declarado, diferenca, conferido, comentario, criado_por_nome, criado_em";

/** Conferências salvas com estas mesmas datas e este banco, da mais nova para a mais antiga. */
async function conferenciasDoPeriodo(f: FiltrosRetiradas, filial?: string) {
  const supabase = await createClient();
  return lerTudo((de, ate) => {
    let q = supabase
      .from("caixa_retirada_conferencias")
      .select("branch_id, conferido, total_retirada, total_declarado")
      .eq("retirada_de", f.retDe)
      .eq("retirada_ate", f.retAte)
      .eq("deposito_de", f.depDe)
      .eq("deposito_ate", f.depAte);
    q = f.conta ? q.eq("conta_id", f.conta) : q.is("conta_id", null);
    if (filial) q = q.eq("branch_id", filial);
    return q.order("criado_em", { ascending: false }).order("id").range(de, ate);
  });
}

export type SituacaoConferencia = "a_conferir" | "comentado" | "conferido" | "mudou";
type Conferencia = { conferido: boolean; total_retirada: number; total_declarado: number };

/** Vale o registro mais novo da loja no período; conferido com valores que não são mais os de agora vira "mudou". */
function situacaoDaConferencia(ultima: Conferencia | undefined, totalRetirada: number, totalDeclarado: number): SituacaoConferencia {
  if (!ultima) return "a_conferir";
  if (!ultima.conferido) return "comentado";
  return centavos(Number(ultima.total_retirada)) === totalRetirada && centavos(Number(ultima.total_declarado)) === totalDeclarado ? "conferido" : "mudou";
}

/** Totais da filial no período (recalculados no servidor na hora de salvar a conferência) e em que pé está a conferência. */
export async function totaisRetiradas(f: FiltrosRetiradas, filial: string) {
  const [retiradas, todosBancos, [ultima]] = await Promise.all([buscarRetiradas(f, filial), buscarDeclarado(f, filial), conferenciasDoPeriodo(f, filial)]);
  const totalRetirada = centavos(retiradas.reduce((a, r) => a + r.valor, 0));
  const declarados = todosBancos.filter(doBanco(f));
  const totalDeclarado = somar(declarados);
  const declaradoTodos = somar(todosBancos);
  return { retiradas, declarados, todosBancos, totalRetirada, totalDeclarado, declaradoTodos, diferencaLoja: centavos(totalRetirada - declaradoTodos), diferenca: centavos(totalRetirada - totalDeclarado), ultima: ultima ?? null, situacao: situacaoDaConferencia(ultima, totalRetirada, totalDeclarado) };
}

/** Uma filial: as retiradas de cada caixa, os depósitos declarados, os totais e o histórico de conferências. */
export async function detalheRetiradas(f: FiltrosRetiradas, filial: string) {
  const supabase = await createClient();
  const [totais, conferencias] = await Promise.all([
    totaisRetiradas(f, filial),
    dados(supabase.from("caixa_retirada_conferencias").select(COLUNAS_CONF).eq("branch_id", filial).order("criado_em", { ascending: false }).limit(30)),
  ]);
  return { ...totais, conferencias, prazos: await prazosDosDepositos(f, totais.todosBancos, filial) };
}

/**
 * `declarado` e `diferenca` são do banco escolhido (é o que a conferência grava). `declaradoTodos` e `diferencaLoja` são de todos os
 * bancos: como o Trier não diz o banco da retirada, só esta diferença pode ser lida como dinheiro a explicar.
 */
export type LinhaResumoRetiradas = { branchId: string; retirada: number; declarado: number; diferenca: number; declaradoTodos: number; diferencaLoja: number; retiradas: number; depositos: number; situacao: SituacaoConferencia };

/** Todas as filiais: retirada × declarado × diferença de cada uma, e em que pé está a conferência deste mesmo período. */
export async function resumoRetiradas(f: FiltrosRetiradas) {
  const [retiradas, declarados, conferencias] = await Promise.all([buscarRetiradas(f), buscarDeclarado(f), conferenciasDoPeriodo(f)]);
  const noBanco = doBanco(f);
  const linhas = new Map<string, LinhaResumoRetiradas>();
  const linha = (id: string) => {
    let l = linhas.get(id);
    if (!l) {
      l = { branchId: id, retirada: 0, declarado: 0, diferenca: 0, declaradoTodos: 0, diferencaLoja: 0, retiradas: 0, depositos: 0, situacao: "a_conferir" };
      linhas.set(id, l);
    }
    return l;
  };
  for (const r of retiradas) {
    const l = linha(r.branchId);
    l.retirada = centavos(l.retirada + r.valor);
    l.retiradas += 1;
  }
  for (const d of declarados) {
    const l = linha(d.branchId);
    l.declaradoTodos = centavos(l.declaradoTodos + d.valor);
    if (!noBanco(d)) continue;
    l.declarado = centavos(l.declarado + d.valor);
    l.depositos += 1;
  }
  const ultimas = new Map<string, Conferencia>();
  for (const c of conferencias) if (!ultimas.has(c.branch_id)) ultimas.set(c.branch_id, c);
  // loja conferida que depois ficou sem retirada e sem depósito também mudou: continua na lista, com zeros
  for (const [id, c] of ultimas) if (situacaoDaConferencia(c, 0, 0) === "mudou") linha(id);
  for (const l of linhas.values()) {
    l.diferenca = centavos(l.retirada - l.declarado);
    l.diferencaLoja = centavos(l.retirada - l.declaradoTodos);
    l.situacao = situacaoDaConferencia(ultimas.get(l.branchId), l.retirada, l.declarado);
  }
  const lista = [...linhas.values()];
  const soma = (k: "retirada" | "declarado" | "declaradoTodos") => centavos(lista.reduce((a, l) => a + l[k], 0));
  return {
    linhas: lista,
    totalRetirada: soma("retirada"),
    totalDeclarado: soma("declarado"),
    diferenca: centavos(soma("retirada") - soma("declarado")),
    declaradoTodos: soma("declaradoTodos"),
    diferencaLoja: centavos(soma("retirada") - soma("declaradoTodos")),
    prazos: await prazosDosDepositos(f, declarados),
  };
}
