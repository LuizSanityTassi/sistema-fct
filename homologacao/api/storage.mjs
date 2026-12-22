// /storage/v1 — faz o papel do Storage: a permissão é o RLS de storage.objects, com o papel de quem pede.
// Cada arquivo fica em .homologacao/arquivos/<bucket>/<versão>; o nome de verdade só existe no banco.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { HOST, PASTA_ARQUIVOS, PORTA_BANCO, assinarJwt, chaves } from "../config.mjs";
import { lerJwt, tokenDoPedido } from "./jwt.mjs";

const LIMITE_GERAL = 50 * 1024 * 1024; // padrão do Supabase
const CHAVE_VALIDA = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/; // acento é recusado, como na produção
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ErroStorage extends Error {
  constructor(codigo, error, message, http = 400) {
    super(message);
    Object.assign(this, { codigo: String(codigo), error, http });
  }
}
const naoCoberto = (o_que) => new ErroStorage(501, "homologacao", `A homologação local não cobre: ${o_que}`, 501);
const naoAchou = () => new ErroStorage(404, "not_found", "Object not found");

const caminhoNoDisco = (bucket, versao) => path.join(PASTA_ARQUIVOS, bucket.replace(/[^\w-]/g, "_"), versao);

/** Guarda o conteúdo e devolve a versão e os metadados no formato do Supabase. */
function gravarNoDisco(bucket, conteudo, tipo, cache = "max-age=3600") {
  const versao = crypto.randomUUID();
  const destino = caminhoNoDisco(bucket, versao);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, conteudo);
  const metadados = {
    eTag: `"${crypto.createHash("md5").update(conteudo).digest("hex")}"`, size: conteudo.length, mimetype: tipo, cacheControl: cache,
    lastModified: new Date().toISOString(), contentLength: conteudo.length, httpStatusCode: 200,
  };
  return { versao, metadados };
}

/** Para a semeadura: grava um arquivo direto, sem passar pelas regras de acesso. `dono` = id do usuário. */
export async function guardarArquivo(db, { bucket, caminho, conteudo, tipo, dono = null }) {
  if (!CHAVE_VALIDA.test(caminho)) throw new Error(`Nome de arquivo recusado pelo Storage: ${caminho}`);
  const { versao, metadados } = gravarNoDisco(bucket, Buffer.from(conteudo), tipo);
  await db.query(
    `insert into storage.objects (bucket_id, name, owner, owner_id, metadata, version) values ($1, $2, $3::uuid, $3::text, $4, $5)
     on conflict (bucket_id, name) do update set metadata = excluded.metadata, version = excluded.version, owner = excluded.owner, owner_id = excluded.owner_id, updated_at = now()`,
    [bucket, caminho, dono, metadados, versao]);
  return caminho;
}

