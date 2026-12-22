import { describe, expect, it } from "vitest";
import type { FuncionarioDetalhe } from "@/lib/data/funcionarios";
import { fichaParaIa } from "@/lib/ia/ficha";
import type { AppRole } from "@/lib/roles";

const SEGREDOS = {
  cpf: "52998224725", pis: "PIS-SECRETO", nome_mae: "MAE-SECRETA", nome_pai: "PAI-SECRETO", endereco: "RUA-SECRETA", endereco_numero: "1", bairro: "Centro", cidade: "Cidade", uf: "SC", cep: "00000-000",
  celular: "CELULAR-SECRETO", escolaridade: "ESCOLARIDADE-SECRETA", estado_civil: "CIVIL-SECRETO", rg: "RG-SECRETO", raca_cor: "RACA-SECRETA", titulo_eleitor: "TITULO-SECRETO", cnh: "CNH-SECRETA", cnh_vencimento: "2030-01-01",
  reservista: "RESERVISTA-SECRETA", horario_trabalho: "HORARIO-SECRETO", periodo_experiencia: "EXPERIENCIA-SECRETA", adicionais: "ADICIONAIS-SECRETOS",
};
const pessoa = {
  ...SEGREDOS, cpf_mascarado: "***.***.**7-25", nome: "Pessoa Fictícia", matricula: "123", data_nascimento: "1990-01-01", email: "pessoa@exemplo.test", telefone: "0000", cargo: "Atendente", departamento: { nome: "Loja" }, unidade: { codigo: "T01" },
  tipo_contrato: "clt", data_admissao: "2020-01-01", data_desligamento: null, status: "ativo", horas_mes: 220, num_filhos: 0, num_dependentes: 0, observacoes: null,
} as unknown as FuncionarioDetalhe;
const salarios = [{ salario: 1999.999, vigencia_inicio: "2026-01-01", vigencia_fim: null }];

describe("ficha do funcionário no assistente", () => {
  it.each<AppRole>(["coordenador", "gerente", "diretor_compras", "financeiro", "usuario"])("%s recebe só o que a visão geral da tela mostra", (papel) => {
    const texto = JSON.stringify(fichaParaIa(pessoa, papel, salarios));
    expect(texto).not.toMatch(/SECRET/);
    expect(texto).not.toContain(SEGREDOS.cpf);
    expect(texto).not.toMatch(/salari|pis|raca|endereco|"rg"|cnh/);
    expect(fichaParaIa(pessoa, papel, salarios)).toMatchObject({ nome: "Pessoa Fictícia", cpf: "***.***.**7-25", cargo: "Atendente", filial: "T01" });
  });

  it.each<AppRole>(["admin", "rh"])("%s recebe a ficha inteira", (papel) => {
    expect(fichaParaIa(pessoa, papel, salarios)).toMatchObject({ cpf: SEGREDOS.cpf, rg: "RG-SECRETO", endereco: "RUA-SECRETA, 1, Centro, Cidade, SC, 00000-000", salarios: [{ salario: 2000, de: "2026-01-01", ate: null }] });
  });
});
