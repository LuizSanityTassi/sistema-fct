import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import type { AppRole } from "@/lib/roles";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));

// Cada leitura devolve uma pessoa: aqui interessa o que a consulta entrega e o que fica na auditoria.
const PESSOA = "Pessoa Fictícia";
vi.mock("@/lib/data/aso", () => ({
  carregarAso: async () => ({ resumo: { vencido: 1 }, total: 1, pagina: 1, paginas: 1, itens: [{ situacao: "vencido", funcionario: { nome: PESSOA, branches: { codigo: "T01" } }, exame: null }] }),
}));
vi.mock("@/lib/data/documentos", () => ({
  listarDocumentos: async () => ({ total: 1, pagina: 1, paginas: 1, itens: [{ employees: { nome: PESSOA, branches: { codigo: "T01" } }, categoria: "rg", nome: "rg.pdf", data_documento: null, assinatura: null }] }),
}));
vi.mock("@/lib/data/folha", () => ({
  resumoFolha: async () => ({ total: 1, rascunho: 1, fechada: 0, paga: 0, bruto: 10, inss: 0, irrf: 0, outrosDescontos: 0, liquido: 10, fgts: 0 }),
  contarSemRegistro: async () => 0,
  listarFolha: async () => ({ total: 1, pagina: 1, paginas: 1, itens: [{ employees: { nome: PESSOA, matricula: "9", branches: { codigo: "T01" } }, status: "paga", salario_base: 1 }] }),
}));
vi.mock("@/lib/data/lancamentos-folha", () => ({
  carregarCompetencia: async () => ({
    eventos: [{ id: "e1", nome: "Horas extras 50%" }],
    filiais: [{ id: "loja-1", codigo: "T01" }],
    funcionarios: [{ id: "f1", nome: PESSOA, matricula: "9", cargo: "Atendente", branchPlanilha: "loja-1" }],
    valores: new Map([["f1", { e1: 2 }]]),
    observacoes: new Map(),
  }),
}));
vi.mock("@/lib/data/ponto", () => ({
  listarEquipe: async () => [{ id: "f1", nome: PESSOA, filialCodigo: "T01" }],
  listarAusencias: async () => [{ employee_id: "f1", tipo: "atestado", inicio: "2026-11-01", fim: "2026-11-02", observacao: null }],
}));
vi.mock("@/lib/data/ponto-relatorios", () => ({
  montarRelatorioPonto: async () => ({ titulo: "Horas", funcionarios: 1, relatorios: [{ titulo: "Horas", colunas: [], linhas: [{ nome: PESSOA }] }] }),
}));

const { ferramentasDe } = await import("@/lib/ia/ferramentas");

const SEGREDOS = {
  cpf: "52998224725", pis: "PIS-SECRETO", nome_mae: "MAE-SECRETA", nome_pai: "PAI-SECRETO", endereco: "RUA-SECRETA", celular: "CELULAR-SECRETO", escolaridade: "ESCOLARIDADE-SECRETA", estado_civil: "CIVIL-SECRETO",
  rg: "RG-SECRETO", raca_cor: "RACA-SECRETA", titulo_eleitor: "TITULO-SECRETO", cnh: "CNH-SECRETA", reservista: "RESERVISTA-SECRETA",
};
const FICHA = "00000000-0000-4000-8000-0000000000f1";
const funcionario = {
  ...SEGREDOS, id: FICHA, nome: PESSOA, matricula: "9", cargo: "Atendente", branch_id: "loja-1", unidade: { id: "loja-1", codigo: "T01", nome: "Loja de teste" }, status: "ativo", tipo_contrato: "clt",
  data_admissao: "2026-11-10", data_desligamento: null, data_nascimento: "1990-01-01",
};
let falso: ReturnType<typeof supabaseFalso>;
let quemPede: AppRole = "admin";
/** O que o banco entrega em rh_dados_pessoais: tudo para administrador e RH; para os outros, o CPF mascarado. */
const dadosPessoais = () => ({ observacoes: null, cpf_mascarado: "***.***.**7-25", ...(quemPede === "admin" || quemPede === "rh" ? funcionario : {}) });
const usar = (o: Opcoes = {}) => {
  banco.atual = falso = supabaseFalso({
    ...o,
    rpc: { rh_dados_pessoais: dadosPessoais, ...o.rpc },
    tabelas: {
      audit_logs: [],
      branches: [{ id: "loja-1", codigo: "T01", nome: "Loja de teste", regional: null, ativo: true }],
      employees: [funcionario],
      employee_salaries: [{ employee_id: FICHA, salario: 1999, vigencia_inicio: "2026-01-01", vigencia_fim: null }],
      ...o.tabelas,
    },
  });
};
const sessao = (papel: AppRole): Sessao => ({
  id: "00000000-0000-4000-8000-000000000001", email: "pessoa@teste.local", nome: "Quem pergunta", papel, cargo: papel, adminSistema: false, equipeManutencao: false, branchId: null, regional: null, telasExtras: [], bloqueios: [],
});
const consultar = (nome: string, entrada: Linha, papel: AppRole = "admin") => {
  quemPede = papel;
  return ferramentasDe(sessao(papel)).find((f) => f.nome === nome)!.rodar(entrada);
};
const anotado = () => falso.gravacoes.filter((g) => g.tabela === "audit_logs").flatMap((g) => g.valores);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  usar();
});

