import { beforeEach, describe, expect, it, vi } from "vitest";
import { asoDoFuncionario, asoQueVale, lerSituacaoAso, linkAso, ORDEM_ASO, situacaoAso, SITUACAO_ASO } from "@/lib/rh/aso";
import { hojeBrasil, somarDias } from "@/lib/validacao/datas";
import { supabaseFalso } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
const { carregarAso, lerFiltrosAso, painelAso, resumoAso } = await import("@/lib/data/aso");

const HOJE = "2026-12-22";

describe("situação de um exame", () => {
  it.each([
    ["2026-12-21", "vencido", "Vencido há 1 dia"],
    ["2025-12-22", "vencido", "Vencido há 365 dias"],
    ["2026-12-22", "vencendo", "Vence hoje"],
    ["2027-01-21", "vencendo", "Vence em 30 dias"],
    ["2027-01-22", "valido", "Válido"],
    [null, "sem_validade", "Sem validade"],
  ])("validade %s = %s", (validade, codigo, rotulo) => {
    expect(situacaoAso(validade, HOJE)).toMatchObject({ codigo, rotulo });
  });
});

describe("qual exame vale para o funcionário", () => {
  const exame = (data_realizacao: string | null, data_validade: string | null) => ({ data_realizacao, data_validade });

  it("sem exame nenhum é 'sem ASO', não 'válido'", () => {
    expect(asoDoFuncionario([], HOJE)).toMatchObject({ codigo: "sem_aso", exame: null });
  });
  it("vale a validade mais longa, em qualquer ordem de cadastro", () => {
    const antigo = exame("2024-01-10", "2025-01-10");
    const novo = exame("2026-06-01", "2027-06-01");
    expect(asoQueVale([antigo, novo])).toBe(novo);
    expect(asoQueVale([novo, antigo])).toBe(novo);
    expect(asoDoFuncionario([antigo, novo], HOJE).codigo).toBe("valido");
  });
  it("exame com validade ganha do exame sem validade", () => {
    expect(asoDoFuncionario([exame("2026-10-01", null), exame("2024-01-10", "2025-01-10")], HOJE).codigo).toBe("vencido");
  });
  it("só exame sem validade: 'sem validade informada', com o exame mais recente", () => {
    const recente = exame("2026-10-01", null);
    expect(asoDoFuncionario([exame("2020-01-01", null), recente], HOJE)).toMatchObject({ codigo: "sem_validade", exame: recente });
  });
});

describe("filtro da tela", () => {
  it("cada situação tem um link que volta para ela mesma", () => {
    for (const s of ORDEM_ASO) expect(lerSituacaoAso(new URL(linkAso(s), "https://x").searchParams.get("situacao")!)).toBe(s);
    expect(new Set(ORDEM_ASO.map((s) => SITUACAO_ASO[s].filtro)).size).toBe(ORDEM_ASO.length);
  });
  it.each(["", "xxx", "toString", "__proto__"])("valor desconhecido (%s) mostra todos", (v) => expect(lerSituacaoAso(v)).toBe("todos"));
});

describe("cartões e lista de /rh/aso", () => {
  const hoje = hojeBrasil();
  const pessoa = (id: string, status = "ativo", branch_id: string | null = "11111111-1111-4111-8111-111111111111") => ({ id, nome: `Pessoa ${id}`, status, branch_id, branches: null });
  let seq = 0;
  const aso = (employee_id: string, data_validade: string | null, extra: Record<string, unknown> = {}) => ({
    id: `a${++seq}`, employee_id, tipo: "periodico", data_realizacao: "2026-01-01", data_validade, storage_path: null, observacoes: null, created_at: "2026-01-01T12:00:00Z", ativo: true, employees: { status: "ativo" }, ...extra,
  });
  const tabelas = () => ({
    employees: [pessoa("1"), pessoa("2"), pessoa("3"), pessoa("4"), pessoa("5"), pessoa("6"), pessoa("9", "desligado")],
    employee_aso: [
      aso("1", somarDias(hoje, -1)),
      aso("2", somarDias(hoje, 10)),
      aso("3", somarDias(hoje, 200)),
      aso("3", somarDias(hoje, -200)), // exame antigo de quem já renovou: não conta como vencido
      aso("4", null),
      aso("5", somarDias(hoje, -5), { ativo: false }), // removido: a pessoa fica sem ASO
      aso("9", somarDias(hoje, -5), { employees: { status: "desligado" } }),
    ],
  });
  beforeEach(() => {
    banco.atual = supabaseFalso({ tabelas: tabelas() });
  });

  it("conta cada funcionário em atividade uma vez só", async () => {
    expect(await resumoAso()).toEqual({ vencido: 1, sem_aso: 2, vencendo: 1, sem_validade: 1, valido: 1 });
  });
  it("o número de cada cartão é o tamanho da lista que ele abre", async () => {
    const resumo = await resumoAso();
    for (const s of ORDEM_ASO) {
      const lista = await carregarAso(lerFiltrosAso({ situacao: SITUACAO_ASO[s].filtro }));
      expect(lista.total, s).toBe(resumo[s]);
      expect(lista.itens.every((l) => l.situacao === s)).toBe(true);
    }
    expect((await carregarAso(lerFiltrosAso({}))).total).toBe(6);
  });
  it("o painel traz os vencidos e os que vencem, do mais urgente para o menos", async () => {
    const { paraResolver } = await painelAso();
    expect(paraResolver.map((l) => l.funcionario.id)).toEqual(["1", "2"]);
  });
  it.each([1001, 5001])("conta todos com %i funcionários (o Supabase corta em 1.000 por resposta)", async (n) => {
    banco.atual = supabaseFalso({ tabelas: { employees: Array.from({ length: n }, (_, i) => pessoa(String(i).padStart(6, "0"))), employee_aso: [] } });
    expect((await resumoAso()).sem_aso).toBe(n);
  });
  it.each(["employees", "employee_aso"])("falha ao ler %s é erro, não zero", async (tabela) => {
    banco.atual = supabaseFalso({ tabelas: tabelas(), falhar: (c) => (c.tabela === tabela ? "statement timeout" : undefined) });
    await expect(resumoAso()).rejects.toThrow(/statement timeout/);
  });
});
