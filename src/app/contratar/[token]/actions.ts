"use server";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CAMPOS_CONTRATACAO,
  DOCUMENTOS_CONTRATACAO,
  TAMANHO_MAX_ARQUIVO,
  TIPOS_ARQUIVO_ACEITOS,
  type ArquivoContratacao,
} from "@/lib/rh/contratacao";

export type EstadoEnvio = { erro?: string; erros?: Record<string, string>; enviado?: boolean };

const EXTENSAO: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  return typeof v === "string" ? v.trim() : "";
}

/** Recebe o formulário do link: valida, envia os documentos ao armazenamento privado e marca como enviada. */
export async function enviarContratacao(token: string, _anterior: EstadoEnvio, fd: FormData): Promise<EstadoEnvio> {
  const admin = createAdminClient();
  if (!admin) return { erro: "O servidor não está configurado para receber o formulário. Avise o RH." };

  const { data: linha } = await admin.from("rh_contratacoes").select("id, status, expira_em, dados").eq("token", token).maybeSingle();
  if (!linha || linha.status !== "aberta" || new Date(linha.expira_em) < new Date()) {
    return { erro: "Este link não está mais disponível. Peça um novo link ao RH." };
  }

  const erros: Record<string, string> = {};
  const dados: Record<string, string> = {};
  for (const c of CAMPOS_CONTRATACAO) {
    let v = texto(fd, c.nome);
    // tudo em caixa alta, menos e-mail e chave PIX (que diferenciam maiúsculas/minúsculas) e campos de escolha/data
    if (c.tipo !== "email" && c.tipo !== "select" && c.tipo !== "date" && c.nome !== "chave_pix") v = v.toUpperCase();
    if (c.obrigatorio && !v) erros[c.nome] = "Preencha este campo.";
    else if (v && c.tipo === "select" && !c.opcoes?.includes(v)) erros[c.nome] = "Escolha uma das opções.";
    else if (v && c.tipo === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) erros[c.nome] = "Data inválida.";
    else if (v.length > c.max && c.tipo !== "date") erros[c.nome] = `Use até ${c.max} caracteres.`;
    dados[c.nome] = v;
  }

  // arquivos: cada tipo de documento precisa de um arquivo (exceto os opcionais)
  const arquivosEnviados: { tipo: string; arquivo: File }[] = [];
  for (const d of DOCUMENTOS_CONTRATACAO) {
    const f = fd.get(`doc_${d.tipo}`);
    if (!(f instanceof File) || f.size === 0) {
      if (d.obrigatorio) erros[`doc_${d.tipo}`] = "Envie este documento.";
      continue;
    }
    if (f.size > TAMANHO_MAX_ARQUIVO) erros[`doc_${d.tipo}`] = "Arquivo acima de 8 MB.";
    else if (!(TIPOS_ARQUIVO_ACEITOS as readonly string[]).includes(f.type)) erros[`doc_${d.tipo}`] = "Envie foto (JPG, PNG ou WEBP) ou PDF.";
    else arquivosEnviados.push({ tipo: d.tipo, arquivo: f });
  }
  if (Object.keys(erros).length) return { erro: "Confira os campos destacados.", erros };

  const arquivos: ArquivoContratacao[] = [];
  for (const { tipo, arquivo } of arquivosEnviados) {
    const caminho = `${linha.id}/${tipo}-${randomUUID()}.${EXTENSAO[arquivo.type]}`;
    const { error } = await admin.storage.from("contratacoes").upload(caminho, Buffer.from(await arquivo.arrayBuffer()), { contentType: arquivo.type });
    if (error) return { erro: "Não consegui enviar um dos arquivos. Tente de novo." };
    arquivos.push({ tipo, caminho, nome: arquivo.name, tamanho: arquivo.size, enviado_em: new Date().toISOString() });
  }

  const { error: erroUpdate } = await admin
    .from("rh_contratacoes")
    .update({ dados, arquivos, status: "enviada", enviada_em: new Date().toISOString() })
    .eq("id", linha.id)
    .eq("status", "aberta");
  if (erroUpdate) return { erro: "Não consegui salvar o formulário. Tente de novo." };

  return { enviado: true };
}
