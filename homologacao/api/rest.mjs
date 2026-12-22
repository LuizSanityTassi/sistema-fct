// /rest/v1 — faz o papel do PostgREST. Cada pedido é UMA transação com o papel e as claims de quem chamou; o RLS é do Postgres.
import pg from "pg";
import { comBanco } from "../banco.mjs";
import { HOST, PORTA_BANCO, chaves } from "../config.mjs";
import { lerPedido } from "./analise.mjs";
import {
  MAX_LINHAS, Parametros, acharFuncao, atualizacaoSql, chamadaSql, chavesDoCorpo, contagemSql, exclusaoSql, insercaoSql, leituraSql, planejarLeitura, tabelaOuErro,
} from "./consulta.mjs";
import { ErroApi, erroDoPostgres, naoCoberto } from "./erros.mjs";
import { lerEsquema } from "./esquema.mjs";
import { erroDaChave, lerJwt, tokenDoPedido } from "./jwt.mjs";

const PAPEIS = new Set(["anon", "authenticated", "service_role"]);

/** Papel e claims do pedido. Sem token = anon. */
export function identidade(cabecalhos) {
  const token = tokenDoPedido(cabecalhos);
  if (!token) return { papel: "anon", claims: { role: "anon" } };
  const { claims, erro } = lerJwt(token);
  if (erro === "expirado") throw new ErroApi(401, "PGRST303", "JWT expired");
  if (erro === "formato") throw new ErroApi(401, "PGRST301", "Expected 3 parts in JWT; got " + token.split(".").length);
  if (erro) throw new ErroApi(401, "PGRST301", "No suitable key or wrong key type");
  const papel = claims.role ?? "anon";
  if (!PAPEIS.has(papel)) throw new ErroApi(401, "22023", `role "${papel}" does not exist`);
  return { papel, claims };
}

/** "return=representation,count=exact" → { return, count, ... } (a primeira de cada tipo vale) */
function lerPrefer(texto = "") {
  const p = {};
  for (const parte of texto.split(",")) {
    const [k, v] = parte.trim().split("=");
    if (k && !(k in p)) p[k] = v ?? "";
  }
  if (p.timezone) throw naoCoberto("Prefer: timezone");
  if (p.tx === "rollback") throw naoCoberto("Prefer: tx=rollback");
  return p;
}

/** Formato pedido no Accept: lista ou objeto único, com ou sem nulos. */
function lerAccept(texto = "*/*") {
  for (const parte of texto.split(",")) {
    const [tipo, ...opcoes] = parte.split(";").map((s) => s.trim().toLowerCase());
    const semNulos = opcoes.includes("nulls=stripped");
    if (["*/*", "application/json", "application/*", ""].includes(tipo)) return { tipo: "application/json" };
    if (["application/vnd.pgrst.object+json", "application/vnd.pgrst.object"].includes(tipo)) return { objeto: true, semNulos, tipo: "application/vnd.pgrst.object+json" };
    if (["application/vnd.pgrst.array+json", "application/vnd.pgrst.array"].includes(tipo)) return { semNulos, tipo: "application/vnd.pgrst.array+json" };
    if (["text/csv", "application/geo+json", "application/openapi+json", "text/xml"].includes(tipo) || tipo.startsWith("application/vnd.pgrst.plan")) throw naoCoberto(`resposta em ${tipo}`);
  }
  throw new ErroApi(406, "PGRST107", `None of these media types are available: ${texto}`);
}

const faixaInvalida = (detalhe) => new ErroApi(416, "PGRST103", "Requested range not satisfiable", detalhe);

