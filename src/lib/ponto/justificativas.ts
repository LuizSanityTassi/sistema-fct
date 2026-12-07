// Justificativa de ponto (falta, atraso, saída antecipada) enviada pelo próprio colaborador ou pelo gestor.
// O gestor decide: abonar (vira ausência e o dia não conta débito), aceitar sem abonar (fica registrada,
// o débito continua) ou recusar.

export const MOTIVOS_JUSTIFICATIVA = ["atestado_medico", "declaracao_comparecimento", "licenca", "transporte", "pessoal", "outro"] as const;
export type MotivoJustificativa = (typeof MOTIVOS_JUSTIFICATIVA)[number];

export const MOTIVO_JUSTIFICATIVA_LABEL: Record<MotivoJustificativa, string> = {
  atestado_medico: "Atestado médico",
  declaracao_comparecimento: "Declaração de comparecimento (consulta, exame, audiência)",
  licenca: "Licença (casamento, falecimento, doação de sangue…)",
  transporte: "Problema com transporte",
  pessoal: "Problema pessoal / familiar",
  outro: "Outro",
};

/** Motivos em que o comprovante costuma existir (o formulário lembra de anexar). */
export const MOTIVOS_COM_COMPROVANTE: readonly MotivoJustificativa[] = ["atestado_medico", "declaracao_comparecimento", "licenca"];

/** Tipo de ausência lançado ao abonar (igual ao banco: ponto_decidir_justificativa). */
export function ausenciaDoMotivo(m: string) {
  return m === "atestado_medico" ? "atestado" : m === "licenca" ? "licenca" : "abono";
}

export const EFEITO_LABEL: Record<"abonar" | "registrar", string> = {
  abonar: "Abonado",
  registrar: "Aceito sem abonar",
};

/** Ocorrências do dia que fazem sentido justificar. */
export const OCORRENCIAS_JUSTIFICAVEIS = ["falta", "atraso", "saida_antecipada", "impar"] as const;

/** Maior período de uma justificativa (o banco trava em 31 dias). */
export const DIAS_MAX_JUSTIFICATIVA = 31;
