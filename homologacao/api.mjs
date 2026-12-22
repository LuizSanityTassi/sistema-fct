// Servidor local que faz o papel do Supabase para o supabase-js: /rest/v1 (PostgREST), /auth/v1 (GoTrue) e /storage/v1.
// Só escuta em 127.0.0.1. O que não é coberto responde 501 com o motivo.
// Uso direto: node homologacao/api.mjs  (o banco precisa estar no ar; o normal é usar o iniciar.mjs)
import fs from "node:fs";
import http from "node:http";
import { pathToFileURL } from "node:url";
import { BANCO, HOST, LOG_API, PORTA_API, URL_API, chaves, garantirPasta } from "./config.mjs";
import { criarAuth } from "./api/auth.mjs";
import { ErroApi } from "./api/erros.mjs";
import { criarRest } from "./api/rest.mjs";
import { criarStorage } from "./api/storage.mjs";

const LIMITE_CORPO = 80 * 1024 * 1024;
const EXPOSTOS = "Content-Encoding, Content-Location, Content-Range, Content-Type, Content-Disposition, Date, Location, Server, Transfer-Encoding, Range-Unit, X-Total-Count, Link, X-Supabase-Api-Version";

function lerCorpo(req) {
  if (req.method === "GET" || req.method === "HEAD") return Promise.resolve(Buffer.alloc(0));
  return new Promise((ok, falha) => {
    const partes = [];
    let tamanho = 0;
    req.on("data", (p) => {
      tamanho += p.length;
      if (tamanho > LIMITE_CORPO) return falha(new ErroApi(413, "HOMOLOGACAO", "Corpo maior que 80 MB"));
      partes.push(p);
    });
    req.on("end", () => ok(Buffer.concat(partes)));
    req.on("error", falha);
  });
}

/**
 * Sobe a API. `parar` e `limpar` atendem os pedidos do parar.mjs e do "iniciar.mjs --limpar" feito de outro terminal
 * (POST /homologacao/parar e /homologacao/limpar, com a chave de controle).
 */