/** Limites do pedido principal: junta limit/offset da URL com o cabeçalho Range (só no GET). */
function aplicarFaixa(pedido, metodo, range) {
  const raiz = pedido.limites.filter((l) => !l.relacoes.length);
  if (pedido.limites.some((l) => l.limite < 0)) throw faixaInvalida("Limit should be greater than or equal to zero.");
  const m = metodo === "GET" ? /^(\d+)-(\d*)$/.exec(range ?? "") : null;
  if (!m) return;
  const [ini, fim] = [Number(m[1]), m[2] === "" ? Infinity : Number(m[2])];
  if (fim < ini) throw faixaInvalida("The lower boundary must be lower than or equal to the upper boundary in the Range header.");
  const salto = raiz.find((l) => l.salto !== undefined)?.salto ?? 0;
  const limite = raiz.find((l) => l.limite !== undefined)?.limite ?? Infinity;
  const novoIni = Math.max(ini, salto);
  const novoFim = Math.min(fim, salto + limite - 1);
  pedido.limites = pedido.limites.filter((l) => l.relacoes.length);
  pedido.limites.push({ relacoes: [], salto: novoIni });
  if (Number.isFinite(novoFim)) pedido.limites.push({ relacoes: [], limite: Math.max(novoFim - novoIni + 1, 0) });
}

/** Content-Range e status (200, 206 ou 416), com as mesmas contas do PostgREST. */
function faixaDaResposta(salto, linhas, total) {
  const fim = salto + linhas - 1;
  if (total !== null && salto > total) throw faixaInvalida(`An offset of ${salto} was requested, but there are only ${total} rows.`);
  return { contentRange: `${total !== 0 && salto <= fim ? `${salto}-${fim}` : "*"}/${total ?? "*"}`, status: total !== null && linhas < total ? 206 : 200 };
}

/** Expressão que monta o corpo JSON dentro do Postgres. */
function corpoSql({ objeto, semNulos }, funcao = null) {
  const linha = semNulos ? "json_strip_nulls(row_to_json(_postgrest_t))" : "_postgrest_t";
  if (funcao?.ret_vazio) return "''";
  if (funcao && !funcao.ret_composto) return funcao.conjunto && !objeto ? "coalesce(json_agg(_postgrest_t.pgrst_scalar), '[]')::text" : "coalesce(json_agg(_postgrest_t.pgrst_scalar)->0, 'null')::text";
  if (objeto || (funcao && !funcao.conjunto)) return `coalesce(json_agg(${linha})->0, 'null')::text`;
  return `coalesce(json_agg(${linha}), '[]')::text`;
}

const RESPOSTA_SQL = "nullif(current_setting('response.headers', true), '') AS cabecalhos, nullif(current_setting('response.status', true), '') AS status, nullif(current_setting('pgrst.inserted', true), '') AS inseridas";

