// Link de contratação: campos e documentos que a pessoa envia pelo link (sem login).
// Usado pela página pública (/contratar/[token]) e pela tela do RH (/rh/contratacoes).
import { randomBytes } from "node:crypto";

/** Quanto tempo o link fica valendo depois de criado. */
export const HORAS_VALIDADE_LINK = 72;

export const CAMPOS_CONTRATACAO = [
  { nome: "nome", rotulo: "Nome completo", max: 120, obrigatorio: true },
  { nome: "cpf", rotulo: "CPF", max: 14, obrigatorio: true },
  { nome: "data_nascimento", rotulo: "Data de nascimento", max: 10, obrigatorio: true, tipo: "date" },
  { nome: "email", rotulo: "E-mail", max: 120, obrigatorio: false, tipo: "email" },
  { nome: "telefone", rotulo: "Telefone", max: 30, obrigatorio: true },
  { nome: "cep", rotulo: "CEP", max: 10, obrigatorio: true },
  { nome: "endereco", rotulo: "Endereço", max: 150, obrigatorio: true },
  { nome: "endereco_numero", rotulo: "Número", max: 20, obrigatorio: true },
  { nome: "bairro", rotulo: "Bairro", max: 80, obrigatorio: true },
  { nome: "cidade", rotulo: "Cidade", max: 80, obrigatorio: true },
  { nome: "uf", rotulo: "UF", max: 2, obrigatorio: true },
  { nome: "pis", rotulo: "PIS", max: 20, obrigatorio: false },
] as const;

export type NomeCampoContratacao = (typeof CAMPOS_CONTRATACAO)[number]["nome"];

/** Documentos que a pessoa envia (foto ou PDF). */
export const DOCUMENTOS_CONTRATACAO = [
  { tipo: "rg_cpf", rotulo: "RG e CPF ou CNH", obrigatorio: true },
  { tipo: "comprovante_residencia", rotulo: "Comprovante de residência atualizado", obrigatorio: true },
  { tipo: "carteira_trabalho", rotulo: "Carteira de Trabalho", obrigatorio: true },
  { tipo: "pis", rotulo: "PIS", obrigatorio: true },
  { tipo: "titulo_eleitor", rotulo: "Título de eleitor", obrigatorio: true },
  { tipo: "reservista", rotulo: "Certificado de reservista", obrigatorio: false },
  { tipo: "foto", rotulo: "Foto recente com fundo claro (para o crachá)", obrigatorio: true },
] as const;

export type TipoDocumentoContratacao = (typeof DOCUMENTOS_CONTRATACAO)[number]["tipo"];

export const TIPOS_ARQUIVO_ACEITOS = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const TAMANHO_MAX_ARQUIVO = 8 * 1024 * 1024;

export type ArquivoContratacao = { tipo: string; caminho: string; nome: string; tamanho: number; enviado_em: string };

/** Token difícil de adivinhar, para o link. */
export function novoTokenContratacao() {
  return randomBytes(24).toString("base64url");
}

export function linkContratacao(token: string) {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://portal.farmaciafct.com.br";
  return `${base.replace(/\/$/, "")}/contratar/${token}`;
}

export function expiraEm(criadoEm: Date) {
  return new Date(criadoEm.getTime() + HORAS_VALIDADE_LINK * 3600 * 1000);
}