export async function iniciarApi({ banco = BANCO, porta = PORTA_API, parar = null, limpar = null } = {}) {
  garantirPasta();
  const registro = fs.createWriteStream(LOG_API, { flags: "w" });
  const anotar = (texto) => registro.write(`${new Date().toISOString().slice(11, 23)} ${texto}\n`);
  let atual = "";
  const rest = criarRest({ banco, aviso: (t) => anotar(`AVISO ${t} — ${atual}`) });
  const auth = criarAuth({ banco });
  const storage = criarStorage({ banco });

  let atendendo = 0;
  let portao = Promise.resolve();
  /** Segura os pedidos novos, espera os que estão em curso e roda `fn` (ex.: recriar o banco). */
  async function pausar(fn) {
    let abrir;
    portao = new Promise((ok) => (abrir = ok));
    try {
      for (let i = 0; i < 100 && atendendo > 0; i++) await new Promise((ok) => setTimeout(ok, 100));
      return await fn();
    } finally {
      await rest.recarregar().catch(() => {});
      abrir();
    }
  }

  async function controle(pedido) {
    const json = (status, corpo) => ({ status, cabecalhos: { "content-type": "application/json; charset=utf-8" }, corpo: JSON.stringify(corpo) });
    if (pedido.caminho === "/homologacao/saude") return json(200, { ok: true, banco, pid: process.pid });
    if (pedido.metodo !== "POST" || pedido.cabecalhos["x-controle"] !== chaves().controle) return json(403, { message: "Só o parar.mjs usa este endereço." });
    if (pedido.caminho === "/homologacao/recarregar") return rest.recarregar().then(() => json(200, { ok: true }));
    if (pedido.caminho === "/homologacao/limpar" && limpar) return pausar(limpar).then(() => json(200, { ok: true }));
    if (pedido.caminho === "/homologacao/parar" && parar) {
      setTimeout(parar, 50);
      return json(202, { ok: true });
    }
    return json(404, { message: "Endereço desconhecido." });
  }

  async function atender(pedido) {
    const c = pedido.caminho;
    if (c.startsWith("/homologacao/")) return controle(pedido);
    const parte = c.startsWith("/rest/v1") ? rest : c.startsWith("/auth/v1/") ? auth : c.startsWith("/storage/v1/") ? storage : null;
    if (!parte) throw new ErroApi(501, "HOMOLOGACAO", `A homologação local não cobre ${c} (Realtime, Edge Functions e GraphQL ficam de fora).`);
    await portao;
    atendendo++;
    try {
      return await parte.atender(pedido);
    } finally {
      atendendo--;
    }
  }

  const servidor = http.createServer(async (req, res) => {
    const t0 = performance.now();
    const url = new URL(req.url, URL_API);
    const pedido = { metodo: req.method, caminho: url.pathname, params: url.searchParams, cabecalhos: req.headers, ip: req.socket.remoteAddress, quem: "-" };
    const linha = `${req.method} ${decodeURIComponent(url.pathname.replace(/%(?![0-9a-f]{2})/gi, "%25"))}${url.search ? ` ?${[...url.searchParams].filter(([k]) => k !== "token").map(([k, v]) => `${k}=${v}`).join("&").slice(0, 400)}` : ""}`;
    const cors = {
      "access-control-allow-origin": "*", "access-control-expose-headers": EXPOSTOS,
      ...(req.method === "OPTIONS" ? {
        "access-control-allow-methods": "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS", "access-control-max-age": "86400",
        "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
      } : {}),
    };
    if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
    let r;
    let falha = "";
    try {
      pedido.corpo = await lerCorpo(req);
      atual = linha;
      r = await atender(pedido);
      if (r.status >= 400) falha = String(r.corpo ?? "").slice(0, 300);
    } catch (e) {
      const erro = e instanceof ErroApi ? e : new ErroApi(500, "HOMOLOGACAO", `Erro interno da homologação: ${e.message}`);
      if (erro !== e) anotar(`ERRO INTERNO ${linha}\n${e.stack}`);
      falha = JSON.stringify(erro.corpo());
      r = { status: erro.status, cabecalhos: { "content-type": "application/json; charset=utf-8", ...(erro.status === 401 ? { "www-authenticate": "Bearer" } : {}), ...erro.cabecalhos }, corpo: falha };
    }
    const corpo = r.corpo == null ? null : Buffer.from(r.corpo);
    if (!res.destroyed) {
      res.writeHead(r.status, { ...cors, ...r.cabecalhos, ...(corpo ? { "content-length": corpo.length } : {}) });
      res.end(corpo ?? undefined);
    }
    anotar(`${r.status} ${(performance.now() - t0).toFixed(0).padStart(4)}ms ${pedido.quem} ${linha}${falha ? `\n      ${falha}` : ""}`);
  });
  servidor.keepAliveTimeout = 65_000; // maior que o do cliente, para não derrubar conexão reaproveitada
  servidor.headersTimeout = 70_000;

  await rest.recarregar();
  await new Promise((ok, falha) => {
    servidor.once("error", (e) => falha(e.code === "EADDRINUSE" ? new Error(`A porta ${porta} já está em uso. Rode "node homologacao/parar.mjs" ou escolha outra com HOMOLOG_PORTA_API.`) : e));
    servidor.listen(porta, HOST, ok);
  });

  return {
    porta: servidor.address().port,
    recarregar: rest.recarregar,
    async parar() {
      servidor.closeAllConnections();
      await new Promise((ok) => servidor.close(ok));
      await Promise.allSettled([rest.fechar(), auth.fechar(), storage.fechar()]);
      await new Promise((ok) => registro.end(ok));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const banco = process.argv[2] ?? BANCO;
  let api;
  const sair = async () => (await api?.parar(), process.exit(0));
  api = await iniciarApi({ banco, parar: sair });
  console.log(`API local em ${URL_API} (banco ${banco}). Ctrl+C encerra.`);
  process.on("SIGINT", sair);
  process.on("SIGTERM", sair);
}
