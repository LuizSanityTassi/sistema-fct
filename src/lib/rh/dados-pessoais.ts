// O que cada papel lê do cadastro do funcionário. Módulo puro.
import type { Tables } from "@/lib/supabase/types";

/** Colunas de employees que qualquer papel que enxerga a pessoa lê direto da tabela. */
export const COLUNAS_ABERTAS =
  "id, branch_id, department_id, nome, matricula, cargo, tipo_contrato, categoria, horas_mes, data_admissao, data_desligamento, status, ponto_branch_id, ponto_filial_id, gerente_employee_id, data_nascimento, email, telefone, num_filhos, num_dependentes, contribui_sindicato, optante_fgts, created_at, updated_at";

/**
 * Dados pessoais: fora da leitura direta da tabela (migração 0250). Saem só por rh_dados_pessoais, inteiros para administrador e RH;
 * para os outros papéis que abrem a ficha, vêm o CPF mascarado e as observações.
 */
export const COLUNAS_PESSOAIS = [
  "cpf", "observacoes", "pis", "nome_mae", "nome_pai", "endereco", "endereco_numero", "bairro", "cidade", "uf", "cep", "celular", "escolaridade", "estado_civil",
  "rg", "rg_emissao", "rg_emissor", "rg_uf", "raca_cor", "titulo_eleitor", "titulo_zona", "titulo_secao", "cnh", "cnh_emissao", "cnh_vencimento", "cnh_categoria",
  "reservista", "reservista_categoria", "horario_trabalho", "periodo_experiencia", "adicionais", "codigo_cracha",
] as const satisfies readonly (keyof Tables<"employees">)[];

export type DadosPessoais = Pick<Tables<"employees">, (typeof COLUNAS_PESSOAIS)[number]> & { cpf_mascarado: string | null };

export const SEM_DADOS_PESSOAIS = Object.fromEntries([...COLUNAS_PESSOAIS, "cpf_mascarado"].map((c) => [c, null])) as { [c in keyof DadosPessoais]: null };
