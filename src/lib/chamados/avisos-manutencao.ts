// Avisos dos chamados no sino (SÓ SERVIDOR). Quem fez a ação não recebe o próprio aviso.
// - avisarManutencao: a equipe toda (cargo Manutenção ou subcargo Equipe de manutenção), quando abrem um chamado ou lançam um gasto.
// - avisarEnvolvidos: quem abriu e quem atende o chamado, a cada comentário, situação ou troca de responsável.
// O aviso para os outros só o servidor cria (service_role): pelo RLS cada pessoa só insere aviso para si.
// Falha aqui nunca derruba a ação principal: só vai para o log.
import { createAdminClient } from "@/lib/supabase/admin";

export type AvisoManutencao = {
  /** quem fez a ação (não recebe o aviso) */
  autorId: string;
  titulo: string;
  detalhe: string | null;
  href: string;
  severidade?: "atencao" | "info";
};

async function avisar(a: AvisoManutencao, quem: { ids: (string | null)[]; equipe: boolean }) {
  try {
    const admin = createAdminClient();
    if (!admin) return;
    const ids = [...new Set(quem.ids.filter((id): id is string => !!id))];
    if (ids.length === 0 && !quem.equipe) return;
    const filtros = [ids.length ? `id.in.(${ids.join(",")})` : null, quem.equipe ? "papel.eq.manutencao,equipe_manutencao.eq.true" : null].filter(Boolean).join(",");
    const { data: pessoas, error } = await admin.from("profiles").select("id").eq("ativo", true).or(filtros).neq("id", a.autorId);
    if (error) throw error;
    if (!pessoas || pessoas.length === 0) return;
    const { error: erroAviso } = await admin.from("avisos").insert(
      pessoas.map((p) => ({
        user_id: p.id,
        // tipo aceito pelo banco desde a 0216; vale para os avisos de chamado de qualquer setor
        tipo: "chamado_manutencao",
        severidade: a.severidade ?? "atencao",
        titulo: a.titulo.slice(0, 300),
        detalhe: a.detalhe ? a.detalhe.slice(0, 8000) : null,
        href: a.href,
      })),
    );
    if (erroAviso) throw erroAviso;
  } catch (e) {
    console.error("[avisos] chamados:", e instanceof Error ? e.message : (e as { message?: string })?.message ?? e);
  }
}

export const avisarManutencao = (a: AvisoManutencao) => avisar(a, { ids: [], equipe: true });

type ChamadoAviso = { id: string; solicitante: string | null; responsavel: string | null; categoria: string };

/** Avisa quem abriu e quem atende. `equipe`: também a manutenção toda, quando o chamado é dela (ex.: reaberto ou ainda sem responsável). */
export const avisarEnvolvidos = (t: ChamadoAviso, a: Omit<AvisoManutencao, "href">, equipe = false) =>
  avisar({ ...a, href: `/chamados/${t.id}` }, { ids: [t.solicitante, t.responsavel], equipe: equipe && t.categoria === "manutencao" });