describe("ficha do funcionário pelo assistente", () => {
  it("coordenador recebe só o que a tela mostra a ele, e a consulta não promete mais que isso", async () => {
    const texto = await consultar("ficha_funcionario", { busca: "pessoa" }, "coordenador");
    expect(texto).toContain(PESSOA);
    for (const segredo of Object.values(SEGREDOS)) expect(texto).not.toContain(segredo);
    expect(texto).not.toMatch(/1999|salarios/);
    const descricoes = ferramentasDe(sessao("coordenador")).filter((f) => ["ficha_funcionario", "funcionarios"].includes(f.nome)).map((f) => f.descricao);
    expect(descricoes).toHaveLength(2);
    for (const d of descricoes) expect(d).not.toMatch(/CPF, |salário ficam/);
  });

  it("RH recebe a ficha completa", async () => {
    const texto = await consultar("ficha_funcionario", { busca: "pessoa" }, "rh");
    expect(texto).toContain(SEGREDOS.cpf);
    expect(texto).toContain("1999");
  });
});

/** Consultas que trazem gente, com um pedido de cada. */
const COM_PESSOA: [string, Linha][] = [
  ["aso", { situacao: "vencido" }],
  ["ausencias", { de: "2026-11-01", ate: "2026-11-30" }],
  ["documentos_funcionarios", { busca: "pessoa" }],
  ["ficha_funcionario", { busca: "pessoa" }],
  ["folha_lancamentos", { mes: "2026-11", busca: "pessoa" }],
  ["folha_pagamento", { mes: "2026-11", filial: "T01" }],
  ["funcionarios", { filial: "T01" }],
  ["ponto_relatorio", { relatorio: "horas", mes: "2026-11" }],
  ["relatorio_pronto", { id: "movimentacao-do-mes", mes: "2026-11" }],
];

describe("dado de pessoa pedido ao assistente", () => {
  it.each(COM_PESSOA)("%s fica na auditoria: quem pediu, os filtros e quantas pessoas", async (nome, entrada) => {
    expect(await consultar(nome, entrada)).toContain(PESSOA);
    expect(anotado()).toHaveLength(1);
    expect(anotado()[0]).toMatchObject({ user_id: sessao("admin").id, entidade: "ia_consulta", valor_novo: { consulta: nome, ...entrada, quantidade: 1 } });
    expect(JSON.stringify(anotado())).not.toContain(PESSOA);
  });

  it.each(COM_PESSOA)("%s não entrega nada se o registro falhar", async (nome, entrada) => {
    usar({ falhar: (c) => (c.tabela === "audit_logs" ? "canceling statement due to statement timeout" : undefined) });
    await expect(consultar(nome, entrada)).rejects.toThrow(/não foram entregues/);
  });

  it("a ficha aberta guarda de quem foi, e o código interno não vai para a IA", async () => {
    const texto = await consultar("ficha_funcionario", { busca: "pessoa" });
    expect(anotado()[0].valor_novo).toMatchObject({ funcionarios: [FICHA] });
    expect(texto).not.toContain(FICHA);
  });

  it.each<[string, Linha]>([
    ["folha_lancamentos", { mes: "2026-11" }],
    ["folha_pagamento", { mes: "2026-11" }],
    ["relatorio_pronto", { id: "funcionarios-por-loja" }],
    ["listar_filiais", {}],
  ])("%s só com totais não enche a auditoria", async (nome, entrada) => {
    expect(await consultar(nome, entrada)).not.toContain(PESSOA);
    expect(anotado()).toEqual([]);
  });

  it("toda consulta do assistente está de um lado ou do outro", () => {
    const semPessoa = ["caixa_contabil", "caixa_contabil_lojas", "central_pendencias", "dre", "listar_filiais", "materiais_gestao", "situacao_filiais", "vendas_por_filial", "vendas_por_horario", "vendas_por_periodo"];
    expect(ferramentasDe(sessao("admin")).map((f) => f.nome).sort()).toEqual([...COM_PESSOA.map(([n]) => n), ...semPessoa].sort());
  });
});
