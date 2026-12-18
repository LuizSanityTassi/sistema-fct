// Aviso no sino para quem é da manutenção (SÓ SERVIDOR): cargo Manutenção ou subcargo Equipe de manutenção, ativos.
// Usado quando abrem um chamado de manutenção ou lançam um gasto nele. Quem fez a ação não recebe o próprio aviso.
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

export async function avisarManutencao(a: AvisoManutencao) {
  try {
    const admin = createAdminClient();
    if (!admin) return;
    const { data: pessoas, error } = await admin
      .from("profiles")
      .select("id")
      .eq("ativo", true)
      .or("papel.eq.manutencao,equipe_manutencao.eq.true")
      .neq("id", a.autorId);
    if (error) throw error;
    if (!pessoas || pessoas.length === 0) return;
    const { error: erroAviso } = await admin.from("avisos").insert(
      pessoas.map((p) => ({
        user_id: p.id,
        tipo: "chamado_manutencao",
        severidade: a.severidade ?? "atencao",
        titulo: a.titulo.slice(0, 300),
        detalhe: a.detalhe ? a.detalhe.slice(0, 8000) : null,
        href: a.href,
      })),
    );
    if (erroAviso) throw erroAviso;
  } catch (e) {
    console.error("[avisos] manutenção:", e instanceof Error ? e.message : e);
  }
}
