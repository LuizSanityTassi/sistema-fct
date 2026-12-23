// Consultas das sangrias (servidor). O RLS decide o que cada um vê: loja vê as suas; financeiro, contador e
// administrador veem todas.
import { contar, dados, FUNCAO_NAO_EXISTE, lerLista, lerTudo } from "@/lib/data/consulta";
import { createClient } from "@/lib/supabase/server";
import { INICIO_SANGRIAS_NO_OMIE } from "@/lib/sangrias/envio-omie";
import { ehSituacaoSangria, type SituacaoSangria } from "@/lib/sangrias/rotulos";
import { hojeBrasil, lerPeriodo } from "@/lib/validacao/datas";
import { lerPagina, textoDe, type Parametros } from "@/lib/validacao/parametros";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const TAMANHO_PAGINA_SANGRIAS = 50;

/** `aviso`: o que da URL não valeu no período (data que não existe, início depois do fim). */
export type FiltrosSangrias = { filial?: string; conta?: string; de: string; ate: string; aviso: string | null; situacao?: SituacaoSangria; pagina: number };

/** Período pela data do depósito. Sem início escolhido, vale `inicio` (padrão: o dia 1 do mês). */
export function lerFiltrosSangrias(sp: Parametros, inicio?: string): FiltrosSangrias {
  const hoje = hojeBrasil();
  const [filial, conta, situacao] = ["filial", "conta", "situacao"].map((k) => textoDe(sp, k));
  return {
    filial: UUID.test(filial) ? filial : undefined,
    conta: UUID.test(conta) ? conta : undefined,
    ...lerPeriodo(textoDe(sp, "de"), textoDe(sp, "ate"), { de: inicio ?? `${hoje.slice(0, 8)}01`, ate: hoje }),
    situacao: ehSituacaoSangria(situacao) ? situacao : undefined,
    pagina: lerPagina(sp.pagina),
  };
}

const COLUNAS =
  "id, branch_id, conta_id, conta_apelido, data_retirada, data_deposito, numero_deposito, valor, observacao, situacao, criada_por, criada_por_nome, criada_em, conferida_por_nome, conferida_em, conferencia_obs, cancelada_por_nome, cancelada_em, motivo_cancelamento, omie_empresa, omie_codigo, omie_vinculada, omie_enviado_em, omie_enviado_por_nome, omie_situacao, omie_mensagem, omie_sugerido, filial:branches!caixa_sangrias_branch_id_fkey(codigo, nome)";

/** Filial, banco e período: o que vale igual para a lista e para os cartões (a situação escolhida filtra só a lista). */
function noPeriodo<Q extends { eq: (c: string, v: string) => Q; gte: (c: string, v: string) => Q; lte: (c: string, v: string) => Q }>(q: Q, f: FiltrosSangrias) {
  let c = q.gte("data_deposito", f.de).lte("data_deposito", f.ate);
  if (f.filial) c = c.eq("branch_id", f.filial);
  if (f.conta) c = c.eq("conta_id", f.conta);
  return c;
}

export async function listarSangrias(f: FiltrosSangrias) {
  const supabase = await createClient();
  const { linhas: itens, ...lista } = await lerLista(
    (de, ate) => {
      const q = noPeriodo(supabase.from("caixa_sangrias").select(COLUNAS, { count: "exact" }), f);
      return (f.situacao ? q.eq("situacao", f.situacao) : q).order("data_deposito", { ascending: false }).order("criada_em", { ascending: false }).order("id").range(de, ate);
    },
    f.pagina,
    TAMANHO_PAGINA_SANGRIAS,
  );
  // quantos comprovantes cada uma tem: a conferência em lote só deixa marcar as que têm
  const ids = itens.map((s) => s.id);
  const anexos = ids.length ? await lerTudo((de, ate) => supabase.from("sangria_anexos").select("sangria_id").in("sangria_id", ids).order("id").range(de, ate)) : [];
  const qtdAnexos = new Map<string, number>();
  for (const a of anexos) qtdAnexos.set(a.sangria_id, (qtdAnexos.get(a.sangria_id) ?? 0) + 1);
  return { ...lista, itens, qtdAnexos };
}

/** Quantas sangrias e quanto dinheiro em cada situação, na filial, no banco e no período escolhidos. */
export async function totaisSangrias(f: FiltrosSangrias) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sangrias_totais", { p_de: f.de, p_ate: f.ate, p_filial: f.filial, p_conta: f.conta });
  if (error && error.code !== FUNCAO_NAO_EXISTE) throw new Error(error.message, { cause: error });
  // antes da migração 0270 a soma é feita aqui, lendo todas as páginas
  const linhas = error
    ? (await lerTudo((de, ate) => noPeriodo(supabase.from("caixa_sangrias").select("situacao, valor"), f).order("id").range(de, ate))).map((l) => ({ ...l, qtd: 1 }))
    : data;
  const somas = { pendente: { qtd: 0, valor: 0 }, conferida: { qtd: 0, valor: 0 }, cancelada: { qtd: 0, valor: 0 } };
  for (const l of linhas) {
    if (!ehSituacaoSangria(l.situacao)) continue;
    const s = somas[l.situacao];
    s.qtd += Number(l.qtd);
    s.valor = Math.round((s.valor + Number(l.valor)) * 100) / 100;
  }
  return somas;
}

export async function obterSangria(id: string) {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const [sangria, anexos] = await Promise.all([
    dados(supabase.from("caixa_sangrias").select(COLUNAS).eq("id", id).maybeSingle()),
    dados(supabase.from("sangria_anexos").select("id, nome, mime, tamanho, enviado_por_nome, criado_em, storage_path").eq("sangria_id", id).order("criado_em")),
  ]);
  return sangria && { ...sangria, anexos };
}

/** Conferidas que ainda não estão no Omie e podem ir na próxima leva (sem as barradas e as parecidas, que esperam decisão). */
export async function contarSangriasParaOmie() {
  const supabase = await createClient();
  return contar(
    supabase
      .from("caixa_sangrias")
      .select("id", { count: "exact", head: true })
      .eq("situacao", "conferida")
      .is("omie_codigo", null)
      .or("omie_situacao.is.null,omie_situacao.eq.erro")
      .gte("criada_em", INICIO_SANGRIAS_NO_OMIE),
  );
}

/** Lojas em que a pessoa pode cadastrar e contas da Carteira para escolher (pelas funções do banco). */
export async function opcoesDeCadastro() {
  const supabase = await createClient();
  const [lojas, contas] = await Promise.all([dados(supabase.rpc("lojas_para_sangria")), dados(supabase.rpc("contas_para_deposito"))]);
  return { lojas, contas };
}
