// Robô do Click (Click Solutions BI, plataforma MySeer) — só servidor. Pedido do Luiz em 04/12/2026: a tela de
// Indicadores igual à da NGV, com os números do Click. Como o Click funciona (lido do próprio site em 04/12/2026):
//   1. login: POST myseer-api/api/v1/Login {email, senha = SHA-512 da senha em hex} → token da sessão (vale ~1 h);
//   2. cada painel do menu tem um id; GET PowerBi/Obter/{id}/false → tokenEmbedAnalytics (token só daquele painel)
//      e a hora da última carga dos dados (o Click carrega de madrugada);
//   3. a API de análise (analytics.myseer.com.br) responde POST /query {painelId, visual: {dimensoes, metricas},
//      filtrosGlobais} com as linhas já somadas. Filtro de mês: {mes_atual: false, f_ano_mes: ["Nov/2026"]}.
// Painéis usados: "CMV e MB" (venda, margem, desconto, clientes, itens, por dia/loja/linha), "Painel de Bordo"
// (aproveitamento) e "Excesso" (a foto do estoque: estoque, MediaF, perda, excesso, tempo parado).
import { createHash } from "node:crypto";

const API = "https://myseer-api.myseer.com.br/api/v1/";
const ANALYTICS = "https://analytics.myseer.com.br";

/** Id de cada painel no menu do Click (iguais para todo usuário do cliente FCT). */
export const PAINEIS_CLICK = {
  bordo: "779d5828-1e6c-405f-8960-f6e69cd01932", // Painel de Bordo → painel_bordo
  cmv: "816f02ca-d16d-412f-a630-c53d249dc8ba", // CMV e MB → cmv_mb
  excesso: "96f1d61f-6e4a-40ec-9d36-1d9ad7177321", // Excesso → excesso
} as const;
export type PainelClick = keyof typeof PAINEIS_CLICK;

export type CredenciaisClick = { email: string; senha: string };
export type SessaoClick = { token: string };
export type TokenPainel = { painelId: string; token: string; ultimaCarga: string | null };

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
/** "2026-11-01" → "Nov/2026" (o valor do filtro de mês do Click). */
export const mesDoClick = (mesIso: string) => `${MESES[Number(mesIso.slice(5, 7)) - 1]}/${mesIso.slice(0, 4)}`;

/** "05/11/2026" ou "2026-11-05" → "2026-11-05". */
export function dataDoClick(v: unknown): string | null {
  const s = String(v ?? "").trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export const numClick = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

async function pedir(url: string, init: RequestInit, rotulo: string, tentativas = 3): Promise<Response> {
  let ultimo: unknown;
  for (let t = 0; t < tentativas; t++) {
    try {
      const r = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(90_000) });
      if (r.status >= 500 && t < tentativas - 1) {
        ultimo = new Error(`${rotulo}: o Click respondeu ${r.status}`);
      } else return r;
    } catch (e) {
      ultimo = e;
    }
    await new Promise((ok) => setTimeout(ok, 1500 * (t + 1)));
  }
  throw ultimo instanceof Error ? ultimo : new Error(String(ultimo));
}

const textoErro = async (r: Response) => {
  const t = await r.text().catch(() => "");
  try {
    const j = JSON.parse(t) as { mensagem?: string; message?: string; error?: string; title?: string; errors?: Record<string, string[]> };
    const campos = j.errors ? Object.entries(j.errors).map(([k, v]) => `${k}: ${v.join(" ")}`).join("; ") : "";
    return j.mensagem || j.message || j.error || campos || j.title || t.slice(0, 200);
  } catch {
    return t.slice(0, 200);
  }
};

/** Entra no Click com o usuário do robô. */
export async function entrarClick(cred: CredenciaisClick): Promise<SessaoClick> {
  const senha = createHash("sha512").update(cred.senha, "utf8").digest("hex");
  const r = await pedir(`${API}Login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: cred.email.trim(), senha }) }, "login", 2);
  if (!r.ok) throw new Error(`o Click recusou o login (${r.status}): ${await textoErro(r)}`);
  const j = (await r.json().catch(() => null)) as { token?: string; sucesso?: boolean; mensagem?: string; bloqueado?: boolean; mensagemInadimplencia?: string } | null;
  if (!j) throw new Error("o Click respondeu o login sem dados");
  if (j.bloqueado) throw new Error(`o Click bloqueou o acesso: ${j.mensagem || j.mensagemInadimplencia || "sem motivo informado"}`);
  if (!j.token) throw new Error(`o Click não liberou o login: ${j.mensagem || "usuário ou senha inválidos"}`);
  return { token: j.token };
}

/** Token de um painel (vale só para ele) e a hora da última carga dos dados no Click. */
export async function tokenDoPainel(sessao: SessaoClick, painel: PainelClick): Promise<TokenPainel> {
  const r = await pedir(`${API}PowerBi/Obter/${PAINEIS_CLICK[painel]}/false`, { headers: { Authorization: `Bearer ${sessao.token}` } }, `painel ${painel}`);
  if (!r.ok) throw new Error(`o Click não abriu o painel ${painel} (${r.status}): ${await textoErro(r)}`);
  const j = (await r.json().catch(() => null)) as { tokenEmbedAnalytics?: string; idPainelAnalytics?: string; dataUltimaCarga?: string; mensagem?: string } | null;
  if (!j?.tokenEmbedAnalytics || !j.idPainelAnalytics) throw new Error(`o Click não liberou o painel ${painel}: ${j?.mensagem || "sem token"}`);
  return { painelId: j.idPainelAnalytics, token: j.tokenEmbedAnalytics, ultimaCarga: j.dataUltimaCarga ?? null };
}

export type FiltrosClick = Record<string, boolean | string[]>;
export type LinhaClick = Record<string, string | number | null>;

/** Uma consulta na API de análise: as linhas já somadas pelas dimensões pedidas. */
export async function consultarClick(p: TokenPainel, dimensoes: string[], metricas: string[], filtros: FiltrosClick = {}): Promise<LinhaClick[]> {
  const corpo = {
    painelId: p.painelId,
    visual: { id: "portal_fct", tipo: "tabela", dimensoes, metricas, limite: 50_000 },
    filtrosGlobais: filtros,
    crossFilters: [],
    activeAbaId: null,
  };
  const r = await pedir(`${ANALYTICS}/query`, { method: "POST", headers: { Authorization: `Bearer ${p.token}`, "Content-Type": "application/json" }, body: JSON.stringify(corpo) }, `consulta ${p.painelId}`);
  if (!r.ok) throw new Error(`o Click recusou a consulta do painel ${p.painelId} (${r.status}): ${await textoErro(r)}`);
  const j = (await r.json().catch(() => null)) as { linhas?: LinhaClick[]; hasMore?: boolean } | null;
  if (!j || !Array.isArray(j.linhas)) throw new Error(`o Click respondeu a consulta do painel ${p.painelId} sem linhas`);
  if (j.hasMore) throw new Error(`a consulta do painel ${p.painelId} passou de 50 mil linhas`);
  return j.linhas;
}

/** Teste da integração: entra, abre o Painel de Bordo e lê a venda do mês. */
export async function testarClick(cred: CredenciaisClick) {
  const s = await entrarClick(cred);
  const p = await tokenDoPainel(s, "bordo");
  const l = await consultarClick(p, [], ["bordo_venda_liq", "bordo_qtde_clientes"]);
  return { ultimaCarga: p.ultimaCarga, vendaMes: numClick(l[0]?.bordo_venda_liq), clientesMes: numClick(l[0]?.bordo_qtde_clientes) };
}