export function criarRest({ banco, aviso = () => {} }) {
  const pool = new pg.Pool({
    host: HOST, port: PORTA_BANCO, user: "authenticator", password: chaves().senhaBanco, database: banco, max: 10, idleTimeoutMillis: 60_000,
    application_name: "PostgREST (homologação)", types: { getTypeParser: () => (v) => v }, // tudo em texto: quem monta o JSON é o Postgres
  });
  pool.on("error", () => {}); // conexão derrubada quando o banco é recriado: o pool abre outra

  let esquema = null;
  let lendo = null;
  const recarregar = () => (lendo ??= comBanco(lerEsquema, banco).then((e) => (esquema = e)).finally(() => (lendo = null)));

  /** Abre a transação com papel, claims e limites de tempo; roda; confirma ou desfaz. */
  async function transacao({ papel, claims }, pedido, { somenteLeitura, ajustes = [] }, fn) {
    let db;
    try {
      db = await pool.connect();
    } catch (e) {
      throw new ErroApi(503, "PGRST000", "Database connection error. Retrying the connection.", e.message);
    }
    let quebrada;
    try {
      await db.query(`BEGIN ISOLATION LEVEL READ COMMITTED ${somenteLeitura ? "READ ONLY" : "READ WRITE"}`);
      const { cookie, ...cabecalhos } = pedido.cabecalhos;
      const cookies = Object.fromEntries((cookie ?? "").split(";").filter(Boolean).map((c) => [c.slice(0, c.indexOf("=")).trim(), c.slice(c.indexOf("=") + 1)]));
      const locais = [
        ["search_path", '"public", "extensions"'], ["role", papel], ["request.jwt.claims", JSON.stringify(claims)], ["request.jwt.claim.sub", claims.sub ?? ""],
        ["request.method", pedido.metodo], ["request.path", pedido.caminho], ["request.headers", JSON.stringify(cabecalhos)], ["request.cookies", JSON.stringify(cookies)],
        ...(esquema.papeis.get(papel) ?? []), ...ajustes,
      ];
      const par = new Parametros();
      await db.query(`select ${locais.map(([k, v]) => `set_config(${par.p(k)}, ${par.p(v)}, true)`).join(", ")}`, par.valores);
      const r = await fn(db);
      await db.query("COMMIT");
      return r;
    } catch (e) {
      await db.query("ROLLBACK").catch((x) => (quebrada = x));
      if (e instanceof ErroApi) throw e;
      if (!e.code && !e.severity) throw e;
      throw erroDoPostgres(e, papel !== "anon");
    } finally {
      db.release(quebrada);
    }
  }

  const explicar = async (db, plano) => {
    const par = new Parametros();
    const r = await db.query(`EXPLAIN (FORMAT JSON) ${contagemSql(esquema, plano, par)}`, par.valores);
    return Math.round(JSON.parse(r.rows[0]["QUERY PLAN"])[0].Plan["Plan Rows"]);
  };

  /** Roda "WITH pgrst_source AS (...)" e devolve corpo, linhas da página e total. */
  async function consultar(db, { fonte, selecao, plano, par, count, corpo, umaSo }) {
    const contar = count === "exact" || count === "estimated";
    const cte = contar ? `, pgrst_source_count AS (${contagemSql(esquema, plano, par)}${count === "estimated" ? ` LIMIT ${MAX_LINHAS + 1}` : ""})` : "";
    const sql = `WITH pgrst_source AS (${fonte})${cte} SELECT ${contar ? "(SELECT pg_catalog.count(*) FROM pgrst_source_count)" : "null"} AS total, ` +
      `${umaSo ? "1" : "pg_catalog.count(_postgrest_t)"} AS linhas, ${corpo} AS corpo, ${RESPOSTA_SQL} FROM (${selecao}) _postgrest_t`;
    const l = (await db.query(sql, par.valores)).rows[0];
    let total = l.total === null ? null : Number(l.total);
    if (count === "planned") total = await explicar(db, plano);
    if (count === "estimated" && total > MAX_LINHAS) total = Math.max(total, await explicar(db, plano));
    return { ...l, linhas: Number(l.linhas), total };
  }

  const exigirUma = (r) => {
    if (r.linhas !== 1) throw new ErroApi(406, "PGRST116", "Cannot coerce the result to a single JSON object", `The result contains ${r.linhas} rows`);
  };

  /** Cabeçalhos/status que a função pode ter pedido com set_config('response.headers' | 'response.status'). */
  function ajustarResposta(r, resposta) {
    if (r.status) resposta.status = Number(r.status);
    if (r.cabecalhos) for (const o of JSON.parse(r.cabecalhos)) Object.assign(resposta.cabecalhos, o);
    return resposta;
  }

  /** Resposta de leitura (tabela ou função). */
  function responder(pedido, r, plano, aceita) {
    const { contentRange, status } = faixaDaResposta(plano.salto ?? 0, r.linhas, r.total);
    if (r.linhas === MAX_LINHAS && !(plano.limite <= MAX_LINHAS)) aviso(`corte de ${MAX_LINHAS} linhas${plano.limite ? ` (pediu limit=${plano.limite})` : ""}`);
    return ajustarResposta(r, {
      status, cabecalhos: { "content-range": contentRange, "content-type": `${aceita.tipo}; charset=utf-8` }, corpo: pedido.metodo === "HEAD" ? null : r.corpo,
    });
  }

  async function ler(pedido, quem, tabela, prefer, aceita) {
    const p = lerPedido(pedido.params);
    avisarSobra(p);
    tabelaOuErro(esquema, tabela);
    aplicarFaixa(p, pedido.metodo, pedido.cabecalhos.range);
    const plano = planejarLeitura(esquema, tabela, p);
    const par = new Parametros();
    const fonte = leituraSql(esquema, plano, par);
    return transacao(quem, pedido, { somenteLeitura: true }, async (db) => {
      const r = await consultar(db, { fonte, selecao: "SELECT * FROM pgrst_source", plano, par, count: prefer.count, corpo: pedido.metodo === "HEAD" ? "''" : corpoSql(aceita) });
      if (aceita.objeto) exigirUma(r);
      return responder(pedido, r, plano, aceita);
    });
  }

  async function gravar(pedido, quem, tabela, prefer, aceita) {
    const p = lerPedido(pedido.params);
    avisarSobra(p);
    tabelaOuErro(esquema, tabela);
    if (prefer.return === "headers-only") throw naoCoberto("Prefer: return=headers-only");
    const devolver = prefer.return === "representation";
    const fonteSaida = '"pgrst_source"';
    const plano = planejarLeitura(esquema, tabela, p, { de: fonteSaida, nome: fonteSaida, maximo: Infinity });
    const par = new Parametros();
    const corpo = pedido.corpo.length ? pedido.corpo.toString("utf8") : "{}";
    const padroes = prefer.missing === "default";
    let fonte;
    if (pedido.metodo === "DELETE") fonte = exclusaoSql(esquema, plano, { devolver }, par);
    else {
      const colunas = p.colunas ?? chavesDoCorpo(corpo);
      fonte = pedido.metodo === "POST"
        ? insercaoSql(esquema, plano, corpo, { colunas, conflito: p.conflito, resolucao: prefer.resolution, padroes, devolver }, par)
        : atualizacaoSql(esquema, plano, corpo, { colunas, padroes, devolver }, par);
    }
    return transacao(quem, pedido, { somenteLeitura: false }, async (db) => {
      const r = await consultar(db, { fonte, selecao: devolver ? leituraSql(esquema, { ...plano, filtros: [] }, par) : "SELECT 1 FROM pgrst_source", plano, par, corpo: devolver ? corpoSql(aceita) : "''" });
      if (prefer.handling === "strict" && prefer["max-affected"] !== undefined && r.linhas > Number(prefer["max-affected"])) {
        throw new ErroApi(400, "PGRST124", "Query result exceeds max-affected preference constraint", `The query affects ${r.linhas} rows`);
      }
      if (aceita.objeto && devolver) exigirUma(r);
      const criado = pedido.metodo === "POST" ? (prefer.resolution === "merge-duplicates" && !(Number(r.inseridas) > 0) ? 200 : 201) : null;
      const cabecalhos = { "content-range": pedido.metodo === "PATCH" && r.linhas ? `0-${r.linhas - 1}/*` : "*/*" };
      if (prefer.count === "exact") cabecalhos["content-range"] = cabecalhos["content-range"].replace(/\*$/, String(r.linhas));
      if (devolver) cabecalhos["content-type"] = `${aceita.tipo}; charset=utf-8`;
      return ajustarResposta(r, { status: criado ?? (devolver ? 200 : 204), cabecalhos, corpo: devolver ? r.corpo : null });
    });
  }

  async function chamar(pedido, quem, nome, prefer, aceita) {
    const post = pedido.metodo === "POST";
    if (!post && !["GET", "HEAD"].includes(pedido.metodo)) throw new ErroApi(405, "PGRST101", `Cannot use the ${pedido.metodo} method on RPC`);
    const p = lerPedido(pedido.params, { rpcGet: !post });
    avisarSobra(p);
    const corpo = pedido.corpo.length ? pedido.corpo.toString("utf8") : "{}";
    const argumentos = post ? p.colunas ?? chavesDoCorpo(corpo) : p.argumentos.map(([k]) => k);
    const { funcao, corpoInteiro } = acharFuncao(esquema, nome, argumentos, { post, tipoCorpo: "json" });
    aplicarFaixa(p, pedido.metodo, pedido.cabecalhos.range);
    const alvo = funcao.ret_composto && funcao.ret_esquema === "public" && esquema.tabelas.has(funcao.ret_nome) ? funcao.ret_nome : nome;
    const plano = planejarLeitura(esquema, alvo, p, { de: '"pgrst_source"', nome: '"pgrst_source"' });
    const par = new Parametros();
    const fonte = chamadaSql(funcao, { corpo, pares: post ? null : p.argumentos, usados: new Set(argumentos), corpoInteiro }, par);
    const selecao = funcao.ret_vazio ? "SELECT 1 FROM pgrst_source" : leituraSql(esquema, plano, par);
    const ajustes = funcao.config.filter((c) => c.startsWith("statement_timeout=")).map((c) => ["statement_timeout", c.slice("statement_timeout=".length)]);
    return transacao(quem, pedido, { somenteLeitura: !post || funcao.volatil !== "v", ajustes }, async (db) => {
      const r = await consultar(db, { fonte, selecao, plano, par, count: prefer.count, corpo: pedido.metodo === "HEAD" ? "''" : corpoSql(aceita, funcao), umaSo: !funcao.conjunto });
      if (aceita.objeto && funcao.conjunto) exigirUma(r);
      if (funcao.ret_vazio) return ajustarResposta(r, { status: 204, cabecalhos: { "content-range": "0-0/*" }, corpo: null });
      return responder(pedido, r, plano, aceita);
    });
  }

  /** Texto depois do ")" final de or=/and= é ignorado pelo PostgREST: quase sempre é busca com parêntese sem aspas. */
  function avisarSobra(p) {
    for (const f of p.filtros) if (f.sobra) aviso(`or/and com texto sobrando, ignorado como na produção: ${JSON.stringify(f.sobra)}`);
  }

  async function atender(pedido) {
    const chave = erroDaChave(pedido.cabecalhos, pedido.params);
    if (chave) return { status: 401, cabecalhos: { "content-type": "application/json; charset=utf-8" }, corpo: JSON.stringify(chave) };
    pedido.params.delete("apikey");
    for (const c of ["accept-profile", "content-profile"]) {
      const perfil = pedido.cabecalhos[c];
      if (perfil && perfil !== "public") throw new ErroApi(406, "PGRST106", `Invalid schema: ${perfil}`, null, "Only the following schemas are exposed: public, graphql_public");
    }
    const quem = identidade(pedido.cabecalhos);
    pedido.quem = `${quem.papel}${quem.claims.sub ? `:${quem.claims.sub.slice(0, 8)}` : ""}`;
    const partes = pedido.caminho.replace(/^\/rest\/v1\/?/, "").split("/").map(decodeURIComponent);
    if (partes[0] === "") throw naoCoberto("a descrição OpenAPI em /rest/v1/");
    if (partes.length > 2 || (partes.length === 2 && partes[0] !== "rpc")) throw new ErroApi(404, "PGRST125", "Invalid path specified in request URL");
    if (pedido.corpo.length && !/^application\/(json|vnd\.pgrst\.(object|array)(\+json)?)\b/i.test(pedido.cabecalhos["content-type"] ?? "application/json")) {
      throw naoCoberto(`corpo do tipo ${pedido.cabecalhos["content-type"]}`);
    }
    const prefer = lerPrefer(pedido.cabecalhos.prefer);
    const aceita = lerAccept(pedido.cabecalhos.accept);
    const rodar = () => {
      if (partes.length === 2) return chamar(pedido, quem, partes[1], prefer, aceita);
      if (["GET", "HEAD"].includes(pedido.metodo)) return ler(pedido, quem, partes[0], prefer, aceita);
      if (["POST", "PATCH", "DELETE"].includes(pedido.metodo)) return gravar(pedido, quem, partes[0], prefer, aceita);
      throw pedido.metodo === "PUT" ? naoCoberto("PUT em tabela") : new ErroApi(405, "PGRST117", `Unsupported HTTP method: ${pedido.metodo}`);
    };
    if (!esquema) await recarregar();
    try {
      return await rodar();
    } catch (e) {
      // tabela/coluna/função nova desde a última leitura: relê o esquema uma vez (na produção é o NOTIFY pgrst)
      if (e instanceof ErroApi && ["PGRST200", "PGRST202", "PGRST204", "PGRST205"].includes(e.code) && Date.now() - esquema.lidoEm > 3000) {
        await recarregar();
        return rodar();
      }
      throw e;
    }
  }

  return { atender, recarregar, fechar: () => pool.end(), esquema: () => esquema };
}
