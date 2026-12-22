// Leituras do banco para a análise de boletos fora do padrão (só servidor): o histórico de cada fornecedor e o que alguém liberou.
import type { SupabaseClient } from "@supabase/supabase-js";
import { emLotes, FUNCAO_NAO_EXISTE, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import type { Database } from "@/lib/supabase/types";
import { type DecisoesDeAviso, type Habito, historicoAntigo, type HistoricoFornecedor, lerValores, type Liberacao, type TipoAviso } from "./anomalias";

type Cliente = SupabaseClient<Database>;
type Erro = { message: string; code?: string };

/**
 * Lotes pequenos: cada chamada tem de caber nos 8 s que o banco dá ao usuário logado. Se um lote ainda estourar o tempo, ele é
 * partido ao meio e tentado de novo (até um fornecedor por vez).
 */
const FORNECEDORES_POR_LOTE = 50;

export async function historicoDosFornecedores(supabase: Cliente, raizes: string[], gi = false) {
  const hist = new Map<string, HistoricoFornecedor>();
  // sem a migração 0350 segue com a função de antes: o aviso ainda some na conciliação seguinte
  let habitos = true;
  const buscar = async (lote: string[]): Promise<Erro | null> => {
    if (habitos) {
      const { data, error } = await supabase.rpc("conc_fornecedor_habitos", { p_raizes: lote, p_gi: gi });
      if (error?.code !== FUNCAO_NAO_EXISTE) {
        for (const h of data ?? []) hist.set(h.raiz, { valores: lerValores(h.valores), habitos: (h.habitos as Habito[] | null) ?? [] });
        return error;
      }
      habitos = false;
      console.error("[historico fornecedores] falta a migração 0350: aviso de banco, CNPJ ou fornecedor novo ainda some na conciliação seguinte");
    }
    const { data, error } = await supabase.rpc(gi ? "gi_conc_fornecedor_historico" : "conc_fornecedor_historico", { p_raizes: lote });
    for (const h of data ?? []) hist.set(h.raiz, historicoAntigo(h));
    return error;
  };
  const ler = async (lote: string[]): Promise<void> => {
    const inicio = Date.now();
    const erro = await buscar(lote);
    console.log("[historico fornecedores]", JSON.stringify({ raizes: lote.length, ms: Date.now() - inicio, erro: erro?.message ?? null }));
    if (!erro) return;
    if (lote.length === 1 || !/statement timeout/i.test(erro.message)) throw new Error(`Não consegui ler o histórico dos fornecedores: ${erro.message}`);
    const meio = Math.ceil(lote.length / 2);
    await ler(lote.slice(0, meio));
    await ler(lote.slice(meio));
  };
  for (const lote of emLotes(raizes, FORNECEDORES_POR_LOTE)) await ler(lote);
  return hist;
}

const TABELA_NAO_EXISTE = "PGRST205";

/** O que as pessoas liberaram e desfizeram (de um fornecedor ou de todos). null = o banco ainda não tem a liberação (migração 0350). */
export async function decisoesDeAviso(supabase: Cliente, raiz?: string): Promise<DecisoesDeAviso | null> {
  const ler = (de: number, ate: number) => {
    const q = supabase.from("conc_avisos_liberados").select("id, raiz, tipo, valor, observacao, liberado_em, desfeito_em, quem:profiles!conc_avisos_liberados_liberado_por_fkey(nome)");
    return (raiz ? q.eq("raiz", raiz) : q).order("id").range(de, ate);
  };
  let linhas;
  try {
    linhas = await lerTudo(ler);
  } catch (e) {
    if ((e as { cause?: Erro }).cause?.code === TABELA_NAO_EXISTE) return null;
    // o que não deu para ler não pode virar "ninguém liberou" nem "pode enviar"
    throw new Error(`Não consegui conferir os avisos liberados: ${mensagemDoErro(e)}`, { cause: e });
  }
  const liberados = new Map<string, Liberacao>();
  for (const { quem, desfeito_em, ...l } of linhas) if (!desfeito_em) liberados.set(`${l.raiz}|${l.tipo}|${l.valor}`, { ...l, tipo: l.tipo as TipoAviso, quem: quem?.nome ?? null });
  return { liberados, desfeitos: new Set(linhas.map((l) => `${l.raiz}|${l.tipo}|${l.valor}`).filter((k) => !liberados.has(k))) };
}
