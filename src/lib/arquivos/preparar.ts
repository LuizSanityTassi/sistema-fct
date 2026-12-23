"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BUCKET_ENTRADA } from "./entrada";
import { donoDaEntrada, limparEntrada } from "./receber";

export type Preparo = { caminho: string; token: string } | { indisponivel: true } | { erro: string };

/**
 * Endereço assinado para o navegador mandar um arquivo direto ao Storage. Vale para um arquivo só, na pasta de quem pediu.
 * `convite`: token do link de contratação, para quem envia sem login.
 */
export async function prepararEnvio(convite?: string): Promise<Preparo> {
  const dono = await donoDaEntrada(typeof convite === "string" ? convite : undefined);
  if (!dono) return { erro: "Este link não aceita mais arquivos. Peça um novo ao RH." };
  const admin = createAdminClient();
  if (!admin) return { indisponivel: true };
  const caminho = `${dono}/${randomUUID()}`;
  const { data, error } = await admin.storage.from(BUCKET_ENTRADA).createSignedUploadUrl(caminho);
  if (error) {
    // antes da migração 0237 a área de chegada não existe: o arquivo segue junto no formulário, como sempre foi
    console.error("[entrada] envio direto indisponível:", error.message);
    return { indisponivel: true };
  }
  after(() => limparEntrada(admin));
  return { caminho, token: data.token };
}
