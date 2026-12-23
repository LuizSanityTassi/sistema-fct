// Chamados nos grupos de WhatsApp dos setores (só servidor). O agente do escritório (Desktop\agente-whatsapp) conecta um
// número pelo QR code e pergunta ao portal o que mandar; a chave dele fica só como SHA-256 em wpp_agente.token_hash.
import { CATEGORIA_CHAMADO_LABEL, PRIORIDADE_LABEL, type CategoriaChamado } from "@/lib/chamados/rotulos";
import { rotuloTipo } from "@/lib/chamados/tipos";
import { dados, mensagemDoErro } from "@/lib/data/consulta";
import { SITE } from "@/lib/email";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/** Nome do setor no grupo (RH e DP ficam juntos no grupo do RH). */
export const SETOR_WPP: Record<CategoriaChamado, string> = { ...CATEGORIA_CHAMADO_LABEL, rh: "RH / DP" };

export type ItemFila = { id: number; grupo: string; mensagem: string };

/** Texto do chamado novo para o grupo (formatação do WhatsApp: *negrito*). Null: o chamado não existe mais. Falha de leitura vira exceção. */
export async function mensagemDoChamado(admin: Admin, ticketId: string): Promise<string | null> {
  const t = await dados(
    admin.from("tickets").select("id, numero, titulo, descricao, categoria, subcategoria, prioridade, branch_id, solicitante").eq("id", ticketId).maybeSingle(),
  );
  if (!t) return null;
  const [filial, quem] = await Promise.all([
    t.branch_id ? dados(admin.from("branches").select("codigo, nome").eq("id", t.branch_id).maybeSingle()) : null,
    t.solicitante ? dados(admin.from("profiles").select("nome").eq("id", t.solicitante).maybeSingle()) : null,
  ]);
  const tipo = rotuloTipo(t.subcategoria);
  const descricao = (t.descricao ?? "").trim();
  const linhas = [
    `🎫 *Novo chamado #${t.numero}* — ${SETOR_WPP[t.categoria]}`,
    `*${t.titulo}*`,
    [tipo ? `Tipo: ${tipo}` : null, filial ? `Filial: ${filial.codigo} ${filial.nome}` : null, `Prioridade: ${PRIORIDADE_LABEL[t.prioridade]}`].filter(Boolean).join(" · "),
    quem?.nome ? `Aberto por: ${quem.nome}` : null,
    descricao ? `\n${descricao.length > 600 ? `${descricao.slice(0, 600)}…` : descricao}` : null,
    `\n🔗 ${SITE}/chamados/${t.id}`,
  ];
  return linhas.filter((l) => l !== null).join("\n");
}

/** Tentativas antes de desistir (a mesma conta está em wpp_reservar_fila, no banco). */
const MAX_TENTATIVAS = 8;

/**
 * O que o agente manda agora (até 20). O banco já reserva cada item por 10 minutos, para não sair duas vezes, e pula chamado encerrado.
 * Falha ao ler a fila vira exceção; o aviso que não deu para montar continua na fila e volta quando a reserva vencer.
 */
export async function pendentesDaFila(admin: Admin): Promise<ItemFila[]> {
  const fila = await dados(admin.rpc("wpp_reservar_fila", { p_limite: 20 }));
  const out: ItemFila[] = [];
  for (const f of fila) {
    try {
      const mensagem = f.mensagem ?? (f.ticket_id ? await mensagemDoChamado(admin, f.ticket_id) : null);
      if (mensagem) out.push({ id: f.id, grupo: f.grupo_jid, mensagem });
      else await dados(admin.from("wpp_fila").update({ tentativas: MAX_TENTATIVAS, erro: "chamado não encontrado" }).eq("id", f.id).select("id"));
    } catch (e) {
      console.error(`[whatsapp] montar o aviso ${f.id}:`, mensagemDoErro(e)); // os outros seguem
    }
  }
  return out;
}

/**
 * Anota o que o agente mandou. Contar de novo o mesmo envio não muda nada; falha ao gravar vira exceção. O que não saiu espera cada vez
 * mais para tentar de novo: 1, 2, 4… minutos, até 1 hora.
 */
export async function anotarEnvios(admin: Admin, resultados: unknown[], agora: string) {
  const validos = (resultados.slice(0, 50) as ({ id?: unknown; ok?: unknown; erro?: unknown } | null)[]).flatMap((r) => (typeof r?.id === "number" ? [{ id: r.id, ok: r.ok === true, erro: r.erro }] : []));
  const enviados = validos.filter((r) => r.ok).map((r) => r.id);
  if (enviados.length) await dados(admin.from("wpp_fila").update({ enviado_em: agora, erro: null }).in("id", enviados).is("enviado_em", null).select("id"));
  for (const r of validos.filter((x) => !x.ok)) {
    const f = await dados(admin.from("wpp_fila").select("tentativas").eq("id", r.id).is("enviado_em", null).maybeSingle());
    if (!f) continue;
    const tentativas = f.tentativas + 1;
    const reservado_ate = new Date(Date.now() + Math.min(60, 2 ** (tentativas - 1)) * 60_000).toISOString();
    await dados(admin.from("wpp_fila").update({ tentativas, reservado_ate, erro: typeof r.erro === "string" ? r.erro.slice(0, 300) : "falhou" }).eq("id", r.id).is("enviado_em", null).select("id"));
  }
}
