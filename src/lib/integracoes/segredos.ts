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

type Segredos = Partial<Record<NomeSegredo, string>>;

/** Quem pede não pode ler, ou o servidor está sem a chave de serviço: valem as variáveis de ambiente, sem tratar como falha. */
class SegredosForaDoAlcance extends Error {}

/** Leitura com o cliente service_role (rotinas automáticas, ou depois que o banco conferiu quem pede). Erro do banco vira exceção. */
async function lerPeloServico(admin: Cliente, nomes: NomeSegredo[]): Promise<Segredos> {
  const { data, error } = await admin.rpc("integracao_ler_segredos_servico", { p_nomes: nomes });
  if (error) throw new Error(`Não consegui ler as integrações: ${error.message}`);
  const out: Segredos = {};
  for (const r of data ?? []) if (r.valor) out[r.nome as NomeSegredo] = r.valor;
  return out;
}

/** Lê segredos para quem está logado: o banco confere o papel (admin/financeiro, ativo) e a leitura em si é feita
 *  no servidor com a service_role — o login do usuário nunca recebe a senha pela API. */
export async function lerSegredos(supabase: Cliente, nomes: NomeSegredo[]): Promise<Segredos> {
  const { data: pode, error } = await supabase.rpc("integracao_posso_ler");
  if (error) throw new Error(`Não consegui conferir a permissão das integrações: ${error.message}`);
  if (!pode) throw new SegredosForaDoAlcance("Sem permissão para usar as integrações.");
  const admin = createAdminClient();
  if (!admin) throw new SegredosForaDoAlcance("SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.");
  return lerPeloServico(admin, nomes);
}

/** A falha do banco volta em `erro`: "não consegui ler a senha agora" não é "ninguém cadastrou a senha". */
async function tentarLer(leitura: Promise<Segredos>): Promise<{ s: Segredos; erro?: string }> {
  try {
    return { s: await leitura };
  } catch (e) {
    return { s: {}, erro: e instanceof SegredosForaDoAlcance ? undefined : e instanceof Error ? e.message : String(e) };
  }
}

