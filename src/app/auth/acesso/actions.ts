"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { registrarAuditoria } from "@/lib/auditoria";
import { linkDoToken, TOKEN_ACESSO } from "@/lib/auth/acesso-link";
import { COOKIE_TROCA_SENHA, gerarCookieTrocaSenha, VALIDADE_TROCA_SENHA_S } from "@/lib/auth/troca-senha";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * "Criar minha senha" no link do e-mail: confere o link do portal (que não expira), cria na hora um link do Supabase
 * (sem e-mail), usa em seguida para abrir a sessão neste navegador e leva para a tela de definir a senha.
 */
export async function abrirAcesso(fd: FormData) {
  const token = String(fd.get("token") ?? "");
  if (!TOKEN_ACESSO.test(token)) redirect("/login?erro=link_invalido");
  const voltar = (erro?: string) => redirect(`/auth/acesso/${token}${erro ? `?erro=${erro}` : ""}`);
  const admin = createAdminClient();
  if (!admin) return voltar("servidor");
  const link = await linkDoToken(admin, token);
  if (!link || link.usado || !link.ativo) return voltar();

  const { data: conta } = await admin.auth.admin.getUserById(link.profileId);
  const email = conta.user?.email;
  if (!email) return voltar("conta");
  const supabase = await createClient();
  // recuperação serve para quem já tem senha e para quem nunca entrou (confirma o e-mail); o convite fica de reserva
  let userId: string | null = null;
  for (const tipo of ["recovery", "invite"] as const) {
    const { data: gerado, error } = await admin.auth.admin.generateLink({ type: tipo, email });
    const tokenHash = gerado?.properties?.hashed_token;
    if (error || !tokenHash) continue;
    const { data, error: erroSessao } = await supabase.auth.verifyOtp({ type: tipo, token_hash: tokenHash });
    if (!erroSessao && data.user?.id) {
      userId = data.user.id;
      break;
    }
  }
  if (userId !== link.profileId) return voltar("sessao");

  await admin.from("acesso_links").update({ aberto_em: new Date().toISOString() }).eq("id", link.id);
  await registrarAuditoria(admin, { userId, acao: "senha", entidade: "profiles", registroId: userId, novo: { acesso: link.motivo === "convite" ? "link do convite aberto" : "link de nova senha aberto" } });
  const jar = await cookies();
  // quem chegou pelo link pode definir a senha nos próximos 15 minutos (depois, é só abrir o link de novo)
  jar.set(COOKIE_TROCA_SENHA, gerarCookieTrocaSenha(userId), { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: VALIDADE_TROCA_SENHA_S });
  redirect("/auth/atualizar-senha");
}
