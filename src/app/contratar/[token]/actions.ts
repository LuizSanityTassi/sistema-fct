"use server";

import { randomUUID } from "node:crypto";
import { receberArquivo } from "@/lib/arquivos/receber";
import { erroDoArquivo } from "@/lib/arquivos/regras";
import { mensagemDoErro } from "@/lib/data/consulta";
import { ARQUIVO_CONTRATACAO, CAMPOS_CONTRATACAO, DOCUMENTOS_CONTRATACAO, type ArquivoContratacao } from "@/lib/rh/contratacao";
import { createAdminClient } from "@/lib/supabase/admin";
import { ehData } from "@/lib/validacao/datas";

export type EstadoEnvio = { erro?: string; erros?: Record<string, string>; enviado?: boolean };

const EXTENSAO: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const BUCKET = "contratacoes";

function texto(fd: FormData, nome: string) {
  const v = fd.get(nome);
  return typeof v === "string" ? v.trim() : "";
}

/** Recebe o formulário do link: valida, envia os documentos ao armazenamento privado e marca como enviada. */
export async function enviarContratacao(token: string, _anterior: EstadoEnvio, fd: FormData): Promise<EstadoEnvio> {
  const admin = createAdminClient();
  if (!admin) return { erro: "O servidor não está configurado para receber o formulário. Avise o RH." };

  const { data: linha, error: erroLeitura } = await admin.from("rh_contratacoes").select("id, status, expira_em").eq("token", token).maybeSingle();
  if (erroLeitura) {
    console.error("[contratar] conferir o link:", mensagemDoErro(erroLeitura));
    return { erro: "Não conseguimos conferir o link agora. Espere um pouco e toque em Enviar de novo." };
  }
  if (!linha || linha.status !== "aberta" || new Date(linha.expira_em) < new Date()) {
    return { erro: "Este link não está mais disponível. Peça um novo link ao RH." };
  }

  const erros: Record<string, string> = {};
  const dados: Record<string, string> = {};
  for (const c of CAMPOS_CONTRATACAO) {
    let v = texto(fd, c.nome);
    // regra: tudo em caixa alta (campos de escolha e data têm valor fixo, não entram)
    if (c.tipo !== "select" && c.tipo !== "date") v = v.toUpperCase();
    if (c.obrigatorio && !v) erros[c.nome] = "Preencha este campo.";
    else if (v && c.tipo === "select" && !c.opcoes?.includes(v)) erros[c.nome] = "Escolha uma das opções.";
    else if (v && c.tipo === "date" && !ehData(v)) erros[c.nome] = "Data inválida.";
    else if (v.length > c.max && c.tipo !== "date") erros[c.nome] = `Use até ${c.max} caracteres.`;
    dados[c.nome] = v;
  }

  // arquivos: cada tipo de documento precisa de um arquivo (exceto os opcionais)
  const recebidos = await Promise.all(DOCUMENTOS_CONTRATACAO.map(async (d) => ({ ...d, ...(await receberArquivo(fd, `doc_${d.tipo}`, token)) })));
  for (const { tipo, obrigatorio, arquivo, erro } of recebidos) {
    const problema = erro ?? (arquivo ? erroDoArquivo(arquivo, ARQUIVO_CONTRATACAO) : obrigatorio ? "Envie este documento." : null);
    if (problema) erros[`doc_${tipo}`] = problema;
  }
  if (Object.keys(erros).length) return { erro: "Confira os campos destacados.", erros };

  const arquivos: ArquivoContratacao[] = [];
  // documento pessoal sem registro não pode ficar guardado: ninguém o veria nem apagaria
  const desfazer = async () => {
    if (!arquivos.length) return;
    const { error } = await admin.storage.from(BUCKET).remove(arquivos.map((a) => a.caminho));
    if (error) console.error("[contratar] apagar os arquivos do envio que falhou:", mensagemDoErro(error));
  };
  for (const { tipo, arquivo } of recebidos) {
    if (!arquivo) continue;
    const caminho = `${linha.id}/${tipo}-${randomUUID()}.${EXTENSAO[arquivo.type] ?? arquivo.name.split(".").pop()}`;
    const { error } = await admin.storage.from(BUCKET).upload(caminho, await arquivo.arrayBuffer(), { contentType: arquivo.type });
    if (error) {
      console.error("[contratar] guardar o arquivo:", mensagemDoErro(error));
      await desfazer();
      return { erro: "Não conseguimos guardar um dos arquivos. Espere um pouco e toque em Enviar de novo." };
    }
    arquivos.push({ tipo, caminho, nome: arquivo.name, tamanho: arquivo.size, enviado_em: new Date().toISOString() });
  }

  const { data: gravado, error: erroGravacao } = await admin
    .from("rh_contratacoes")
    .update({ dados, arquivos, status: "enviada", enviada_em: new Date().toISOString() })
    .eq("id", linha.id)
    .eq("status", "aberta")
    .select("id");
  if (erroGravacao) {
    console.error("[contratar] gravar o envio:", mensagemDoErro(erroGravacao));
    // sem código não houve resposta do banco, e o envio pode ter entrado: apagar os arquivos deixaria o RH sem os documentos
    if (!erroGravacao.code) return { erro: "Não conseguimos confirmar o envio. Espere um pouco e abra o link de novo: se aparecer que já foi enviado, está tudo certo." };
    await desfazer();
    return { erro: "Não conseguimos gravar o formulário. Espere um pouco e toque em Enviar de novo." };
  }
  if (!gravado.length) {
    await desfazer();
    return { erro: "Este link foi cancelado ou já recebeu um envio. Fale com o RH." };
  }
  await Promise.all(recebidos.map((r) => r.descartar()));
  return { enviado: true };
}
