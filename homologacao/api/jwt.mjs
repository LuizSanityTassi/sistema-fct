// Leitura do token (HS256 com o segredo local, ou ES256 com a chave local) e das chaves de API.
import crypto from "node:crypto";
import { chaves } from "../config.mjs";

/** Confere assinatura e validade. Devolve { claims } ou { erro: "formato" | "assinatura" | "expirado", claims? }. */
export function lerJwt(token, segredo = chaves().jwt) {
  const partes = String(token ?? "").split(".");
  if (partes.length !== 3) return { erro: "formato" };
  let cabecalho, claims;
  try {
    cabecalho = JSON.parse(Buffer.from(partes[0], "base64url"));
    claims = JSON.parse(Buffer.from(partes[1], "base64url"));
  } catch {
    return { erro: "formato" };
  }
  const assinado = `${partes[0]}.${partes[1]}`;
  const veio = Buffer.from(partes[2], "base64url");
  if (cabecalho.alg === "ES256") {
    const { publica } = chaves().es256;
    if (cabecalho.kid !== publica.kid || !crypto.verify("sha256", assinado, { key: crypto.createPublicKey({ key: publica, format: "jwk" }), dsaEncoding: "ieee-p1363" }, veio)) return { erro: "assinatura" };
  } else {
    if (cabecalho.alg !== "HS256") return { erro: "assinatura" };
    const certa = crypto.createHmac("sha256", segredo).update(assinado).digest();
    if (veio.length !== certa.length || !crypto.timingSafeEqual(veio, certa)) return { erro: "assinatura" };
  }
  if (typeof claims.exp === "number" && claims.exp <= Date.now() / 1000) return { erro: "expirado", claims };
  return { claims };
}

/** Token do cabeçalho Authorization (sem o "Bearer"), ou null. */
export function tokenDoPedido(cabecalhos) {
  return /^Bearer\s+(.+)$/i.exec(cabecalhos.authorization ?? "")?.[1]?.trim() ?? null;
}

/** A porta de entrada do Supabase recusa quem não manda uma chave conhecida no `apikey`. Devolve o corpo do erro, ou null. */
export function erroDaChave(cabecalhos, params) {
  const chave = cabecalhos.apikey ?? params?.get("apikey");
  if (!chave) return { message: "No API key found in request", hint: "No `apikey` request header or url param was found." };
  const { anon, servico } = chaves();
  if (chave !== anon && chave !== servico) return { message: "Invalid API key", hint: "Double check your Supabase `anon` or `service_role` API key." };
  return null;
}
