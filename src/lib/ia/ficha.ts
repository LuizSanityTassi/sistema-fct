// Ficha do funcionário que o assistente entrega. Segue a tela (/rh/funcionarios/[id]): RH e administrador leem tudo; os outros
// papéis que abrem a ficha leem só o que a visão geral mostra a eles, com o CPF mascarado e sem salário, documentos e endereço.
import type { FuncionarioDetalhe } from "@/lib/data/funcionarios";
import { CONTRATO_LABEL, STATUS_LABEL } from "@/lib/rh/rotulos";
import { mascararCpf } from "@/lib/validacao/cpf";

const r2 = (n: number) => Math.round(n * 100) / 100;

export const veFichaCompleta = (papel: string) => papel === "admin" || papel === "rh";

export const DESCRICAO_FICHA_COMPLETA =
  "Ficha completa de quem bate com a busca (até 5 pessoas): CPF, RG, PIS, nascimento, endereço, e-mail, telefone, cargo, departamento, filial, contrato, admissão, desligamento, filhos, dependentes, observações e histórico de salário. Fica registrado na auditoria.";
export const DESCRICAO_FICHA_RESUMIDA =
  "Dados de cadastro de quem bate com a busca (até 5 pessoas): cargo, departamento, filial, contrato, admissão, desligamento, nascimento, e-mail, telefone e observações. O CPF vem mascarado; salário, documentos e endereço são só do RH. Fica registrado na auditoria.";

type Salario = { salario: number | string; vigencia_inicio: string; vigencia_fim: string | null };

function visaoGeral(d: FuncionarioDetalhe) {
  return {
    nome: d.nome,
    matricula: d.matricula,
    cpf: mascararCpf(d.cpf),
    nascimento: d.data_nascimento,
    email: d.email,
    telefone: d.telefone,
    cargo: d.cargo,
    departamento: d.departamento?.nome ?? null,
    filial: d.unidade?.codigo ?? null,
    contrato: d.tipo_contrato ? CONTRATO_LABEL[d.tipo_contrato] : null,
    admissao: d.data_admissao,
    desligamento: d.data_desligamento,
    situacao: STATUS_LABEL[d.status],
    horas_mes: d.horas_mes,
    filhos: d.num_filhos,
    dependentes: d.num_dependentes,
    observacoes: d.observacoes,
  };
}

/** `salarios` só é lido na ficha completa. */
export function fichaParaIa(d: FuncionarioDetalhe, papel: string, salarios: readonly Salario[]) {
  const geral = visaoGeral(d);
  if (!veFichaCompleta(papel)) return geral;
  return {
    ...geral,
    cpf: d.cpf,
    pis: d.pis,
    mae: d.nome_mae,
    pai: d.nome_pai,
    endereco: [d.endereco, d.endereco_numero, d.bairro, d.cidade, d.uf, d.cep].filter(Boolean).join(", ") || null,
    celular: d.celular,
    escolaridade: d.escolaridade,
    estado_civil: d.estado_civil,
    rg: d.rg,
    raca_cor: d.raca_cor,
    titulo_eleitor: d.titulo_eleitor,
    cnh: d.cnh,
    cnh_vencimento: d.cnh_vencimento,
    reservista: d.reservista,
    horario_trabalho: d.horario_trabalho,
    periodo_experiencia: d.periodo_experiencia,
    adicionais: d.adicionais,
    salarios: salarios.map((s) => ({ salario: r2(Number(s.salario)), de: s.vigencia_inicio, ate: s.vigencia_fim })),
  };
}
