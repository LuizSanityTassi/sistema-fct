// Endereços, pastas e chaves locais da homologação. Tudo o que é gerado fica em .homologacao/ (fora do Git).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const RAIZ = path.resolve(import.meta.dirname, "..");
export const PASTA = path.resolve(process.env.HOMOLOG_PASTA ?? path.join(RAIZ, ".homologacao"));
export const PASTA_PG = path.join(PASTA, "pg");
export const PASTA_SEMEADO = "semeado"; // onde o dados.mjs grava os arquivos de teste, de onde o --limpar copia
export const PASTA_MODELO_ARQUIVOS = path.join(PASTA, PASTA_SEMEADO, "arquivos");
export const PASTA_MIGRACOES = path.join(RAIZ, "supabase", "migrations");
export const ARQUIVO_PROCESSOS = path.join(PASTA, "processos.json");
export const ARQUIVO_MIGRACOES = path.join(PASTA, "migracoes.json");
export const LOG_PG = path.join(PASTA, "postgres.log");
export let PASTA_ARQUIVOS = path.join(PASTA, "arquivos");
export let ARQUIVO_EMAILS = path.join(PASTA, "emails.json");
export let LOG_API = path.join(PASTA, "api.log");
/** Troca arquivos, e-mails e log por uma pasta à parte, vazia (conferir.mjs e dados.mjs). Quem importou os nomes acima passa a ver os novos. */
export function usarPastaPropria(nome) {
  const pasta = path.join(PASTA, nome);
  fs.rmSync(pasta, { recursive: true, force: true });
  [PASTA_ARQUIVOS, ARQUIVO_EMAILS, LOG_API] = ["arquivos", "emails.json", "api.log"].map((f) => path.join(pasta, f));
  fs.mkdirSync(PASTA_ARQUIVOS, { recursive: true });
  return pasta;
}

export const HOST = "127.0.0.1";
export const PORTA_BANCO = Number(process.env.HOMOLOG_PORTA_BANCO ?? 55432);
export const PORTA_API = Number(process.env.HOMOLOG_PORTA_API ?? 54321);
export const PORTA_APP = Number(process.env.HOMOLOG_PORTA_APP ?? 3100);
export const URL_API = `http://${HOST}:${PORTA_API}`;
export const URL_APP = `http://${HOST}:${PORTA_APP}`;
/** Endereço dos links de e-mail. O Next troca 127.0.0.1 por localhost no request.url das rotas: o /auth/confirm redireciona para localhost e, vindo de 127.0.0.1, perderia o cookie do login. */
export const URL_APP_LINKS = `http://localhost:${PORTA_APP}`;

/** Banco em uso e os modelos: `_modelo` = só migrações; `_semeado` = migrações + dados de teste; `_reserva` = cópia pronta para o próximo --limpar. */
export const BANCO = "homologacao";
export const BANCO_MODELO = "homologacao_modelo";
export const BANCO_SEMEADO = "homologacao_semeado";
export const BANCO_RESERVA = "homologacao_reserva";

/** Cria .homologacao/ com um .gitignore próprio: nada dali entra no Git, mesmo sem mexer no .gitignore da raiz. */
export function garantirPasta() {
  fs.mkdirSync(PASTA, { recursive: true });
  const ignore = path.join(PASTA, ".gitignore");
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, "*\n");
  fs.mkdirSync(PASTA_ARQUIVOS, { recursive: true });
}

const b64url = (v) => Buffer.from(v).toString("base64url");

/** Assina um JWT HS256 com o segredo local. */
export function assinarJwt(claims, segredo) {
  const corpo = `${b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64url(JSON.stringify(claims))}`;
  return `${corpo}.${crypto.createHmac("sha256", segredo).update(corpo).digest("base64url")}`;
}

/** Com HOMOLOG_JWT=es256 os tokens de login usam chave assimétrica, como na produção: o getClaims() do app confere sozinho, sem perguntar ao /auth/v1/user. */
export const loginAssimetrico = () => (process.env.HOMOLOG_JWT ?? "").toLowerCase() === "es256";

/** Assina o token de quem entrou no portal. */
export function assinarLogin(claims) {
  if (!loginAssimetrico()) return assinarJwt(claims, chaves().jwt);
  const { privada, publica } = chaves().es256;
  const corpo = `${b64url(JSON.stringify({ alg: "ES256", kid: publica.kid, typ: "JWT" }))}.${b64url(JSON.stringify(claims))}`;
  return `${corpo}.${crypto.sign("sha256", corpo, { key: crypto.createPrivateKey({ key: privada, format: "jwk" }), dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

function parEs256() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { privada: privateKey.export({ format: "jwk" }), publica: { ...publicKey.export({ format: "jwk" }), alg: "ES256", use: "sig", key_ops: ["verify"], kid: crypto.randomUUID() } };
}

let guardadas = null;
/** Chaves geradas na primeira vez e guardadas em .homologacao/chaves.json. Só valem nesta máquina. */
export function chaves() {
  if (guardadas) return guardadas;
  garantirPasta();
  const arquivo = path.join(PASTA, "chaves.json");
  if (fs.existsSync(arquivo)) {
    guardadas = JSON.parse(fs.readFileSync(arquivo, "utf8"));
    if (!guardadas.es256) fs.writeFileSync(arquivo, JSON.stringify(Object.assign(guardadas, { es256: parEs256() }), null, 2)); // arquivo de uma versão anterior
    return guardadas;
  }
  const aleatorio = (n) => crypto.randomBytes(n).toString("base64url");
  const jwt = aleatorio(48);
  const iat = Math.floor(Date.now() / 1000);
  const chave = (role) => assinarJwt({ iss: "homologacao", ref: "local", role, iat, exp: iat + 10 * 365 * 24 * 3600 }, jwt);
  guardadas = {
    aviso: "Chaves locais da homologação, geradas nesta máquina. Não valem na produção.",
    jwt,
    es256: parEs256(),
    anon: chave("anon"),
    servico: chave("service_role"),
    senhaBanco: aleatorio(24),
    chaveCofre: aleatorio(32),
    cron: aleatorio(32),
    controle: aleatorio(32),
  };
  fs.writeFileSync(arquivo, JSON.stringify(guardadas, null, 2));
  return guardadas;
}

/** Trava: a homologação só fala com esta máquina. */
export function exigirLocal(url, nome = "URL") {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`${nome} inválida: ${url}`);
  }
  if (!["127.0.0.1", "localhost"].includes(host)) {
    throw new Error(`Recusado: ${nome} aponta para "${host}". A homologação só roda com 127.0.0.1 ou localhost.`);
  }
}
