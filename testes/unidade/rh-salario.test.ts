import { beforeEach, describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`foi para ${url}`);
  },
}));

import { salvarFuncionario } from "@/app/(app)/rh/funcionarios/actions";
import { hojeBrasil } from "@/lib/validacao/datas";
import type { Linha, Opcoes } from "../apoio/supabase-falso";
import { entrar, formulario, FUNC, LOJA } from "./rh-apoio";

const ANTES = { id: "antigo", employee_id: FUNC, salario: 2000, vigencia_inicio: "2025-01-01", vigencia_fim: null as string | null, origem: "Cadastro" };

type Cenario = Pick<Opcoes, "falhar" | "escondida"> & { funcao?: () => unknown; salario?: Linha | null };
function comBanco(migracao: boolean, { funcao, salario = ANTES, ...opcoes }: Cenario = {}) {
  const tabelas: Record<string, Linha[]> = {
    employees: [{ id: FUNC, branch_id: LOJA, nome: "Pessoa de teste", status: "ativo" }],
    employee_salaries: salario ? [{ ...salario }] : [],
    employee_current_salary: salario ? [{ ...salario }] : [],
  };
  const p = entrar({ papel: "rh", tabelas, ...opcoes, semFuncao: migracao ? ["rh_dados_pessoais"] : ["rh_dados_pessoais", "rh_definir_salario"], rpc: { rh_definir_salario: funcao ?? ((a) => ({ anterior: 2000, salario: a.p_salario, vigencia_inicio: hojeBrasil() })) } });
  t.banco = p.banco;
  return { ...p, tabelas, auditoria: () => p.gravacoes.filter((g) => g.tabela === "audit_logs" && g.valores[0].entidade === "employee_salaries").map((g) => g.valores[0]) };
}
/** Salva a ficha e devolve o erro mostrado ou o endereço para onde a tela foi. */
const salvar = async (id: string | null, campos: Record<string, string>) => {
  try {
    return (await salvarFuncionario(id, {}, formulario({ branch_id: LOJA, nome: "Pessoa de teste", ...campos }))).erro;
  } catch (e) {
    return (e as Error).message;
  }
};
const SALVO = `foi para /rh/funcionarios/${FUNC}?salvo=1`;
const NAO_MUDOU = "Os outros dados da ficha foram salvos, mas o salário não mudou. Tente salvar de novo.";

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("mudança de salário na ficha", () => {
  it("o banco encerra o anterior e abre o novo de uma vez, e a mudança fica registrada", async () => {
    const b = comBanco(true);
    expect(await salvar(FUNC, { salario: "2.200,50", data_admissao: "2025-01-01" })).toBe(SALVO);
    expect(b.chamadas.filter((c) => c.funcao === "rh_definir_salario")).toEqual([{ funcao: "rh_definir_salario", valores: { p_employee: FUNC, p_salario: 2200.5, p_admissao: "2025-01-01" } }]);
    expect(b.auditoria()).toMatchObject([{ registro_id: FUNC, valor_anterior: { salario: 2000 }, valor_novo: { salario: 2200.5 } }]);
  });

  it("valor igual não vira mudança; sem o campo preenchido, o salário nem é consultado", async () => {
    const b = comBanco(true, { funcao: () => null });
    expect(await salvar(FUNC, { salario: "2.000,00" })).toBe(SALVO);
    expect(await salvar(FUNC, {})).toBe(SALVO);
    expect([b.chamadas.filter((c) => c.funcao === "rh_definir_salario").length, b.auditoria().length]).toEqual([1, 0]);
  });

  it("se a gravação do salário falhar, a tela não diz que salvou", async () => {
    comBanco(true, { falhar: (c) => (c.tabela === "rpc:rh_definir_salario" ? "tempo esgotado" : undefined) });
    expect(await salvar(FUNC, { salario: "2200" })).toBe(NAO_MUDOU);
  });

  it("em cadastro novo, a pessoa já existe: a tela abre a ficha dela avisando do salário, sem cadastrar de novo", async () => {
    const b = comBanco(true, { falhar: (c) => (c.tabela === "rpc:rh_definir_salario" ? "tempo esgotado" : undefined) });
    const r = await salvar(null, { nome: "Pessoa Nova", salario: "2200" });
    const nova = b.tabelas.employees.find((e) => e.nome === "Pessoa Nova");
    expect(r).toBe(`foi para /rh/funcionarios/${nova?.id}/editar?salario=falhou`);
  });

  it("ficha que o banco não deixou alterar não aparece como salva, e o salário não é tocado", async () => {
    const b = comBanco(true, { escondida: (c) => c.tabela === "employees" });
    expect(await salvar(FUNC, { salario: "2200" })).toMatch(/^Nada foi salvo/);
    expect(b.mudancas()).toEqual(["employees"]); // só a tentativa: nem salário nem auditoria
  });
});

describe("antes da migração 0251", () => {
  const abertos = (b: ReturnType<typeof comBanco>) => b.tabelas.employee_salaries.map((s) => [s.salario, s.vigencia_inicio, s.vigencia_fim ?? null]);

  it("continua encerrando o anterior e abrindo o novo", async () => {
    const b = comBanco(false);
    expect(await salvar(FUNC, { salario: "2200" })).toBe(SALVO);
    expect(abertos(b)).toEqual([[2000, "2025-01-01", hojeBrasil()], [2200, hojeBrasil(), null]]);
    expect(b.auditoria()).toHaveLength(1);
  });

  it("o primeiro salário vale desde a admissão", async () => {
    const b = comBanco(false, { salario: null });
    expect(await salvar(FUNC, { salario: "1.900", data_admissao: "2026-02-03" })).toBe(SALVO);
    expect(abertos(b)).toEqual([[1900, "2026-02-03", null]]);
  });

  it("se o salário novo não entrar, o anterior continua em aberto", async () => {
    const b = comBanco(false, { falhar: (c) => (c.tabela === "employee_salaries" && c.operacao === "inserir" ? "tempo esgotado" : undefined) });
    expect(await salvar(FUNC, { salario: "2200" })).toBe(NAO_MUDOU);
    expect(abertos(b)).toEqual([[2000, "2025-01-01", null]]);
  });

  it("falha ao ler o salário de hoje não vira 'primeiro salário'", async () => {
    const b = comBanco(false, { falhar: (c) => (c.tabela === "employee_current_salary" ? "tempo esgotado" : undefined) });
    expect(await salvar(FUNC, { salario: "2200" })).toBe(NAO_MUDOU);
    expect(abertos(b)).toEqual([[2000, "2025-01-01", null]]);
  });
});
