import { beforeEach, describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { cancelarContratacao } from "@/app/(app)/rh/contratacoes/actions";
import { alterarStatusFolha, gerarFolha, salvarRegistroFolha } from "@/app/(app)/rh/folha/actions";
import { cancelarFeriasAgendadas } from "@/app/(app)/rh/funcionarios/actions";
import { hojeBrasil, somarDias } from "@/lib/validacao/datas";
import type { Linha, Opcoes } from "../apoio/supabase-falso";
import { entrar, formulario, FUNC } from "./rh-apoio";

const ITEM = "00000000-0000-4000-8000-0000000000c1";
const MES = "2026-11";

function comBanco(tabelas: Record<string, Linha[]>, opcoes: Omit<Opcoes, "tabelas" | "rpc"> = {}) {
  const p = entrar({ papel: "admin", tabelas, ...opcoes });
  t.banco = p.banco;
  return { ...p, tabelas };
}
const pessoas = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${String(i).padStart(5, "0")}`, status: "ativo", horas_mes: 220, num_dependentes: 0, tipo_contrato: "clt" }));
const salarios = (lista: { id: string }[]) => lista.map((p) => ({ employee_id: p.id, salario: 2000 }));

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("gerar a folha do mês", () => {
  const gerar = () => gerarFolha(formulario({ competencia: MES }));

  it("cria um registro para cada pessoa, mesmo passando de mil, e diz quem ficou de fora", async () => {
    const lista = pessoas(1203);
    const b = comBanco({ employees: lista, employee_current_salary: salarios(lista.slice(3)), payroll_records: [] });
    expect(await gerar()).toEqual({ ok: "Folha gerada para 1200 funcionários. 3 funcionários ficaram de fora por não ter salário cadastrado." });
    expect(new Set(b.tabelas.payroll_records.map((r) => r.employee_id)).size).toBe(1200);
  });

  it("não repete quem já tem registro no mês", async () => {
    const lista = pessoas(2);
    const b = comBanco({ employees: lista, employee_current_salary: salarios(lista), payroll_records: [{ id: "r1", employee_id: "p00000", competencia: MES, status: "fechada" }] });
    expect(await gerar()).toEqual({ ok: "Folha gerada para 1 funcionário." });
    expect(await gerar()).toEqual({ ok: "Nenhum registro novo." });
    expect(b.tabelas.payroll_records.map((r) => r.status)).toEqual(["fechada", "rascunho"]);
  });

  it.each(["employees", "payroll_records", "employee_current_salary"])("com a leitura de %s fora do ar, não gera nada e avisa", async (tabela) => {
    const lista = pessoas(2);
    const b = comBanco({ employees: lista, employee_current_salary: salarios(lista), payroll_records: [] }, { falhar: (c) => (c.tabela === tabela && c.operacao === "ler" ? "tempo esgotado" : undefined) });
    expect(await gerar()).toEqual({ erro: "Não foi possível ler os funcionários e os salários agora. Nenhum registro foi criado. Tente de novo." });
    expect(b.gravacoes).toEqual([]);
  });

  it("se o banco parar no meio, conta o que ficou pronto", async () => {
    const lista = pessoas(450);
    let lotes = 0;
    const b = comBanco({ employees: lista, employee_current_salary: salarios(lista), payroll_records: [] }, { falhar: (c) => (c.tabela === "payroll_records" && c.operacao === "gravar" && ++lotes === 3 ? "tempo esgotado" : undefined) });
    expect(await gerar()).toEqual({ erro: "A folha ficou pela metade: 400 de 450 registros foram criados. Gere de novo para completar." });
    expect(b.gravacoes.find((g) => g.tabela === "audit_logs")?.valores[0].valor_novo).toMatchObject({ registros: 400 });
    expect(await gerar()).toEqual({ ok: "Folha gerada para 50 funcionários." });
  });

  it("sem o mês, pede o mês", async () => {
    comBanco({});
    expect(await gerarFolha(formulario({ competencia: "novembro" }))).toEqual({ erro: "Escolha o mês da folha." });
  });
});

describe("fechar, pagar e reabrir a folha", () => {
  const registro = (status: string) => [{ id: ITEM, employee_id: FUNC, competencia: MES, status }];
  const mudar = (status: string) => alterarStatusFolha(formulario({ competencia: MES, status }));

  it.each([
    ["fechada", "rascunho", "Competência fechada."],
    ["paga", "fechada", "Competência marcada como paga."],
    ["rascunho", "paga", "Competência reaberta."],
  ])("para %s: confirma o que fez", async (para, de, frase) => {
    const b = comBanco({ payroll_records: registro(de) });
    expect(await mudar(para)).toEqual({ ok: frase });
    expect(b.tabelas.payroll_records[0].status).toBe(para);
  });

  it("não diz que fechou quando não havia o que fechar", async () => {
    const b = comBanco({ payroll_records: registro("paga") });
    expect(await mudar("fechada")).toEqual({ erro: "Nenhum registro em elaboração para fechar. Atualize a página e confira." });
    expect(b.gravacoes.filter((g) => g.tabela === "audit_logs")).toEqual([]);
  });

  it("com o banco fora do ar, avisa que nada mudou", async () => {
    comBanco({ payroll_records: registro("rascunho") }, { falhar: (c) => (c.operacao === "alterar" ? "tempo esgotado" : undefined) });
    expect(await mudar("fechada")).toEqual({ erro: "Não foi possível mudar a situação da folha. Nada foi alterado. Tente de novo." });
  });
});

describe("editar um registro da folha", () => {
  const registro = (status = "rascunho") => ({ id: ITEM, employee_id: FUNC, competencia: MES, status, salario_base: 2000, employees: { horas_mes: 220, num_dependentes: 0, tipo_contrato: "clt" } });
  const salvar = () => salvarRegistroFolha(ITEM, {}, formulario({ adicionais: "100,00" }));

  it("falha na leitura não vira 'registro não encontrado'", async () => {
    comBanco({ payroll_records: [registro()] }, { falhar: (c) => (c.tabela === "payroll_records" ? "tempo esgotado" : undefined) });
    expect((await salvar()).erro).toMatch(/^Não foi possível abrir o registro/);
  });

  it("competência fechada enquanto a tela estava aberta não muda", async () => {
    const tabelas = { payroll_records: [registro()] as Linha[] };
    // fecha entre a leitura e a gravação
    comBanco(tabelas, { falhar: (c) => void (c.operacao === "alterar" && (tabelas.payroll_records[0].status = "fechada")) });
    expect(await salvar()).toEqual({ erro: "Competência fechada. Reabra a competência para editar." });
    expect(tabelas.payroll_records[0]).not.toHaveProperty("adicionais");
  });
});

describe("cancelar o link de contratação", () => {
  const cancelar = () => cancelarContratacao(formulario({ id: ITEM }));
  it("cancela o que está aberto", async () => {
    const b = comBanco({ rh_contratacoes: [{ id: ITEM, status: "aberta" }] });
    expect(await cancelar()).toEqual({ ok: "Link cancelado." });
    expect(b.tabelas.rh_contratacoes[0].status).toBe("cancelada");
  });
  it("não mexe no que a pessoa já enviou", async () => {
    const b = comBanco({ rh_contratacoes: [{ id: ITEM, status: "enviada" }] });
    expect(await cancelar()).toEqual({ erro: "Este link já foi usado ou cancelado. Atualize a página." });
    expect(b.tabelas.rh_contratacoes[0].status).toBe("enviada");
  });
  it("falhou, avisa que o link continua valendo", async () => {
    comBanco({ rh_contratacoes: [{ id: ITEM, status: "aberta" }] }, { falhar: (c) => (c.operacao === "alterar" ? "tempo esgotado" : undefined) });
    expect(await cancelar()).toEqual({ erro: "Não foi possível cancelar. O link continua valendo; tente de novo." });
  });
});

describe("cancelar férias agendadas", () => {
  const ferias = (inicio: string) => ({ ponto_ausencias: [{ id: ITEM, employee_id: FUNC, tipo: "ferias", inicio, fim: somarDias(inicio, 10) }] });
  const cancelar = () => cancelarFeriasAgendadas(formulario({ ausencia_id: ITEM, employee_id: FUNC }));
  it("cancela as que ainda não começaram", async () => {
    const b = comBanco(ferias(somarDias(hojeBrasil(), 5)));
    expect(await cancelar()).toEqual({ ok: "Férias canceladas." });
    expect(b.tabelas.ponto_ausencias).toEqual([]);
  });
  it("as que já começaram ficam, e a pessoa é avisada", async () => {
    const b = comBanco(ferias(hojeBrasil()));
    expect(await cancelar()).toEqual({ erro: "Estas férias já começaram ou já foram canceladas. Atualize a página." });
    expect(b.tabelas.ponto_ausencias).toHaveLength(1);
  });
  it("falhou, avisa que continuam agendadas", async () => {
    comBanco(ferias(somarDias(hojeBrasil(), 5)), { falhar: (c) => (c.operacao === "excluir" ? "tempo esgotado" : undefined) });
    expect(await cancelar()).toEqual({ erro: "Não foi possível cancelar as férias. Elas continuam agendadas; tente de novo." });
  });
});