/** Valor gravado na tela ou do ambiente; null = não cadastrado. Se a leitura falhou e o ambiente não tem, vira exceção. */
function valorOuFalha<T>(gravado: T | null, ambiente: T | null, erro?: string): T | null {
  const v = gravado ?? ambiente;
  if (!v && erro) throw new Error(erro);
  return v;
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

/** `erro`: a leitura falhou e não se sabe se há senha cadastrada (sem usuário e senha e sem `erro` = não cadastrada). */
export type CredenciaisTrier = { url: string; usuario: string; senha: string; origem: "sistema" | "ambiente" | null; erro?: string };

/** Por que o robô do Trier não pode entrar: falha de leitura (é só tentar de novo) ou falta de cadastro. */
export const motivoSemTrier = (c: Pick<CredenciaisTrier, "erro">) =>
  c.erro ? "Não consegui ler agora o usuário e a senha do robô do Trier. Tente de novo em instantes." : "O robô do Trier não tem usuário e senha: o administrador cadastra em Administração → Integrações.";
const TRIER_URL_PADRAO = "http://redefct.ddns.com.br:4647/sgfpod1/";
const comBarra = (u: string) => (u.endsWith("/") ? u : `${u}/`);
const SEGREDOS_TRIER = [SEGREDOS.trier_url, SEGREDOS.trier_usuario, SEGREDOS.trier_senha];

/** Trier: primeiro o que foi gravado na tela de Integrações; se não houver, as variáveis TRIER_*. */
export const credenciaisTrier = async (supabase: Cliente): Promise<CredenciaisTrier> => resolverTrier(await tentarLer(lerSegredos(supabase, SEGREDOS_TRIER)));

/** O mesmo, para as rotinas automáticas (cron), que rodam sem usuário: lê pelo cliente service_role. */
export const credenciaisTrierServico = async (admin: Cliente): Promise<CredenciaisTrier> => resolverTrier(await tentarLer(lerPeloServico(admin, SEGREDOS_TRIER)));

function resolverTrier({ s, erro }: { s: Segredos; erro?: string }): CredenciaisTrier {
  if (s.integ_trier_usuario && s.integ_trier_senha) {
    return { url: comBarra((s.integ_trier_url || process.env.TRIER_URL || TRIER_URL_PADRAO).trim()), usuario: s.integ_trier_usuario, senha: s.integ_trier_senha, origem: "sistema" };
  }
  const usuario = (process.env.TRIER_USUARIO ?? "").trim();
  const senha = process.env.TRIER_SENHA ?? "";
  const url = comBarra((s.integ_trier_url || process.env.TRIER_URL || TRIER_URL_PADRAO).trim());
  return usuario && senha ? { url, usuario, senha, origem: "ambiente" } : { url, usuario, senha, origem: null, erro };
}

export type ChavesOmie = { app_key: string; app_secret: string; origem: "sistema" | "ambiente" };

/** Omie, para as rotinas automáticas (cron, sem usuário): lê pelo cliente service_role; sem chave gravada, o ambiente. */
export const chavesOmieServico = async (admin: Cliente, empresa: "nazario" | "varela"): Promise<ChavesOmie | null> => resolverOmie(empresa, await tentarLer(lerPeloServico(admin, segredosOmie(empresa))));

/** Omie: chaves gravadas na tela de Integrações ou, se não houver, OMIE_<EMPRESA>_APP_KEY/SECRET. Falha de leitura vira exceção. */
export const chavesOmieDe = async (supabase: Cliente, empresa: "nazario" | "varela"): Promise<ChavesOmie | null> => resolverOmie(empresa, await tentarLer(lerSegredos(supabase, segredosOmie(empresa))));

const segredosOmie = (empresa: "nazario" | "varela"): [NomeSegredo, NomeSegredo] =>
  empresa === "nazario" ? [SEGREDOS.omie_nazario_app_key, SEGREDOS.omie_nazario_app_secret] : [SEGREDOS.omie_varela_app_key, SEGREDOS.omie_varela_app_secret];

function resolverOmie(empresa: "nazario" | "varela", { s, erro }: { s: Segredos; erro?: string }): ChavesOmie | null {
  const par = (app_key: string | undefined, app_secret: string | undefined, origem: ChavesOmie["origem"]) => (app_key && app_secret ? { app_key, app_secret, origem } : null);
  const [nomeKey, nomeSecret] = segredosOmie(empresa);
  const prefixo = empresa === "nazario" ? "OMIE_NAZARIO" : "OMIE_VARELA";
  return valorOuFalha(par(s[nomeKey], s[nomeSecret], "sistema"), par(process.env[`${prefixo}_APP_KEY`]?.trim(), process.env[`${prefixo}_APP_SECRET`]?.trim(), "ambiente"), erro);
}

/** Bunker (CRM, API ConsultaVendasLote): o authorizationCode gravado na tela de Integrações; senão BUNKER_AUTH_CODE. */
export const chaveBunkerServico = async (admin: Cliente): Promise<string | null> => resolverBunker(await tentarLer(lerPeloServico(admin, [SEGREDOS.bunker_auth])));

/** O mesmo, para quem está logado (admin/financeiro): o banco confere a permissão antes de ler. */
export const chaveBunker = async (supabase: Cliente): Promise<string | null> => resolverBunker(await tentarLer(lerSegredos(supabase, [SEGREDOS.bunker_auth])));

const resolverBunker = ({ s, erro }: { s: Segredos; erro?: string }) => valorOuFalha(s.integ_bunker_auth ?? null, process.env.BUNKER_AUTH_CODE?.trim() || null, erro);

/** Click (Click Solutions BI): e-mail e senha do usuário do robô, gravados na tela de Integrações (sem alternativa no ambiente). */
export const credenciaisClickServico = async (admin: Cliente): Promise<CredenciaisClick | null> => resolverClick(await tentarLer(lerPeloServico(admin, [SEGREDOS.click_email, SEGREDOS.click_senha])));

/** O mesmo, para quem está logado (admin/financeiro): o banco confere a permissão antes de ler. */
export const credenciaisClick = async (supabase: Cliente): Promise<CredenciaisClick | null> => resolverClick(await tentarLer(lerSegredos(supabase, [SEGREDOS.click_email, SEGREDOS.click_senha])));

type CredenciaisClick = { email: string; senha: string };
const resolverClick = ({ s, erro }: { s: Segredos; erro?: string }) =>
  valorOuFalha<CredenciaisClick>(s.integ_click_email && s.integ_click_senha ? { email: s.integ_click_email, senha: s.integ_click_senha } : null, null, erro);

/**
 * Google Maps (Places API): a chave da conta do Google da FCT, para achar as empresas perto de cada loja
 * (Micromarketing). Lida só no servidor, com a service_role, depois que a tela conferiu quem pede; nunca vai para o
 * navegador. GOOGLE_MAPS_API_KEY no ambiente vale como alternativa.
 */
export async function chaveGoogleMapsServico(admin: Cliente): Promise<string | null> {
  const { s, erro } = await tentarLer(lerPeloServico(admin, [SEGREDOS.google_maps]));
  return valorOuFalha(s.integ_google_maps ?? null, process.env.GOOGLE_MAPS_API_KEY?.trim() || null, erro);
}
