// Rótulos dos enums de RH. Módulo puro (sem acesso a banco) para poder ser usado em componentes client.
import type { Enums } from "@/lib/tipos";

export type StatusFuncionario = Enums["employee_status"];
export type TipoContrato = Enums["contract_type"];

export const STATUS_LABEL: Record<StatusFuncionario, string> = {
  ativo: "Ativo",
  afastado: "Afastado",
  ferias: "Férias",
  desligado: "Desligado",
};

export const CONTRATO_LABEL: Record<TipoContrato, string> = {
  clt: "CLT",
  pj: "PJ",
  estagio: "Estágio",
  temporario: "Temporário",
  aprendiz: "Jovem aprendiz",
};

export type CategoriaDocumento = Enums["document_category"];
export type TipoAso = Enums["aso_type"];

export const CATEGORIA_DOC_LABEL: Record<CategoriaDocumento, string> = {
  documento_pessoal: "Documento pessoal",
  contrato: "Contrato",
  aso: "ASO",
  ferias: "Férias",
  advertencia: "Advertência",
  comprovante: "Comprovante",
  folha: "Folha",
  atestado: "Atestado",
  rescisao: "Rescisão",
  outros: "Outros",
};

export const ASSINATURA_LABEL = { aguardando: "Aguardando assinatura", assinado: "Assinado" } as const;

export const ESCOLARIDADES = ["Ensino Fundamental Incompleto", "Ensino Fundamental Completo", "Ensino Médio Incompleto", "Ensino Médio Completo", "Ensino Superior Incompleto", "Ensino Superior Completo", "Pós-graduação"];
export const ESTADOS_CIVIS = ["Solteiro", "Casado", "União estável", "Divorciado", "Separado", "Viúvo"];
export const RACAS_CORES = ["Branca", "Preta", "Parda", "Amarela", "Indígena", "Não informada"];

export const ASO_TIPO_LABEL: Record<TipoAso, string> = {
  admissional: "Admissional",
  periodico: "Periódico",
  retorno: "Retorno ao trabalho",
  mudanca_funcao: "Mudança de função",
  demissional: "Demissional",
};

export type StatusFolha = Enums["payroll_status"];

export const FOLHA_STATUS_LABEL: Record<StatusFolha, string> = {
  rascunho: "Em elaboração",
  fechada: "Fechada",
  paga: "Paga",
};
