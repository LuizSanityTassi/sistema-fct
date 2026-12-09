// SÓ SERVIDOR. Links de criar/redefinir senha que não expiram (migração 0202, pedido do Luiz em 09/12/2026).
// O e-mail sai pela caixa do sistema (nao-responda) com um link do próprio portal: /auth/acesso/<token>. O link do
// Supabase, que vence em horas e que o antivírus do e-mail às vezes "abre" antes da pessoa, só é criado na hora em
// que ela clica em "Criar minha senha". O link vale até a senha ser criada (aí todos os links da pessoa param).
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { configSmtp, montarMensagem, remetente, transporteSmtp, type MensagemSimples } from "@/lib/email";
import type { Database } from "@/lib/supabase/types";

type Admin = SupabaseClient<Database>;
export type MotivoAcesso = "convite" | "recuperacao";
export type PessoaAcesso = { id: string; nome: string; email: string };

export const TOKEN_ACESSO = /^[A-Za-z0-9_-]{40,64}$/;
const hashDoToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** A caixa de e-mail do sistema está configurada? Sem ela, os e-mails de senha continuam sendo os do Supabase. */
export async function smtpPronto(admin: Admin) {
  try {
    return (await configSmtp(admin)).configurado;
  } catch {
    return false;
  }
}

function mensagem(p: PessoaAcesso, motivo: MotivoAcesso, link: string): { assunto: string; m: MensagemSimples } {
  const nome = p.nome.trim().split(/\s+/)[0] || p.nome;
  if (motivo === "convite")
    return {
      assunto: "Crie sua senha do Portal FCT",
      m: {
        titulo: "Seu acesso ao Portal FCT está pronto",
        paragrafos: [`Olá, ${nome}.`, "Clique no botão abaixo para criar a sua senha de acesso ao Portal de Gestão FCT.", "Este link não expira: ele vale até você criar a senha. Depois, entre sempre com o seu e-mail e a senha."],
        detalhes: [["E-mail de acesso", p.email]],
        botao: { texto: "Criar minha senha", href: link },
        rodape: "Se você não esperava este e-mail, pode ignorá-lo.",
      },
    };
  return {
    assunto: "Redefinir sua senha do Portal FCT",
    m: {
      titulo: "Criar uma nova senha",
      paragrafos: [`Olá, ${nome}.`, "Recebemos um pedido para criar uma nova senha de acesso ao Portal de Gestão FCT. Clique no botão abaixo para escolher a nova senha.", "Este link não expira: ele vale até você criar a nova senha."],
      detalhes: [["E-mail de acesso", p.email]],
      botao: { texto: "Criar nova senha", href: link },
      rodape: "Se não foi você que pediu, ignore este e-mail: a sua senha atual continua valendo.",
    },
  };
}

/**
 * Cria um link para cada pessoa e manda o e-mail pela caixa do sistema (uma conexão para todos). Para antes de
 * estourar o prazo (o resto fica para o próximo clique). Sem caixa configurada, não manda nada (`semSmtp`).
 */
export async function enviarLinksAcesso(admin: Admin, pessoas: PessoaAcesso[], motivo: MotivoAcesso, base: string, criadoPor: string | null, prazoMs = 240_000) {
  const enviados: string[] = [];
  const falhas: string[] = [];
  let parou: "tempo" | null = null;
  const smtp = await configSmtp(admin);
  if (!smtp.configurado) return { enviados, falhas, parou, semSmtp: true };
  const inicio = Date.now();
  const correio = transporteSmtp(smtp);
  try {
    for (const p of pessoas) {
      if (Date.now() - inicio > prazoMs) {
        parou = "tempo";
        break;
      }
      const token = randomBytes(32).toString("base64url");
      const { error } = await admin.from("acesso_links").insert({ profile_id: p.id, token_hash: hashDoToken(token), motivo, criado_por: criadoPor });
      if (error) {
        falhas.push(`${p.nome} (${p.email}): ${error.message}`);
        continue;
      }
      const { assunto, m } = mensagem(p, motivo, `${base.replace(/\/$/, "")}/auth/acesso/${token}`);
      const { html, texto } = montarMensagem(m);
      try {
        await correio.sendMail({ from: remetente(smtp), to: { name: p.nome, address: p.email }, subject: assunto, text: texto, html });
        enviados.push(p.id);
      } catch (e) {
        falhas.push(`${p.nome} (${p.email}): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    correio.close();
  }
  return { enviados, falhas, parou, semSmtp: false };
}

/** Perfil ativo com esse e-mail (o login do Supabase é o e-mail em minúsculas). */
export async function perfilPorEmail(admin: Admin, email: string): Promise<PessoaAcesso | null> {
  const e = email.trim();
  if (!e) return null;
  const { data } = await admin.from("profiles").select("id, nome, email").in("email", [...new Set([e, e.toLowerCase()])]).eq("ativo", true).limit(1);
  const p = data?.[0];
  return p?.email ? { id: p.id, nome: p.nome, email: p.email } : null;
}

/** Já saiu um link de redefinição para a pessoa há pouco? (a tela pública não vira um disparador de e-mails) */
export async function recuperacaoRecente(admin: Admin, profileId: string, segundos = 60) {
  const { count } = await admin
    .from("acesso_links")
    .select("id", { count: "exact", head: true })
    .eq("profile_id", profileId)
    .eq("motivo", "recuperacao")
    .gt("criado_em", new Date(Date.now() - segundos * 1000).toISOString());
  return (count ?? 0) > 0;
}

export type LinkAcesso = { id: string; profileId: string; motivo: MotivoAcesso; usado: boolean; ativo: boolean; nome: string; email: string | null };

export async function linkDoToken(admin: Admin, token: string): Promise<LinkAcesso | null> {
  if (!TOKEN_ACESSO.test(token)) return null;
  const { data } = await admin.from("acesso_links").select("id, profile_id, motivo, usado_em").eq("token_hash", hashDoToken(token)).maybeSingle();
  if (!data) return null;
  const { data: p } = await admin.from("profiles").select("nome, email, ativo").eq("id", data.profile_id).maybeSingle();
  if (!p) return null;
  return { id: data.id, profileId: data.profile_id, motivo: data.motivo === "convite" ? "convite" : "recuperacao", usado: !!data.usado_em, ativo: p.ativo, nome: p.nome, email: p.email };
}

/** Senha criada: todos os links abertos da pessoa param de funcionar. */
export async function encerrarLinksAcesso(admin: Admin, profileId: string) {
  await admin.from("acesso_links").update({ usado_em: new Date().toISOString() }).eq("profile_id", profileId).is("usado_em", null);
}
