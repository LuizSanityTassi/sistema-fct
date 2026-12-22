// QR Code das etiquetas de patrimônio (só servidor). Aponta para a ficha do equipamento no sistema.
import { headers } from "next/headers";
import QRCode from "qrcode";
import { SITE } from "@/lib/email";

/** Endereço do sistema que está atendendo (produção, preview ou local), para o link do QR. */
export async function origemDoSistema() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "portal.farmaciafct.com.br";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** A etiqueta fica anos colada no equipamento: aponta sempre para o portal, mesmo impressa de um ambiente de teste. */
export const linkDoAtivo = (id: string) => `${SITE}/ti/ativos/${id}`;

/** SVG do QR (sem margem extra; correção média, aguenta etiqueta um pouco riscada). */
export function svgQr(texto: string) {
  return QRCode.toString(texto, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0b1f3a", light: "#ffffff" } });
}
