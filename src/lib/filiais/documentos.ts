// Alvarás e licenças das filiais (tabela filial_documentos, migração 0199).
// O "andamento" é o que o controle informa; a situação que aparece na tela junta o andamento com a data de vencimento.
import type { Tom } from "@/lib/tons";

export const TIPOS_DOCUMENTO = ["alvara_sanitario", "alvara_funcionamento", "crf", "bombeiros", "afe"] as const;
export type TipoDocumentoFilial = (typeof TIPOS_DOCUMENTO)[number];

export const ROTULO_DOCUMENTO: Record<TipoDocumentoFilial, string> = {
  alvara_sanitario: "Alvará Sanitário",
  alvara_funcionamento: "Alvará de Funcionamento",
  crf: "CRF",
  bombeiros: "Bombeiros",
  afe: "AFE",
};

export const ROTULO_CURTO_DOCUMENTO: Record<TipoDocumentoFilial, string> = {
  alvara_sanitario: "Sanitário",
  alvara_funcionamento: "Funcionamento",
  crf: "CRF",
  bombeiros: "Bombeiros",
  afe: "AFE",
};

/** Qual data o controle acompanha em cada documento (a planilha traz uma só por documento). */
export const DATA_PRINCIPAL: Record<TipoDocumentoFilial, "vencimento" | "emissao"> = {
  alvara_sanitario: "vencimento",
  alvara_funcionamento: "emissao",
  crf: "vencimento",
  bombeiros: "vencimento",
  afe: "emissao",
};

export const ANDAMENTOS = ["emitido", "em_andamento", "protocolado", "desatualizado", "sem_documento"] as const;
export type AndamentoDocumento = (typeof ANDAMENTOS)[number];

export const ROTULO_ANDAMENTO: Record<AndamentoDocumento, string> = {
  emitido: "Emitido / em dia",
  em_andamento: "Em andamento",
  protocolado: "Protocolado",
  desatualizado: "Desatualizado",
  sem_documento: "Sem documento",
};

/** Antecedência para avisar o vencimento (renovação de alvará costuma levar semanas). */
export const DIAS_AVISO = 60;

export type SituacaoDocumento = "em_dia" | "vencendo" | "vencido" | "em_andamento" | "protocolado" | "desatualizado" | "sem_documento" | "sem_cadastro";

export const ROTULO_SITUACAO: Record<SituacaoDocumento, string> = {
  em_dia: "Em dia",
  vencendo: "Vencendo",
  vencido: "Vencido",
  em_andamento: "Em andamento",
  protocolado: "Protocolado",
  desatualizado: "Desatualizado",
  sem_documento: "Sem documento",
  sem_cadastro: "Não cadastrado",
};

export const TOM_SITUACAO: Record<SituacaoDocumento, Tom> = {
  em_dia: "sucesso",
  vencendo: "atencao",
  vencido: "perigo",
  em_andamento: "info",
  protocolado: "destaque",
  desatualizado: "alerta",
  sem_documento: "perigo",
  sem_cadastro: "neutro",
};

const DIA = 86_400_000;

/** Soma dias a uma data "aaaa-mm-dd". */
export function somarDias(iso: string, dias: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + dias * DIA).toISOString().slice(0, 10);
}

/** Dias entre hoje e a data (negativo = já passou). */
export function diasAte(iso: string, hoje: string) {
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / DIA);
}

/**
 * Situação do documento: vencido / vencendo saem da data, mesmo que o controle diga "em andamento"
 * (o processo de renovação não impede o documento antigo de estar vencido).
 */
export function situacaoDocumento(d: { andamento: string; vencimento: string | null } | null | undefined, hoje: string): SituacaoDocumento {
  if (!d) return "sem_cadastro";
  if (d.andamento === "sem_documento") return "sem_documento";
  if (d.vencimento && d.vencimento < hoje) return "vencido";
  if (d.andamento === "desatualizado") return "desatualizado";
  if (d.vencimento && d.vencimento <= somarDias(hoje, DIAS_AVISO)) return "vencendo";
  if (d.andamento === "em_andamento") return "em_andamento";
  if (d.andamento === "protocolado") return "protocolado";
  return "em_dia";
}

/** Situações que pedem providência (entram no aviso e no filtro "com pendência"). */
export const SITUACOES_PENDENTES: SituacaoDocumento[] = ["vencido", "sem_documento", "desatualizado", "vencendo"];

export const ehTipoDocumento = (v: unknown): v is TipoDocumentoFilial => typeof v === "string" && (TIPOS_DOCUMENTO as readonly string[]).includes(v);
export const ehAndamento = (v: unknown): v is AndamentoDocumento => typeof v === "string" && (ANDAMENTOS as readonly string[]).includes(v);
