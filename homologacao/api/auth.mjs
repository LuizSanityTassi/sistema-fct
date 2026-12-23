// /auth/v1 — faz o papel do GoTrue: senha, sessão, refresh, links por token_hash, convite e administração de contas.
// E-mail NUNCA sai daqui: fica em .homologacao/emails.json, com o mesmo link dos modelos de docs/EMAILS-SUPABASE.md.
import crypto from "node:crypto";
import fs from "node:fs";
import pg from "pg";
import { ARQUIVO_EMAILS, HOST, PORTA_BANCO, URL_API, URL_APP, URL_APP_LINKS, assinarLogin, chaves, loginAssimetrico } from "../config.mjs";
import { erroDaChave, lerJwt, tokenDoPedido } from "./jwt.mjs";

const SEM_INSTANCIA = "00000000-0000-0000-0000-000000000000";
const DURACAO = Number(process.env.HOMOLOG_JWT_SEGUNDOS ?? 3600); // validade do access_token
const VALIDADE_LINK = 86_400; // 24 h, como está configurado na produção
const REUSO = 10; // segundos em que um refresh_token já trocado ainda é aceito
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ErroAuth extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    Object.assign(this, { status, code, extra });
  }
}
const erro = (status, code, message, extra) => new ErroAuth(status, code, message, extra);
const naoCoberto = (o_que) => erro(501, "homologacao", `A homologação local não cobre: ${o_que}`);

const iso = (d) => (d === Infinity ? "infinity" : d ? new Date(d).toISOString() : undefined); // 'infinity' = perfil desativado (migração 0130)
const segundos = () => Math.floor(Date.now() / 1000);
const sorteio = (n) => crypto.randomBytes(n).toString("base64url").replace(/[-_]/g, "x");

/** Usuário no formato que o supabase-js recebe. */
function usuarioJson(u) {
  return {
    id: u.id, aud: u.aud ?? "authenticated", role: u.role ?? "authenticated", email: u.email ?? "", email_confirmed_at: iso(u.email_confirmed_at),
    invited_at: iso(u.invited_at), phone: u.phone ?? "", confirmation_sent_at: iso(u.confirmation_sent_at), confirmed_at: iso(u.confirmed_at),
    recovery_sent_at: iso(u.recovery_sent_at), last_sign_in_at: iso(u.last_sign_in_at), app_metadata: u.raw_app_meta_data ?? {}, user_metadata: u.raw_user_meta_data ?? {},
    identities: (u.identidades ?? []).map((i) => ({
      identity_id: i.id, id: i.provider_id, user_id: i.user_id, identity_data: i.identity_data, provider: i.provider,
      last_sign_in_at: iso(i.last_sign_in_at), created_at: iso(i.created_at), updated_at: iso(i.updated_at), email: i.email,
    })),
    created_at: iso(u.created_at), updated_at: iso(u.updated_at), banned_until: iso(u.banned_until), deleted_at: iso(u.deleted_at), is_anonymous: u.is_anonymous ?? false,
  };
}

const USUARIO = `select u.*, coalesce((select json_agg(i order by i.created_at) from auth.identities i where i.user_id = u.id), '[]') as identidades from auth.users u`;
const porId = async (db, id) => (await db.query(`${USUARIO} where u.id = $1 and u.deleted_at is null`, [id])).rows[0];
const porEmail = async (db, email) => (await db.query(`${USUARIO} where u.email = $1 and not u.is_sso_user and u.deleted_at is null`, [email])).rows[0];
const banido = (u) => u.banned_until && Number(u.banned_until) > Date.now();

