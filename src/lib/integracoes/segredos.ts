// Segredos das integrações (Trier, Omie…) guardados no Supabase Vault (criptografado), gravados e lidos só por
// funções SQL security definer (migração 0023): admin grava; admin e financeiro usam (quem opera as integrações).
// Desde a migração 0130 a leitura em texto puro NÃO é mais liberada para o login do usuário pela API: o servidor
// pergunta ao banco se a pessoa pode (integracao_posso_ler) e só então lê pela função de serviço (service_role).
// Nunca vão para o navegador: as telas recebem só "configurado" e o final da chave. Variáveis de ambiente continuam
// valendo como alternativa (quem já configurou na Vercel não precisa mudar nada).
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

type Cliente = SupabaseClient<Database>;

export const SEGREDOS = {
  trier_url: "integ_trier_url",
  trier_usuario: "integ_trier_usuario",
  trier_senha: "integ_trier_senha",
  omie_nazario_app_key: "integ_omie_nazario_app_key",
  omie_nazario_app_secret: "integ_omie_nazario_app_secret",
  omie_varela_app_key: "integ_omie_varela_app_key",
  omie_varela_app_secret: "integ_omie_varela_app_secret",
  smtp_host: "integ_smtp_host",
  smtp_porta: "integ_smtp_porta",
  smtp_usuario: "integ_smtp_usuario",
  smtp_senha: "integ_smtp_senha",
  bunker_auth: "integ_bunker_auth",
  click_email: "integ_click_email",
  click_senha: "integ_click_senha",
  google_maps: "integ_google_maps",
} as const;
export type NomeSegredo = (typeof SEGREDOS)[keyof typeof SEGREDOS];

/** Lê segredos para quem está logado: o banco confere o papel (admin/financeiro, ativo) e a leitura em si é feita
 *  no servidor com a service_role — o login do usuário nunca recebe a senha pela API. */
export async function lerSegredos(supabase: Cliente, nomes: NomeSegredo[]): Promise<Partial<Record<NomeSegredo, string>>> {
  const { data: pode, error: e1 } = await supabase.rpc("integracao_posso_ler");
  if (e1) throw new Error(`Não consegui conferir a permissão das integrações: ${e1.message}`);
  if (!pode) throw new Error("Sem permissão para usar as integrações.");
  const admin = createAdminClient();
  if (!admin) throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.");
  const { data, error } = await admin.rpc("integracao_ler_segredos_servico", { p_nomes: nomes });
  if (error) throw new Error(`Não consegui ler as integrações: ${error.message}`);
  const out: Partial<Record<NomeSegredo, string>> = {};
  for (const r of data ?? []) if (r.valor) out[r.nome as NomeSegredo] = r.valor;
  return out;
}

/** Grava (ou apaga, se vazio) um segredo. Só admin — a função SQL confere. */
export async function salvarSegredo(supabase: Cliente, nome: NomeSegredo, valor: string | null | undefined) {
  const { error } = await supabase.rpc("integracao_salvar_segredo", { p_nome: nome, p_valor: valor?.trim() ?? "" });
  if (error) throw new Error(error.message);
}

export type StatusSegredo = { configurado: boolean; final: string; atualizadoEm: string | null };

/** Para as telas: se cada segredo existe, os 4 últimos caracteres (só para chaves) e quando foi alterado. */
export async function statusSegredos(supabase: Cliente): Promise<Record<NomeSegredo, StatusSegredo>> {
  const { data, error } = await supabase.rpc("integracao_status_segredos");
  if (error) throw new Error(`Não consegui ler o status das integrações: ${error.message}`);
  const porNome = new Map((data ?? []).map((r) => [r.nome, r]));
  const out = {} as Record<NomeSegredo, StatusSegredo>;
  for (const nome of Object.values(SEGREDOS)) {
    const r = porNome.get(nome);
    const mostraFinal = /app_key$/.test(nome);
    out[nome] = { configurado: !!r, final: r && mostraFinal ? r.final : "", atualizadoEm: r?.atualizado_em ?? null };
  }
  return out;
}

