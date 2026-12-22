import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/roles";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`foi para ${url}`);
  },
}));

import { salvarFuncionario } from "@/app/(app)/rh/funcionarios/actions";
import { obterFuncionario } from "@/lib/data/funcionarios";
import { documentosDaFolha } from "@/lib/data/ponto-folha";
import { COLUNAS_PESSOAIS } from "@/lib/rh/dados-pessoais";
import type { Linha } from "../apoio/supabase-falso";
import { entrar, formulario, FUNC, LOJA } from "./rh-apoio";

const CPF = "529.982.247-25";
const ABERTAS = { id: FUNC, branch_id: LOJA, nome: "Pessoa de teste", cargo: "Atendente", status: "ativo", matricula: "10" };
const PESSOAIS = { cpf: CPF, rg: "1234567", pis: "11122233344", raca_cor: "Parda", observacoes: "Prefere a manhã" };
const MASCARA = "***.***.**7-25";
const FUNCOES = ["rh_dados_pessoais", "ponto_folha_documentos"];

/** `migracao`: com ela, a tabela só entrega as colunas abertas e o resto vem pela função, como no banco. */
function comBanco(papel: AppRole, migracao: boolean, falhar?: (tabela: string) => string | undefined) {
  const colunas: string[] = [];
  const rh = papel === "admin" || papel === "rh";
  const p = entrar({
    papel,
    semFuncao: migracao ? [] : FUNCOES,
    tabelas: { employees: [migracao ? { ...ABERTAS } : { ...ABERTAS, ...PESSOAIS }], employee_current_salary: [], audit_logs: [] },
    rpc: {
      rh_dados_pessoais: () => (rh ? { ...ABERTAS, ...PESSOAIS, cpf_mascarado: MASCARA } : { observacoes: PESSOAIS.observacoes, cpf_mascarado: MASCARA }),
      ponto_folha_documentos: () => (papel === "coordenador" ? [] : [{ employee_id: FUNC, cpf: CPF, pis: PESSOAIS.pis }]),
    },
    falhar: (c) => {
      if (c.tabela === "employees" && c.operacao === "ler") colunas.push(c.colunas);
      return falhar?.(c.tabela);
    },
  });
  t.banco = p.banco;
  return { ...p, colunas };
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe.each([
  ["com a migração 0250", true],
  ["antes da migração 0250", false],
])("ficha do funcionário %s", (_, migracao) => {
  it.each<AppRole>(["admin", "rh"])("%s recebe os dados pessoais", async (papel) => {
    comBanco(papel, migracao);
    expect(await obterFuncionario(FUNC)).toMatchObject({ ...PESSOAIS, cpf_mascarado: MASCARA, nome: "Pessoa de teste" });
  });

  it.each<AppRole>(["gerente", "coordenador", "diretor_compras"])("%s recebe só o CPF mascarado e as observações", async (papel) => {
    comBanco(papel, migracao);
    const f = await obterFuncionario(FUNC);
    expect(f).toMatchObject({ nome: "Pessoa de teste", cpf: null, rg: null, pis: null, raca_cor: null, cpf_mascarado: MASCARA, observacoes: PESSOAIS.observacoes });
    expect(JSON.stringify(f)).not.toMatch(/529|1234567|11122233344|Parda/);
  });

  it("a folha para assinatura leva CPF e PIS", async () => {
    comBanco("gerente", migracao);
    expect((await documentosDaFolha([FUNC])).get(FUNC)).toEqual({ cpf: CPF, pis: PESSOAIS.pis, filialFolha: LOJA });
  });

  it("salvar compara com a ficha de antes, e documento não vai em claro para a auditoria", async () => {
    const b = comBanco("rh", migracao);
    await expect(salvarFuncionario(FUNC, {}, formulario({ branch_id: LOJA, nome: "Pessoa de teste", matricula: "10", cargo: "Atendente", cpf: CPF, rg: "7654321", pis: PESSOAIS.pis, raca_cor: "Parda", observacoes: PESSOAIS.observacoes }))).rejects.toThrow("salvo=1");
    const [registro] = b.gravacoes.filter((g) => g.tabela === "audit_logs").map((g) => g.valores[0] as { valor_novo: Linha; valor_anterior: Linha });
    expect(registro.valor_novo).toMatchObject({ rg: "(alterado)" });
    expect(registro.valor_anterior).toMatchObject({ rg: "(alterado)" });
    for (const igual of ["cpf", "pis", "raca_cor", "observacoes", "nome"]) expect(registro.valor_novo).not.toHaveProperty(igual);
  });
});

describe("leitura da ficha", () => {
  it("com a migração, o código não cita coluna fechada na tabela", async () => {
    const { colunas } = comBanco("rh", true);
    await obterFuncionario(FUNC);
    await documentosDaFolha([FUNC]);
    const citadas = colunas.flatMap((c) => c.replace(/\w+:\w+[^,(]*\([^)]*\)+/g, "").split(/[\s,]+/));
    expect(colunas).toHaveLength(2);
    expect(citadas.filter((c) => c === "*" || (COLUNAS_PESSOAIS as readonly string[]).includes(c))).toEqual([]);
  });

  it("o coordenador imprime a folha sem CPF e PIS", async () => {
    comBanco("coordenador", true);
    expect((await documentosDaFolha([FUNC])).get(FUNC)).toEqual({ cpf: "", pis: "", filialFolha: LOJA });
  });

  it.each(["employees", "rpc:rh_dados_pessoais"])("falha ao ler %s não vira ficha em branco, e o RH não salva por cima", async (fora) => {
    const b = comBanco("rh", true, (tabela) => (tabela === fora ? "tempo esgotado" : undefined));
    await expect(obterFuncionario(FUNC)).rejects.toThrow("tempo esgotado");
    const r = await salvarFuncionario(FUNC, {}, formulario({ branch_id: LOJA, nome: "Pessoa de teste" }));
    expect(r.erro).toBe("Não foi possível ler a ficha agora, e nada foi salvo. Tente de novo.");
    expect(b.gravacoes).toEqual([]);
  });

  it("folha para assinatura não sai sem CPF por causa de falha", async () => {
    comBanco("rh", true, (tabela) => (tabela === "rpc:ponto_folha_documentos" ? "tempo esgotado" : undefined));
    await expect(documentosDaFolha([FUNC])).rejects.toMatchObject({ message: "tempo esgotado" });
  });

  it("pessoa que não existe ou que a pessoa não vê continua sendo 'não encontrada'", async () => {
    comBanco("gerente", true);
    expect(await obterFuncionario("00000000-0000-4000-8000-0000000000ff")).toBeNull();
    expect(await obterFuncionario("não é id")).toBeNull();
  });
});