export function criarStorage({ banco }) {
  const pool = new pg.Pool({
    host: HOST, port: PORTA_BANCO, user: "supabase_storage_admin", password: chaves().senhaBanco, database: banco, max: 5, idleTimeoutMillis: 60_000, application_name: "Storage (homologação)",
  });
  pool.on("error", () => {});

  /** Transação com o papel de quem pede (`quem` nulo = dono do Storage, sem RLS). */
  async function transacao(quem, fn) {
    const db = await pool.connect();
    let quebrada;
    try {
      await db.query("begin");
      if (quem) {
        const claims = JSON.stringify(quem);
        await db.query(`select set_config('role', $1, true), set_config('request.jwt.claim.role', $1, true), set_config('request.jwt', $2, true),
                               set_config('request.jwt.claim.sub', $3, true), set_config('request.jwt.claims', $2, true), set_config('search_path', 'storage, public, extensions', true)`,
          [quem.role ?? "anon", claims, quem.sub ?? ""]);
      }
      const r = await fn(db);
      await db.query("commit");
      return r;
    } catch (e) {
      await db.query("rollback").catch((x) => (quebrada = x));
      if (e.code === "42501") throw new ErroStorage(403, "Unauthorized", e.message);
      if (e.code === "23505") throw new ErroStorage(409, "Duplicate", "The resource already exists");
      if (e.code === "23503") throw new ErroStorage(404, "Bucket not found", "Bucket not found");
      if (e.code && !(e instanceof ErroStorage)) throw new ErroStorage(500, "DatabaseError", e.message, 500);
      throw e;
    } finally {
      db.release(quebrada);
    }
  }

  function quemPede(pedido) {
    const token = tokenDoPedido(pedido.cabecalhos);
    if (!token) throw new ErroStorage(400, "Error", "headers must have required property 'authorization'");
    const { claims, erro } = lerJwt(token);
    if (erro) throw new ErroStorage(403, "Unauthorized", erro === "expirado" ? '"exp" claim timestamp check failed' : erro === "formato" ? "Invalid Compact JWS" : "signature verification failed");
    pedido.quem = `${claims.role}${claims.sub ? `:${claims.sub.slice(0, 8)}` : ""}`;
    return claims;
  }

  const lerBucket = (db, id) => db.query("select * from storage.buckets where id = $1", [id]).then((r) => r.rows[0]);
  const lerObjeto = (db, bucket, nome) => db.query("select * from storage.objects where bucket_id = $1 and name = $2", [bucket, nome]).then((r) => r.rows[0]);

  /** Separa o arquivo do corpo: multipart (File/Blob) ou bytes diretos. */
  async function lerEnvio(pedido) {
    const tipo = pedido.cabecalhos["content-type"] ?? "application/octet-stream";
    if (!tipo.startsWith("multipart/form-data")) {
      return { conteudo: pedido.corpo, tipo, cache: pedido.cabecalhos["cache-control"] ?? "no-cache" };
    }
    const form = await new Response(pedido.corpo, { headers: { "content-type": tipo } }).formData();
    const arquivo = [...form.values()].find((v) => typeof v !== "string");
    if (!arquivo) throw new ErroStorage(400, "Error", "no file in multipart body");
    return { conteudo: Buffer.from(await arquivo.arrayBuffer()), tipo: form.get("contentType") ?? (arquivo.type || "application/octet-stream"), cache: `max-age=${form.get("cacheControl") ?? 3600}` };
  }

  /** Endereço assinado para envio: quem pede precisa poder criar o arquivo; quem usa o endereço não precisa de mais nada. */
  async function assinarEnvio(pedido, bucketId, nome) {
    const quem = quemPede(pedido);
    if (!nome || !CHAVE_VALIDA.test(nome)) throw new ErroStorage(400, "InvalidKey", `Invalid key: ${nome}`);
    if (!(await transacao(null, (db) => lerBucket(db, bucketId)))) throw new ErroStorage(404, "Bucket not found", "Bucket not found");
    if (await transacao(null, (db) => lerObjeto(db, bucketId, nome))) throw new ErroStorage(409, "Duplicate", "The resource already exists");
    const DESFEITO = Symbol("desfeito");
    await transacao(quem, async (db) => {
      await db.query("insert into storage.objects (bucket_id, name, owner, owner_id, version) values ($1, $2, $3::uuid, $4, 'teste')", [bucketId, nome, UUID.test(quem.sub ?? "") ? quem.sub : null, quem.sub ?? null]);
      throw DESFEITO; // só testa a permissão
    }).catch((e) => {
      if (e !== DESFEITO) throw e;
    });
    const iat = Math.floor(Date.now() / 1000);
    const token = assinarJwt({ url: `${bucketId}/${nome}`, owner: quem.sub ?? null, upsert: pedido.cabecalhos["x-upsert"] === "true", iat, exp: iat + 2 * 3600 }, chaves().jwt);
    return { json: { url: `/object/upload/sign/${bucketId}/${nome}?token=${token}`, token } };
  }

  async function enviarAssinado(pedido, bucketId, nome) {
    const { claims, erro } = lerJwt(pedido.params.get("token"));
    if (erro) throw new ErroStorage(400, "InvalidJWT", erro === "expirado" ? '"exp" claim timestamp check failed' : "signature verification failed");
    if (claims.url !== `${bucketId}/${nome}`) throw new ErroStorage(400, "InvalidSignature", "Invalid signature");
    pedido.quem = "envio-assinado";
    return enviar(pedido, bucketId, nome, { sub: claims.owner, role: "service_role", substituir: !!claims.upsert });
  }

  async function enviar(pedido, bucketId, nome, assinado = null) {
    const quem = assinado ?? quemPede(pedido);
    if (!nome || !CHAVE_VALIDA.test(nome)) throw new ErroStorage(400, "InvalidKey", `Invalid key: ${nome}`);
    const bucket = await transacao(null, (db) => lerBucket(db, bucketId));
    if (!bucket) throw new ErroStorage(404, "Bucket not found", "Bucket not found");
    const { conteudo, tipo, cache } = await lerEnvio(pedido);
    const mime = tipo.split(";")[0].trim().toLowerCase();
    const aceitos = bucket.allowed_mime_types;
    if (aceitos?.length && !aceitos.some((a) => a === "*/*" || a === mime || (a.endsWith("/*") && mime.startsWith(a.slice(0, -1))))) throw new ErroStorage(415, "invalid_mime_type", `mime type ${mime} is not supported`);
    if (conteudo.length > Math.min(Number(bucket.file_size_limit ?? LIMITE_GERAL), LIMITE_GERAL)) throw new ErroStorage(413, "Payload too large", "The object exceeded the maximum allowed size");
    const substituir = assinado ? assinado.substituir : pedido.metodo === "PUT" || pedido.cabecalhos["x-upsert"] === "true";
    const { versao, metadados } = gravarNoDisco(bucketId, conteudo, tipo, cache);
    try {
      const antes = await transacao(null, (db) => lerObjeto(db, bucketId, nome));
      // sem RETURNING: o envio simples só exige a política de INSERT; o x-upsert exige também SELECT e UPDATE
      await transacao(quem, (db) => db.query(
        `insert into storage.objects (bucket_id, name, owner, owner_id, metadata, version) values ($1, $2, $3::uuid, $4, $5, $6)
         ${substituir ? "on conflict (bucket_id, name) do update set metadata = excluded.metadata, version = excluded.version, owner = excluded.owner, owner_id = excluded.owner_id, updated_at = now()" : ""}`,
        [bucketId, nome, UUID.test(quem.sub ?? "") ? quem.sub : null, quem.sub ?? null, metadados, versao]));
      if (antes) fs.rmSync(caminhoNoDisco(bucketId, antes.version), { force: true });
    } catch (e) {
      fs.rmSync(caminhoNoDisco(bucketId, versao), { force: true });
      throw e;
    }
    const gravado = await transacao(null, (db) => lerObjeto(db, bucketId, nome));
    return { json: { Id: gravado.id, Key: `${bucketId}/${nome}` } };
  }

  /** Entrega o arquivo do disco, com faixa (Range) e nome para baixar. */
  function entregar(pedido, objeto) {
    const arquivo = caminhoNoDisco(objeto.bucket_id, objeto.version);
    if (!fs.existsSync(arquivo)) throw naoAchou();
    const total = fs.statSync(arquivo).size;
    const m = objeto.metadata ?? {};
    const cabecalhos = {
      "content-type": m.mimetype ?? "application/octet-stream", "cache-control": m.cacheControl ?? "no-cache", etag: m.eTag, "accept-ranges": "bytes",
      "last-modified": new Date(objeto.updated_at).toUTCString(),
    };
    if (pedido.params.has("download")) {
      const nome = pedido.params.get("download");
      cabecalhos["content-disposition"] = nome ? `attachment; filename=${encodeURIComponent(nome)}; filename*=UTF-8''${encodeURIComponent(nome)};` : "attachment;";
    }
    const faixa = /^bytes=(\d+)-(\d*)$/.exec(pedido.cabecalhos.range ?? "");
    if (!faixa) return { status: 200, cabecalhos, corpo: fs.readFileSync(arquivo) };
    const [ini, fim] = [Number(faixa[1]), Math.min(faixa[2] === "" ? total - 1 : Number(faixa[2]), total - 1)];
    if (ini > fim) return { status: 416, cabecalhos: { "content-range": `bytes */${total}` }, corpo: null };
    return { status: 206, cabecalhos: { ...cabecalhos, "content-range": `bytes ${ini}-${fim}/${total}` }, corpo: fs.readFileSync(arquivo).subarray(ini, fim + 1) };
  }

  const baixar = async (pedido, bucket, nome) => {
    const quem = quemPede(pedido);
    const o = await transacao(quem, (db) => lerObjeto(db, bucket, nome));
    if (!o) throw naoAchou();
    return entregar(pedido, o);
  };

  async function baixarPublico(pedido, bucket, nome) {
    const o = await transacao(null, async (db) => ((await lerBucket(db, bucket))?.public ? lerObjeto(db, bucket, nome) : null));
    if (!o) throw naoAchou();
    return entregar(pedido, o);
  }

  const assinar = (bucket, nome, validade) => {
    const iat = Math.floor(Date.now() / 1000);
    return `/object/sign/${bucket}/${nome}?token=${assinarJwt({ url: `${bucket}/${nome}`, iat, exp: iat + validade }, chaves().jwt)}`;
  };

  function validadeDe(corpo) {
    const n = Number(corpo.expiresIn);
    if (!Number.isInteger(n) || n < 1) throw new ErroStorage(400, "Error", "body/expiresIn must be >= 1");
    return n;
  }

  async function assinarUm(pedido, bucket, nome, corpo) {
    const quem = quemPede(pedido);
    if (corpo.transform) throw naoCoberto("transformação de imagem");
    const validade = validadeDe(corpo);
    if (!(await transacao(quem, (db) => lerObjeto(db, bucket, nome)))) throw naoAchou();
    return { json: { signedURL: assinar(bucket, nome, validade) } };
  }

  async function assinarVarios(pedido, bucket, corpo) {
    const quem = quemPede(pedido);
    const validade = validadeDe(corpo);
    const { rows } = await transacao(quem, (db) => db.query("select name from storage.objects where bucket_id = $1 and name = any($2)", [bucket, corpo.paths ?? []]));
    const vistos = new Set(rows.map((r) => r.name));
    return { json: (corpo.paths ?? []).map((p) => (vistos.has(p)
      ? { error: null, path: p, signedURL: assinar(bucket, p, validade) }
      : { error: "Either the object does not exist or you do not have access to it", path: p, signedURL: null })) };
  }

  async function lerAssinado(pedido, bucket, nome) {
    const { claims, erro } = lerJwt(pedido.params.get("token"));
    if (erro) throw new ErroStorage(400, "InvalidJWT", erro === "expirado" ? '"exp" claim timestamp check failed' : "signature verification failed");
    if (claims.url !== `${bucket}/${nome}`) throw new ErroStorage(400, "InvalidSignature", "Invalid signature");
    pedido.quem = "url-assinada";
    const o = await transacao(null, (db) => lerObjeto(db, bucket, nome)); // a assinatura já é a permissão
    if (!o) throw naoAchou();
    return entregar(pedido, o);
  }

  async function remover(pedido, bucket, nomes) {
    const quem = quemPede(pedido);
    if (!Array.isArray(nomes) || !nomes.length) throw new ErroStorage(400, "Error", "body/prefixes must NOT have fewer than 1 items");
    // o que a pessoa não pode ver ou apagar simplesmente não volta na lista, sem erro (igual à produção)
    const { rows } = await transacao(quem, (db) => db.query("delete from storage.objects where bucket_id = $1 and name = any($2) returning *", [bucket, nomes]));
    for (const o of rows) fs.rmSync(caminhoNoDisco(bucket, o.version), { force: true });
    return rows;
  }

  /** Lista um nível da pasta: arquivos com metadados, subpastas com id nulo. */
  async function listar(pedido, bucket, corpo) {
    const quem = quemPede(pedido);
    const pasta = (corpo.prefix ?? "").replace(/^\/|\/$/g, "");
    const base = pasta ? `${pasta}/` : "";
    const coluna = { name: "name", created_at: "created_at", updated_at: "updated_at", last_accessed_at: "last_accessed_at" }[corpo.sortBy?.column ?? "name"];
    if (!coluna) throw new ErroStorage(400, "Error", "sortBy.column inválido");
    const { rows } = await transacao(quem, (db) => db.query(
      `with vistos as (select o.*, substr(o.name, length($2) + 1) as resto from storage.objects o where o.bucket_id = $1 and starts_with(o.name, $2) and o.name ilike $3)
       select split_part(resto, '/', 1) as name, null::uuid as id, null::timestamptz as updated_at, null::timestamptz as created_at, null::timestamptz as last_accessed_at, null::jsonb as metadata
         from vistos where resto like '%/%' group by 1
       union all select resto, id, updated_at, created_at, last_accessed_at, metadata from vistos where resto not like '%/%'
       order by ${coluna} ${corpo.sortBy?.order === "desc" ? "desc" : "asc"} limit $4 offset $5`,
      [bucket, base, `${base.replace(/[\\%_]/g, "\\$&")}${corpo.search ? `${corpo.search}%` : "%"}`, corpo.limit ?? 100, corpo.offset ?? 0]));
    return { json: rows };
  }

  async function rotear(pedido) {
    let partes;
    try {
      partes = pedido.caminho.replace(/^\/storage\/v1\/?/, "").split("/").map(decodeURIComponent);
    } catch {
      throw new ErroStorage(400, "InvalidKey", "Invalid key");
    }
    const [raiz, a, b] = partes;
    const m = pedido.metodo;
    const ler = m === "GET" || m === "HEAD";
    const json = () => {
      if (!pedido.corpo.length) return {};
      try {
        return JSON.parse(pedido.corpo.toString("utf8"));
      } catch {
        throw new ErroStorage(400, "Error", "Body is not valid JSON");
      }
    };
    if (raiz !== "object") throw naoCoberto(`${m} /${partes.join("/")} (buckets, TUS, transformação de imagem e afins)`);
    if (a === "upload" && b === "sign" && partes[3]) {
      const nome = partes.slice(4).join("/");
      if (m === "POST") return assinarEnvio(pedido, partes[3], nome);
      if (m === "PUT") return enviarAssinado(pedido, partes[3], nome);
    }
    if (["copy", "move", "info", "upload", "list-v2"].includes(a) && partes.length > 1) throw naoCoberto(`/object/${a}`);
    if (a === "sign") {
      const nome = partes.slice(3).join("/");
      if (ler) return lerAssinado(pedido, b, nome);
      if (m === "POST") return nome ? assinarUm(pedido, b, nome, json()) : assinarVarios(pedido, b, json());
    }
    if (a === "list" && m === "POST") return listar(pedido, b, json());
    if (a === "public" && ler) return baixarPublico(pedido, b, partes.slice(3).join("/"));
    if (a === "authenticated" && ler) return baixar(pedido, b, partes.slice(3).join("/"));
    const nome = partes.slice(2).join("/");
    if (ler && nome) return baixar(pedido, a, nome);
    if ((m === "POST" || m === "PUT") && a) return enviar(pedido, a, nome);
    if (m === "DELETE" && a && !nome) return { json: await remover(pedido, a, json().prefixes) };
    if (m === "DELETE" && nome) {
      if (!(await remover(pedido, a, [nome])).length) throw naoAchou();
      return { json: { message: "Successfully deleted" } };
    }
    throw naoCoberto(`${m} /${partes.join("/")}`);
  }

  async function atender(pedido) {
    try {
      const r = await rotear(pedido);
      return r.json === undefined ? r : { status: 200, cabecalhos: { "content-type": "application/json; charset=utf-8" }, corpo: JSON.stringify(r.json) };
    } catch (e) {
      if (!(e instanceof ErroStorage)) throw e;
      return { status: e.http, cabecalhos: { "content-type": "application/json; charset=utf-8" }, corpo: JSON.stringify({ statusCode: e.codigo, error: e.error, message: e.message }) };
    }
  }

  return { atender, fechar: () => pool.end() };
}