// ---------- resolução com fallback para variáveis de ambiente ----------

export type CredenciaisTrier = { url: string; usuario: string; senha: string; origem: "sistema" | "ambiente" | null };
const TRIER_URL_PADRAO = "http://redefct.ddns.com.br:4647/sgfpod1/";
const comBarra = (u: string) => (u.endsWith("/") ? u : `${u}/`);

/** Trier: primeiro o que foi gravado na tela de Integrações; se não houver, as variáveis TRIER_*. */
export async function credenciaisTrier(supabase: Cliente): Promise<CredenciaisTrier> {
  let s: Partial<Record<NomeSegredo, string>> = {};
  try {
    s = await lerSegredos(supabase, [SEGREDOS.trier_url, SEGREDOS.trier_usuario, SEGREDOS.trier_senha]);
  } catch {
    /* sem permissão de leitura: cai no ambiente */
  }
  return resolverTrier(s);
}

/** O mesmo, para as rotinas automáticas (cron), que rodam sem usuário: lê pelo cliente service_role. */
export async function credenciaisTrierServico(admin: Cliente): Promise<CredenciaisTrier> {
  const { data } = await admin.rpc("integracao_ler_segredos_servico", { p_nomes: [SEGREDOS.trier_url, SEGREDOS.trier_usuario, SEGREDOS.trier_senha] });
  const s: Partial<Record<NomeSegredo, string>> = {};
  for (const r of data ?? []) if (r.valor) s[r.nome as NomeSegredo] = r.valor;
  return resolverTrier(s);
}

function resolverTrier(s: Partial<Record<NomeSegredo, string>>): CredenciaisTrier {
  if (s.integ_trier_usuario && s.integ_trier_senha) {
    return { url: comBarra((s.integ_trier_url || process.env.TRIER_URL || TRIER_URL_PADRAO).trim()), usuario: s.integ_trier_usuario, senha: s.integ_trier_senha, origem: "sistema" };
  }
  const usuario = (process.env.TRIER_USUARIO ?? "").trim();
  const senha = process.env.TRIER_SENHA ?? "";
  return { url: comBarra((s.integ_trier_url || process.env.TRIER_URL || TRIER_URL_PADRAO).trim()), usuario, senha, origem: usuario && senha ? "ambiente" : null };
}

export type ChavesOmie = { app_key: string; app_secret: string; origem: "sistema" | "ambiente" };

/** Omie, para as rotinas automáticas (cron, sem usuário): lê pelo cliente service_role; sem chave gravada, o ambiente. */
export async function chavesOmieServico(admin: Cliente, empresa: "nazario" | "varela"): Promise<ChavesOmie | null> {
  const nomeKey = empresa === "nazario" ? SEGREDOS.omie_nazario_app_key : SEGREDOS.omie_varela_app_key;
  const nomeSecret = empresa === "nazario" ? SEGREDOS.omie_nazario_app_secret : SEGREDOS.omie_varela_app_secret;
  const { data } = await admin.rpc("integracao_ler_segredos_servico", { p_nomes: [nomeKey, nomeSecret] });
  const s: Partial<Record<NomeSegredo, string>> = {};
  for (const r of data ?? []) if (r.valor) s[r.nome as NomeSegredo] = r.valor;
  if (s[nomeKey] && s[nomeSecret]) return { app_key: s[nomeKey]!, app_secret: s[nomeSecret]!, origem: "sistema" };
  const prefixo = empresa === "nazario" ? "OMIE_NAZARIO" : "OMIE_VARELA";
  const app_key = process.env[`${prefixo}_APP_KEY`]?.trim();
  const app_secret = process.env[`${prefixo}_APP_SECRET`]?.trim();
  return app_key && app_secret ? { app_key, app_secret, origem: "ambiente" } : null;
}

