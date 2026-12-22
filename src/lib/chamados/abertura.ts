// Abertura de chamado no servidor: a mesma para "Novo chamado" e "Solicitar acesso".
import "server-only";
import { registrarAuditoria } from "@/lib/auditoria";
import type { Sessao } from "@/lib/auth/session";
import { mensagemDoErro } from "@/lib/data/consulta";
import type { createClient } from "@/lib/supabase/server";
import type { CategoriaChamado, PrioridadeChamado } from "./rotulos";

type Cliente = Awaited<ReturnType<typeof createClient>>;
export type NovoChamado = {
  titulo: string;
  descricao: string | null;
  categoria: CategoriaChamado;
  /** Tipo do chamado (src/lib/chamados/tipos.ts). */
  subcategoria: string;
  prioridade: PrioridadeChamado;
  branch_id: string | null;
  /** Equipamento do inventário de TI (migração 0290); só vai para o banco quando foi escolhido. */
  asset_id?: string;
};
type Aberto = { id: string; numero: number };

const CHAVE_REPETIDA = "23505";
const COLUNA_NAO_LIBERADA = "42501";
const NAO_ABRIU = "Não foi possível abrir o chamado. Tente de novo daqui a pouco.";

/** O chamado que este mesmo formulário já abriu, se o conteúdo for o mesmo. */
export async function chamadoDoPedido(supabase: Cliente, sessao: Sessao, pedido: string, novo: NovoChamado): Promise<Aberto | null> {
  const { data, error } = await supabase.from("tickets").select("id, numero, titulo, descricao, subcategoria, branch_id").eq("id", pedido).eq("solicitante", sessao.id).maybeSingle();
  if (error) throw new Error(error.message, { cause: error });
  const iguais = data && (["titulo", "descricao", "subcategoria", "branch_id"] as const).every((c) => data[c] === novo[c]);
  return iguais ? { id: data.id, numero: data.numero } : null;
}

/**
 * Grava o chamado, o primeiro registro da linha do tempo e a auditoria. `pedido` é o código que a tela gerou junto com o
 * formulário e vira o id do chamado: se a resposta se perder no caminho e a pessoa enviar de novo, ela vai para o chamado que já
 * existe (`repetido`) em vez de abrir outro. Quem volta ao formulário e escreve outra coisa abre um chamado novo.
 * Antes da migração 0290 o banco não aceita esse código: o chamado abre do mesmo jeito, só sem a proteção do reenvio.
 */
export async function abrirTicket(supabase: Cliente, sessao: Sessao, pedido: string | undefined, novo: NovoChamado): Promise<(Aberto & { repetido: boolean }) | { erro: string }> {
  const gravar = (id?: string) =>
    supabase
      .from("tickets")
      .insert({ ...novo, ...(id && { id }), solicitante: sessao.id, status: "aberto" })
      .select("id, numero")
      .single();
  let r = await gravar(pedido);
  if (pedido && r.error?.code === COLUNA_NAO_LIBERADA) r = await gravar();
  if (pedido && r.error?.code === CHAVE_REPETIDA) {
    try {
      const anterior = await chamadoDoPedido(supabase, sessao, pedido, novo);
      if (anterior) return { ...anterior, repetido: true };
    } catch (e) {
      console.error("[chamados] conferir o reenvio:", mensagemDoErro(e));
      return { erro: "Não consegui conferir se este chamado já foi aberto. Veja na lista de chamados antes de enviar de novo." };
    }
    r = await gravar();
  }
  if (r.error) {
    console.error("[chamados] abrir:", mensagemDoErro(r.error));
    return { erro: NAO_ABRIU };
  }

  const aberto = r.data;
  const { error: erroHistorico } = await supabase.from("ticket_history").insert({ ticket_id: aberto.id, author_id: sessao.id, acao: "aberto", para: novo.titulo });
  if (erroHistorico) console.error("[chamados] histórico:", erroHistorico.message);
  await registrarAuditoria(supabase, {
    userId: sessao.id,
    acao: "criar",
    entidade: "tickets",
    registroId: aberto.id,
    novo: { numero: aberto.numero, titulo: novo.titulo, tipo: novo.subcategoria, categoria: novo.categoria, prioridade: novo.prioridade },
  });
  return { ...aberto, repetido: false };
}