function emailValido(email) {
  const e = String(email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw erro(400, "validation_failed", "Unable to validate email address: invalid format");
  return e;
}

function senhaValida(senha) {
  if (typeof senha !== "string" || senha.length < 6) {
    throw erro(422, "weak_password", "Password should be at least 6 characters.", { weak_password: { reasons: ["length"] } });
  }
  if (Buffer.byteLength(senha) > 72) throw erro(400, "validation_failed", "Password cannot be longer than 72 characters");
  return senha;
}

const cifrar = async (db, senha) => (await db.query("select extensions.crypt($1, extensions.gen_salt('bf', 10)) as h", [senha])).rows[0].h;

/** "876000h", "1h30m", "none" → instante do fim do bloqueio (null = sem bloqueio) */
function fimDoBloqueio(duracao) {
  if (duracao === "none") return null;
  const unidades = { h: 3600, m: 60, s: 1, ms: 0.001 };
  let total = 0;
  const resto = String(duracao).replace(/(\d+(?:\.\d+)?)(ms|h|m|s)/g, (_, n, u) => ((total += Number(n) * unidades[u]), ""));
  if (resto || !total) throw erro(400, "validation_failed", `invalid format for ban duration: time: invalid duration "${duracao}"`);
  return new Date(Date.now() + total * 1000);
}

/** Cria a conta (sem confirmar) e a identidade de e-mail. O gatilho on_auth_user_created cria o perfil. */
async function criarUsuario(db, { id, email, senha, hash, dados = {}, app = {}, papel }) {
  const uid = id ?? crypto.randomUUID();
  const senhaCifrada = hash ?? (senha ? await cifrar(db, senha) : "");
  await db.query(
    `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                             confirmation_token, recovery_token, email_change_token_new, email_change)
     values ($1, $2, 'authenticated', $3, $4, $5, $6, $7, now(), now(), '', '', '', '')`,
    [SEM_INSTANCIA, uid, papel ?? "authenticated", email, senhaCifrada, { provider: "email", providers: ["email"], ...app }, { ...dados, email_verified: false }]);
  await db.query(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ($1::text, $1::uuid, $2, 'email', now(), now(), now())`,
    [uid, { sub: uid, email, email_verified: false, phone_verified: false }]);
  return porId(db, uid);
}

async function confirmar(db, id) {
  await db.query(`update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), confirmation_token = '', updated_at = now(),
                         raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || '{"email_verified": true}' where id = $1`, [id]);
  await db.query(`update auth.identities set identity_data = identity_data || '{"email_verified": true}', updated_at = now() where user_id = $1`, [id]);
  await db.query("delete from auth.one_time_tokens where user_id = $1 and token_type = 'confirmation_token'", [id]);
}

/** Access token com as mesmas claims do Supabase. */
async function respostaDeSessao(db, usuario, sessao, refresh) {
  const amr = (await db.query("select authentication_method as m, extract(epoch from updated_at)::bigint as t from auth.mfa_amr_claims where session_id = $1 order by updated_at desc", [sessao])).rows;
  const iat = segundos();
  const exp = iat + DURACAO;
  const token = assinarLogin({
    iss: `${URL_API}/auth/v1`, sub: usuario.id, aud: usuario.aud ?? "authenticated", exp, iat, email: usuario.email, phone: usuario.phone ?? "",
    app_metadata: usuario.raw_app_meta_data ?? {}, user_metadata: usuario.raw_user_meta_data ?? {}, role: usuario.role ?? "authenticated", aal: "aal1",
    amr: amr.map((a) => ({ method: a.m, timestamp: Number(a.t) })), session_id: sessao, is_anonymous: usuario.is_anonymous ?? false,
  });
  return { access_token: token, token_type: "bearer", expires_in: DURACAO, expires_at: exp, refresh_token: refresh, user: usuarioJson(usuario) };
}

async function novoRefresh(db, usuario, sessao, pai = null) {
  const token = sorteio(12).slice(0, 12).toLowerCase() + sorteio(3);
  await db.query("insert into auth.refresh_tokens (instance_id, token, user_id, revoked, created_at, updated_at, parent, session_id) values ($1, $2, $3, false, now(), now(), $4, $5)",
    [SEM_INSTANCIA, token, usuario, pai, sessao]);
  return token;
}

async function abrirSessao(db, id, metodo, pedido) {
  const sessao = crypto.randomUUID();
  await db.query("insert into auth.sessions (id, user_id, created_at, updated_at, aal, user_agent, ip) values ($1, $2, now(), now(), 'aal1', $3, $4)",
    [sessao, id, pedido.cabecalhos["user-agent"] ?? null, pedido.ip ?? null]);
  await db.query("insert into auth.mfa_amr_claims (session_id, created_at, updated_at, authentication_method) values ($1, now(), now(), $2)", [sessao, metodo]);
  const refresh = await novoRefresh(db, id, sessao);
  await db.query("update auth.users set last_sign_in_at = now(), updated_at = now() where id = $1", [id]);
  await db.query("update auth.identities set last_sign_in_at = now() where user_id = $1", [id]);
  return respostaDeSessao(db, await porId(db, id), sessao, refresh);
}

// ---------------------------------------------------------------- links e e-mails

const TIPO_DO_TOKEN = { signup: "confirmation_token", invite: "confirmation_token", recovery: "recovery_token", magiclink: "recovery_token" };

/** Cria o código de uso único (6 dígitos) e o token_hash, como o GoTrue: sha224(e-mail + código). */
async function criarLink(db, usuario, tipo, pkce = false) {
  const codigo = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const hash = (pkce ? "pkce_" : "") + crypto.createHash("sha224").update(usuario.email + codigo).digest("hex");
  const coluna = TIPO_DO_TOKEN[tipo];
  const quando = coluna === "recovery_token" ? "recovery_sent_at" : "confirmation_sent_at";
  await db.query(`update auth.users set ${coluna} = $2, ${quando} = now(), updated_at = now()${tipo === "invite" ? ", invited_at = now()" : ""} where id = $1`, [usuario.id, hash]);
  await db.query(`insert into auth.one_time_tokens (user_id, token_type, token_hash, relates_to) values ($1, $2, $3, $4)
                  on conflict (user_id, token_type) do update set token_hash = excluded.token_hash, relates_to = excluded.relates_to, created_at = now(), updated_at = now()`,
    [usuario.id, coluna, hash, usuario.email]);
  return { codigo, hash };
}

const linkDeAcao = (hash, tipo, destino) => `${URL_API}/auth/v1/verify?token=${hash}&type=${tipo}&redirect_to=${encodeURIComponent(destino)}`;

/** Só redireciona para esta máquina. */
function destinoLocal(url) {
  try {
    if (["127.0.0.1", "localhost"].includes(new URL(url).hostname)) return url;
  } catch { /* cai no padrão */ }
  return URL_APP;
}

const ASSUNTOS = { recovery: "Vamos criar sua nova senha?", invite: "Boas-vindas ao Sistema FCT!", signup: "Falta pouco! Confirme seu e-mail", magiclink: "Seu link de acesso" };

/** "Envia" o e-mail: grava em .homologacao/emails.json (os últimos 200). */
function guardarEmail({ usuario, tipo, codigo, hash, destino }) {
  let emails = [];
  try {
    emails = JSON.parse(fs.readFileSync(ARQUIVO_EMAILS, "utf8"));
  } catch { /* primeiro e-mail */ }
  const tipoNoLink = { signup: "email", magiclink: "email" }[tipo] ?? tipo;
  emails.push({
    em: new Date().toISOString(), para: usuario.email, tipo, assunto: ASSUNTOS[tipo],
    link: `${URL_APP_LINKS}/auth/confirm?token_hash=${hash}&type=${tipoNoLink}${tipo === "magiclink" ? "" : "&next=/auth/atualizar-senha"}`,
    codigo, link_padrao: linkDeAcao(hash, tipo, destino),
  });
  fs.writeFileSync(ARQUIVO_EMAILS, JSON.stringify(emails.slice(-200), null, 2));
}

async function guardarFluxo(db, usuario, corpo, metodo) {
  if (!corpo.code_challenge) return false;
  await db.query(`insert into auth.flow_state (id, user_id, auth_code, code_challenge_method, code_challenge, provider_type, created_at, updated_at, authentication_method)
                  values ($1, $2, $3, $4, $5, $6, now(), now(), $6)`,
    [crypto.randomUUID(), usuario.id, crypto.randomUUID(), String(corpo.code_challenge_method ?? "s256").toLowerCase(), corpo.code_challenge, metodo]);
  return true;
}

/** Confere token_hash (ou e-mail + código), gasta o token e devolve o usuário. */
async function gastarLink(db, { type, token_hash, token, email }) {
  if (!["signup", "invite", "recovery", "magiclink", "email"].includes(type)) {
    if (["email_change", "sms", "phone_change"].includes(type)) throw naoCoberto(`verificação do tipo ${type}`);
    throw erro(400, "validation_failed", "Invalid email verification type");
  }
  const vencido = erro(403, "otp_expired", token_hash ? "Email link is invalid or has expired" : "Token has expired or is invalid");
  const tipos = type === "email" ? ["confirmation_token", "recovery_token"] : [TIPO_DO_TOKEN[type]];
  let hashes = token_hash ? [token_hash] : null;
  if (!hashes) {
    if (!email || !token) throw erro(400, "validation_failed", "Verify requires either a token or a token hash");
    const h = crypto.createHash("sha224").update(emailValido(email) + token).digest("hex");
    hashes = [h, `pkce_${h}`];
  }
  const t = (await db.query("select *, extract(epoch from now() - created_at::timestamptz) as idade from auth.one_time_tokens where token_hash = any($1) and token_type::text = any($2)", [hashes, tipos])).rows[0];
  if (!t) throw vencido;
  const u = await porId(db, t.user_id);
  if (banido(u)) throw erro(403, "user_banned", "User is banned");
  if (Number(t.idade) > VALIDADE_LINK) throw vencido;
  if (!u.email_confirmed_at) await confirmar(db, u.id);
  await db.query("delete from auth.one_time_tokens where id = $1", [t.id]);
  await db.query(`update auth.users set ${t.token_type} = '', updated_at = now() where id = $1`, [u.id]);
  return { usuario: await porId(db, u.id), pkce: t.token_hash.startsWith("pkce_") };
}

// ---------------------------------------------------------------- servidor

export function criarAuth({ banco }) {
  const pool = new pg.Pool({
    host: HOST, port: PORTA_BANCO, user: "supabase_auth_admin", password: chaves().senhaBanco, database: banco, max: 5, idleTimeoutMillis: 60_000, application_name: "GoTrue (homologação)",
  });
  pool.on("error", () => {});

  async function transacao(fn) {
    const db = await pool.connect();
    let quebrada;
    try {
      await db.query("begin");
      const r = await fn(db);
      await db.query("commit");
      return r;
    } catch (e) {
      // erro com `gravar` confirma o que já foi feito (ex.: derrubar a família de um refresh_token reusado)
      await db.query(e.gravar ? "commit" : "rollback").catch((x) => (quebrada = x));
      throw e;
    } finally {
      db.release(quebrada);
    }
  }

  /** Quem está chamando, pelo token (assinatura, usuário e sessão conferidos no banco). */
  async function exigirUsuario(db, pedido) {
    const token = tokenDoPedido(pedido.cabecalhos);
    if (!token) throw erro(401, "no_authorization", "This endpoint requires a valid Bearer token");
    const { claims, erro: falha } = lerJwt(token);
    if (falha) throw erro(403, "bad_jwt", `invalid JWT: unable to parse or verify signature, ${falha === "expirado" ? "token has invalid claims: token is expired" : "token signature is invalid"}`);
    if (!claims.sub) throw erro(403, "bad_jwt", "invalid claim: missing sub claim");
    const usuario = UUID.test(claims.sub) ? await porId(db, claims.sub) : null;
    if (!usuario) throw erro(403, "user_not_found", "User from sub claim in JWT does not exist");
    if (claims.session_id && !(await db.query("select 1 from auth.sessions where id = $1", [claims.session_id])).rowCount) {
      throw erro(403, "session_not_found", "Session from session_id claim in JWT does not exist");
    }
    pedido.quem = `${usuario.role}:${usuario.id.slice(0, 8)}`;
    return { usuario, sessao: claims.session_id };
  }

  function exigirAdmin(pedido) {
    const { claims, erro: falha } = lerJwt(tokenDoPedido(pedido.cabecalhos));
    if (falha) throw erro(403, "bad_jwt", "invalid JWT: unable to parse or verify signature");
    if (!["service_role", "supabase_admin"].includes(claims.role)) throw erro(403, "not_admin", "User not allowed");
    pedido.quem = claims.role;
  }

  const rotas = {
    "GET /health": () => ({ version: "homologacao", name: "GoTrue", description: "GoTrue de mentira da homologação local" }),
    "GET /settings": () => ({ external: { email: true, phone: false, anonymous_users: false }, disable_signup: false, mailer_autoconfirm: false, phone_autoconfirm: false, sms_provider: "", saml_enabled: false }),
    "GET /.well-known/jwks.json": () => ({ keys: loginAssimetrico() ? [chaves().es256.publica] : [] }), // em HS256 não há chave pública

    "POST /token": async (pedido, c) => {
      const tipo = pedido.params.get("grant_type");
      if (tipo === "password") {
        return transacao(async (db) => {
          if (c.phone) throw naoCoberto("login por telefone");
          const invalido = erro(400, "invalid_credentials", "Invalid login credentials");
          const u = c.email ? await porEmail(db, String(c.email).trim().toLowerCase()) : null;
          if (!u?.encrypted_password) throw invalido;
          if (banido(u)) throw erro(400, "user_banned", "User is banned");
          const { rows } = await db.query("select extensions.crypt($1, $2) = $2 as ok", [String(c.password ?? ""), u.encrypted_password]);
          if (!rows[0].ok) throw invalido;
          if (!u.email_confirmed_at) throw erro(400, "email_not_confirmed", "Email not confirmed");
          return { ...(await abrirSessao(db, u.id, "password", pedido)), weak_password: null };
        });
      }
      if (tipo === "refresh_token") return transacao((db) => trocarRefresh(db, c.refresh_token));
      if (tipo === "pkce") {
        return transacao(async (db) => {
          if (!c.auth_code || !c.code_verifier) throw erro(400, "validation_failed", "invalid request: both auth code and code verifier should be non-empty");
          const f = (await db.query("select *, extract(epoch from now() - auth_code_issued_at) as idade from auth.flow_state where auth_code = $1 and auth_code_issued_at is not null", [c.auth_code])).rows[0];
          if (!f) throw erro(404, "flow_state_not_found", "invalid flow state, no valid flow state found");
          if (Number(f.idade) > 300) throw erro(422, "flow_state_expired", "invalid flow state, flow state has expired");
          const conta = f.code_challenge_method === "plain" ? c.code_verifier : crypto.createHash("sha256").update(c.code_verifier).digest("base64url");
          if (conta !== f.code_challenge) throw erro(400, "bad_code_verifier", "code challenge does not match previously saved code verifier");
          await db.query("delete from auth.flow_state where id = $1", [f.id]);
          return abrirSessao(db, f.user_id, f.authentication_method === "recovery" ? "recovery" : "otp", pedido);
        });
      }
      throw ["id_token", "web3", "sso"].includes(tipo) ? naoCoberto(`login por ${tipo}`) : erro(400, "validation_failed", "unsupported_grant_type");
    },

    "GET /user": (pedido) => transacao(async (db) => usuarioJson((await exigirUsuario(db, pedido)).usuario)),

    "PUT /user": (pedido, c) => transacao(async (db) => {
      const { usuario: u, sessao } = await exigirUsuario(db, pedido);
      if (c.phone || (c.email && emailValido(c.email) !== u.email)) throw naoCoberto("troca de e-mail ou telefone pela própria pessoa");
      if (c.password !== undefined) {
        senhaValida(c.password);
        const { rows } = await db.query("select $2 <> '' and extensions.crypt($1, $2) = $2 as igual", [c.password, u.encrypted_password ?? ""]);
        if (rows[0].igual) throw erro(422, "same_password", "New password should be different from the old password.");
        await db.query("update auth.users set encrypted_password = $2, updated_at = now() where id = $1", [u.id, await cifrar(db, c.password)]);
        await db.query("delete from auth.sessions where user_id = $1 and id is distinct from $2", [u.id, sessao ?? null]);
      }
      if (c.data) await db.query("update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || $2, updated_at = now() where id = $1", [u.id, c.data]);
      return usuarioJson(await porId(db, u.id));
    }),

    "POST /logout": (pedido) => transacao(async (db) => {
      const { usuario, sessao } = await exigirUsuario(db, pedido);
      const escopo = pedido.params.get("scope") ?? "global";
      if (!["global", "local", "others"].includes(escopo)) throw erro(400, "validation_failed", `Unsupported logout scope "${escopo}"`);
      if (escopo === "global") await db.query("delete from auth.sessions where user_id = $1", [usuario.id]);
      else await db.query(`delete from auth.sessions where user_id = $1 and id ${escopo === "local" ? "=" : "<>"} $2`, [usuario.id, sessao]);
      return null;
    }),

    "POST /signup": (pedido, c) => transacao(async (db) => {
      if (c.phone) throw naoCoberto("cadastro por telefone");
      if (!c.email) throw erro(422, "anonymous_provider_disabled", "Anonymous sign-ins are disabled");
      const email = emailValido(c.email);
      senhaValida(c.password);
      let u = await porEmail(db, email);
      if (u?.email_confirmed_at) {
        // conta já existe: o GoTrue devolve um usuário falso, com identities vazio, para não revelar o cadastro
        const agora = new Date();
        return { ...usuarioJson({ ...u, id: crypto.randomUUID(), identidades: [], created_at: agora, updated_at: agora, confirmation_sent_at: agora, last_sign_in_at: null, invited_at: null, banned_until: null, raw_user_meta_data: {} }), confirmed_at: undefined, email_confirmed_at: undefined };
      }
      u ??= await criarUsuario(db, { email, senha: c.password, dados: c.data });
      const pkce = await guardarFluxo(db, u, c, "email/signup");
      guardarEmail({ usuario: u, tipo: "signup", destino: destinoLocal(pedido.params.get("redirect_to")), ...(await criarLink(db, u, "signup", pkce)) });
      return usuarioJson(await porId(db, u.id));
    }),

    "POST /recover": (pedido, c) => transacao(async (db) => {
      const u = await porEmail(db, emailValido(c.email));
      if (u) {
        const pkce = await guardarFluxo(db, u, c, "recovery");
        guardarEmail({ usuario: u, tipo: "recovery", destino: destinoLocal(pedido.params.get("redirect_to")), ...(await criarLink(db, u, "recovery", pkce)) });
      }
      return {}; // igual para e-mail que não existe
    }),

    "POST /otp": (pedido, c) => transacao(async (db) => {
      if (c.phone) throw naoCoberto("código por SMS");
      const email = emailValido(c.email);
      let u = await porEmail(db, email);
      if (!u && c.create_user === false) throw erro(422, "otp_disabled", "Signups not allowed for otp");
      const tipo = u?.email_confirmed_at ? "magiclink" : "signup";
      u ??= await criarUsuario(db, { email, dados: c.data });
      const pkce = await guardarFluxo(db, u, c, "magiclink");
      guardarEmail({ usuario: u, tipo, destino: destinoLocal(pedido.params.get("redirect_to")), ...(await criarLink(db, u, tipo, pkce)) });
      return {};
    }),

    "POST /resend": (pedido, c) => transacao(async (db) => {
      if (c.type !== "signup") throw naoCoberto(`reenvio do tipo ${c.type}`);
      const u = await porEmail(db, emailValido(c.email));
      if (u && !u.email_confirmed_at) guardarEmail({ usuario: u, tipo: "signup", destino: destinoLocal(pedido.params.get("redirect_to")), ...(await criarLink(db, u, "signup")) });
      return {};
    }),

    "POST /verify": (pedido, c) => transacao(async (db) => {
      const { usuario } = await gastarLink(db, c);
      return abrirSessao(db, usuario.id, "otp", pedido);
    }),

    // link padrão do e-mail (action_link): gasta o token e volta para o portal
    "GET /verify": async (pedido) => {
      const destino = destinoLocal(pedido.params.get("redirect_to"));
      try {
        return await transacao(async (db) => {
          const { usuario, pkce } = await gastarLink(db, { type: pedido.params.get("type"), token_hash: pedido.params.get("token") });
          const url = new URL(destino);
          if (pkce) {
            const f = (await db.query("update auth.flow_state set auth_code_issued_at = now(), updated_at = now() where id = (select id from auth.flow_state where user_id = $1 order by created_at desc limit 1) returning auth_code", [usuario.id])).rows[0];
            if (f) url.searchParams.set("code", f.auth_code);
          } else {
            const s = await abrirSessao(db, usuario.id, "otp", pedido);
            url.hash = new URLSearchParams({ access_token: s.access_token, expires_at: s.expires_at, expires_in: s.expires_in, refresh_token: s.refresh_token, token_type: "bearer", type: pedido.params.get("type") });
          }
          return { status: 303, cabecalhos: { location: url.href } };
        });
      } catch (e) {
        if (!(e instanceof ErroAuth) || e.status === 501) throw e;
        const url = new URL(destino);
        const q = new URLSearchParams({ error: "access_denied", error_code: e.code, error_description: e.message });
        url.search = q;
        url.hash = q;
        return { status: 303, cabecalhos: { location: url.href } };
      }
    },

    "POST /invite": (pedido, c) => (exigirAdmin(pedido), transacao(async (db) => {
      const u = await convidar(db, c);
      guardarEmail({ usuario: u, tipo: "invite", destino: destinoLocal(pedido.params.get("redirect_to")), ...(await criarLink(db, u, "invite")) });
      return usuarioJson(await porId(db, u.id));
    })),

    "POST /admin/generate_link": (pedido, c) => (exigirAdmin(pedido), transacao(async (db) => {
      const email = emailValido(c.email);
      let u = await porEmail(db, email);
      let tipo = c.type;
      if (tipo === "recovery") {
        if (!u) throw erro(404, "user_not_found", "User with this email not found");
      } else if (tipo === "magiclink") {
        if (!u) {
          tipo = "signup";
          u = await criarUsuario(db, { email, senha: sorteio(24), dados: c.data });
        }
      } else if (tipo === "invite") u = await convidar(db, c);
      else if (tipo === "signup") {
        if (u?.email_confirmed_at) throw erro(422, "email_exists", "A user with this email address has already been registered");
        u ??= await criarUsuario(db, { email, senha: senhaValida(c.password), dados: c.data });
      } else throw String(tipo).startsWith("email_change") ? naoCoberto(`generate_link ${tipo}`) : erro(400, "validation_failed", "Invalid email action link type requested: " + tipo);
      const { codigo, hash } = await criarLink(db, u, tipo);
      const destino = destinoLocal(c.redirect_to ?? pedido.params.get("redirect_to"));
      return { ...usuarioJson(await porId(db, u.id)), action_link: linkDeAcao(hash, tipo, destino), email_otp: codigo, hashed_token: hash, verification_type: tipo, redirect_to: destino };
    })),

    "GET /admin/users": (pedido) => (exigirAdmin(pedido), transacao(async (db) => {
      const pagina = Math.max(Number(pedido.params.get("page")) || 1, 1);
      const porPagina = Math.max(Number(pedido.params.get("per_page")) || 50, 1);
      const total = Number((await db.query("select count(*) from auth.users where deleted_at is null")).rows[0].count);
      const { rows } = await db.query(`${USUARIO} where u.deleted_at is null order by u.created_at desc limit $1 offset $2`, [porPagina, (pagina - 1) * porPagina]);
      const ultima = Math.max(Math.ceil(total / porPagina), 1);
      const ligacao = [...(pagina < ultima ? [[pagina + 1, "next"]] : []), [ultima, "last"]].map(([n, r]) => `</admin/users?page=${n}&per_page=${porPagina}>; rel="${r}"`).join(", ");
      return { status: 200, cabecalhos: { "x-total-count": String(total), link: ligacao }, json: { users: rows.map(usuarioJson), aud: "authenticated" } };
    })),

    "POST /admin/users": (pedido, c) => (exigirAdmin(pedido), transacao(async (db) => {
      if (c.phone) throw naoCoberto("conta por telefone");
      const email = emailValido(c.email);
      if (await porEmail(db, email)) throw erro(422, "email_exists", "A user with this email address has already been registered");
      const u = await criarUsuario(db, { id: c.id, email, senha: c.password ? senhaValida(c.password) : sorteio(24), hash: c.password_hash, dados: c.user_metadata, app: c.app_metadata, papel: c.role });
      if (c.email_confirm) await confirmar(db, u.id);
      if (c.ban_duration) await db.query("update auth.users set banned_until = $2 where id = $1", [u.id, fimDoBloqueio(c.ban_duration)]);
      return usuarioJson(await porId(db, u.id));
    })),
  };

  /** Rotas com id: /admin/users/:id */
  const rotasDeConta = {
    GET: async (db, u) => usuarioJson(u),
    PUT: async (db, u, c) => {
      const mudar = (coluna, valor) => db.query(`update auth.users set ${coluna} = $2, updated_at = now() where id = $1`, [u.id, valor]);
      if (c.phone) throw naoCoberto("telefone na conta");
      if (c.email && emailValido(c.email) !== u.email) {
        const email = emailValido(c.email);
        if (await porEmail(db, email)) throw erro(422, "email_exists", "A user with this email address has already been registered");
        await mudar("email", email);
        await db.query("update auth.identities set identity_data = identity_data || jsonb_build_object('email', $2::text), updated_at = now() where user_id = $1 and provider = 'email'", [u.id, email]);
      }
      if (c.password !== undefined) {
        await mudar("encrypted_password", await cifrar(db, senhaValida(c.password)));
        await db.query("delete from auth.sessions where user_id = $1", [u.id]);
      }
      if (c.role) await mudar("role", c.role);
      if (c.email_confirm) await confirmar(db, u.id);
      if (c.user_metadata) await db.query("update auth.users set raw_user_meta_data = jsonb_strip_nulls(coalesce(raw_user_meta_data, '{}') || $2), updated_at = now() where id = $1", [u.id, c.user_metadata]);
      if (c.app_metadata) await db.query("update auth.users set raw_app_meta_data = jsonb_strip_nulls(coalesce(raw_app_meta_data, '{}') || $2), updated_at = now() where id = $1", [u.id, c.app_metadata]);
      if (c.ban_duration) await mudar("banned_until", fimDoBloqueio(c.ban_duration));
      return usuarioJson(await porId(db, u.id));
    },
    DELETE: async (db, u, c) => {
      if (c.should_soft_delete) throw naoCoberto("exclusão lógica de conta (shouldSoftDelete)");
      await db.query("delete from auth.users where id = $1", [u.id]);
      return usuarioJson(u);
    },
  };

  async function convidar(db, c) {
    const email = emailValido(c.email);
    const u = await porEmail(db, email);
    if (u?.email_confirmed_at) throw erro(422, "email_exists", "A user with this email address has already been registered");
    return u ?? criarUsuario(db, { email, dados: c.data });
  }

  async function trocarRefresh(db, token) {
    if (!token) throw erro(400, "validation_failed", "refresh_token required");
    const t = (await db.query("select *, extract(epoch from now() - updated_at) as parado from auth.refresh_tokens where token = $1 for update", [token])).rows[0];
    if (!t) throw erro(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
    const u = await porId(db, t.user_id);
    if (!u) throw erro(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
    if (banido(u)) throw erro(400, "user_banned", "Invalid Refresh Token: User Banned");
    if (t.revoked) {
      const ativo = (await db.query("select * from auth.refresh_tokens where session_id = $1 and not revoked order by id desc limit 1", [t.session_id])).rows[0];
      if (ativo?.parent === t.token) return respostaDeSessao(db, u, t.session_id, ativo.token);
      if (Number(t.parado) > REUSO) {
        await db.query("update auth.refresh_tokens set revoked = true, updated_at = now() where session_id = $1 and not revoked", [t.session_id]);
        throw Object.assign(erro(400, "refresh_token_already_used", "Invalid Refresh Token: Already Used"), { gravar: true });
      }
    }
    await db.query("update auth.refresh_tokens set revoked = true, updated_at = now() where id = $1", [t.id]);
    await db.query("update auth.sessions set refreshed_at = now() at time zone 'utc', updated_at = now() where id = $1", [t.session_id]);
    await db.query("update auth.users set updated_at = now() where id = $1", [u.id]);
    return respostaDeSessao(db, u, t.session_id, await novoRefresh(db, u.id, t.session_id, t.token));
  }

  const SEM_CHAVE = new Set(["GET /verify", "GET /.well-known/jwks.json", "GET /health"]);

  async function atender(pedido) {
    const caminho = pedido.caminho.replace(/^\/auth\/v1/, "").replace(/\/$/, "");
    const rota = `${pedido.metodo} ${caminho}`;
    const responder = (status, json, cabecalhos = {}) => ({
      status, corpo: json === undefined || json === null ? null : JSON.stringify(json),
      cabecalhos: { ...(json == null ? {} : { "content-type": "application/json" }), "x-supabase-api-version": "2024-01-01", ...cabecalhos },
    });
    try {
      if (!SEM_CHAVE.has(rota)) {
        const chave = erroDaChave(pedido.cabecalhos, pedido.params);
        if (chave) return responder(401, chave);
      }
      let corpo = {};
      if (pedido.corpo.length) {
        try {
          corpo = JSON.parse(pedido.corpo.toString("utf8")) ?? {};
        } catch {
          throw erro(400, "bad_json", "Could not parse request body as JSON");
        }
      }
      const conta = /^\/admin\/users\/([^/]+)$/.exec(caminho);
      let r;
      if (conta && rotasDeConta[pedido.metodo]) {
        exigirAdmin(pedido);
        if (!UUID.test(conta[1])) throw erro(404, "validation_failed", "user_id must be an UUID");
        r = await transacao(async (db) => {
          const u = await porId(db, conta[1]);
          if (!u) throw erro(404, "user_not_found", "User not found");
          return rotasDeConta[pedido.metodo](db, u, corpo);
        });
      } else if (Object.hasOwn(rotas, rota)) r = await rotas[rota](pedido, corpo);
      else throw naoCoberto(`${rota} em /auth/v1`);
      if (r === null) return responder(204);
      if (r?.status && r.cabecalhos) return responder(r.status, r.json, r.cabecalhos);
      return responder(200, r);
    } catch (e) {
      if (e instanceof ErroAuth) return responder(e.status, { code: e.code, message: e.message, ...e.extra });
      if (e.code) return responder(500, { code: "unexpected_failure", message: `Database error: ${e.message}` });
      throw e;
    }
  }

  return { atender, fechar: () => pool.end() };
}

export { cifrar, confirmar, criarUsuario };