/** Omie: chaves gravadas na tela de Integrações ou, se não houver, OMIE_<EMPRESA>_APP_KEY/SECRET. */
export async function chavesOmieDe(supabase: Cliente, empresa: "nazario" | "varela"): Promise<ChavesOmie | null> {
  const nomeKey = empresa === "nazario" ? SEGREDOS.omie_nazario_app_key : SEGREDOS.omie_varela_app_key;
  const nomeSecret = empresa === "nazario" ? SEGREDOS.omie_nazario_app_secret : SEGREDOS.omie_varela_app_secret;
  let s: Partial<Record<NomeSegredo, string>> = {};
  try {
    s = await lerSegredos(supabase, [nomeKey, nomeSecret]);
  } catch {
    /* idem */
  }
  if (s[nomeKey] && s[nomeSecret]) return { app_key: s[nomeKey]!, app_secret: s[nomeSecret]!, origem: "sistema" };
  const prefixo = empresa === "nazario" ? "OMIE_NAZARIO" : "OMIE_VARELA";
  const app_key = process.env[`${prefixo}_APP_KEY`]?.trim();
  const app_secret = process.env[`${prefixo}_APP_SECRET`]?.trim();
  return app_key && app_secret ? { app_key, app_secret, origem: "ambiente" } : null;
}

/** Bunker (CRM, API ConsultaVendasLote): o authorizationCode gravado na tela de Integrações; senão BUNKER_AUTH_CODE. */
export async function chaveBunkerServico(admin: Cliente): Promise<string | null> {
  const { data } = await admin.rpc("integracao_ler_segredos_servico", { p_nomes: [SEGREDOS.bunker_auth] });
  const v = (data ?? []).find((r) => r.nome === SEGREDOS.bunker_auth)?.valor;
  return v || process.env.BUNKER_AUTH_CODE?.trim() || null;
}

/** O mesmo, para quem está logado (admin/financeiro): o banco confere a permissão antes de ler. */
export async function chaveBunker(supabase: Cliente): Promise<string | null> {
  try {
    const s = await lerSegredos(supabase, [SEGREDOS.bunker_auth]);
    if (s.integ_bunker_auth) return s.integ_bunker_auth;
  } catch {
    /* sem permissão de leitura: cai no ambiente */
  }
  return process.env.BUNKER_AUTH_CODE?.trim() || null;
}

/** Click (Click Solutions BI): e-mail e senha do usuário do robô, gravados na tela de Integrações (sem alternativa no ambiente). */
export async function credenciaisClickServico(admin: Cliente): Promise<{ email: string; senha: string } | null> {
  const { data } = await admin.rpc("integracao_ler_segredos_servico", { p_nomes: [SEGREDOS.click_email, SEGREDOS.click_senha] });
  const s: Partial<Record<NomeSegredo, string>> = {};
  for (const r of data ?? []) if (r.valor) s[r.nome as NomeSegredo] = r.valor;
  return s.integ_click_email && s.integ_click_senha ? { email: s.integ_click_email, senha: s.integ_click_senha } : null;
}

/** O mesmo, para quem está logado (admin/financeiro): o banco confere a permissão antes de ler. */
export async function credenciaisClick(supabase: Cliente): Promise<{ email: string; senha: string } | null> {
  try {
    const s = await lerSegredos(supabase, [SEGREDOS.click_email, SEGREDOS.click_senha]);
    return s.integ_click_email && s.integ_click_senha ? { email: s.integ_click_email, senha: s.integ_click_senha } : null;
  } catch {
    return null;
  }
}

/**
 * Google Maps (Places API): a chave da conta do Google da FCT, para achar as empresas perto de cada loja
 * (Micromarketing). Lida só no servidor, com a service_role, depois que a tela conferiu quem pede; nunca vai para o
 * navegador. GOOGLE_MAPS_API_KEY no ambiente vale como alternativa.
 */
export async function chaveGoogleMapsServico(admin: Cliente): Promise<string | null> {
  const { data } = await admin.rpc("integracao_ler_segredos_servico", { p_nomes: [SEGREDOS.google_maps] });
  const v = (data ?? []).find((r) => r.nome === SEGREDOS.google_maps)?.valor;
  return v || process.env.GOOGLE_MAPS_API_KEY?.trim() || null;
}
