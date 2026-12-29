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
import { codigoCrachaValido, desenhoCracha, novoCodigoCracha } from "@/lib/rh/cracha";
import type { Linha } from "../apoio/supabase-falso";
import { entrar, formulario, FUNC, LOJA } from "./rh-apoio";

const A = "2000000000015";
const B = "2000000000022";

describe("código do crachá", () => {
  it("o gerado é sempre um EAN-13 válido, da faixa interna, e não se repete", () => {
    const codigos = Array.from({ length: 2000 }, novoCodigoCracha);
    expect(codigos.filter((c) => !codigoCrachaValido(c) || c[0] !== "2")).toEqual([]);
    expect(new Set(codigos).size).toBe(2000);
  });

  it("recusa tamanho errado, letra e dígito verificador trocado", () => {
    expect([A, B].map(codigoCrachaValido)).toEqual([true, true]);
    for (const ruim of ["", "2000000000016", "200000000001", "20000000000155", "200000000001a", "0000000000000"]) expect(codigoCrachaValido(ruim), ruim).toBe(false);
  });

  it("desenha as 95 colunas do EAN-13 com margem branca dos dois lados; código inválido não desenha", () => {
    const d = desenhoCracha(A)!;
    expect(d.barras[0]).toMatchObject({ x: 11, w: 1 });
    const fim = d.barras.at(-1)!;
    expect([fim.x + fim.w, d.largura]).toEqual([106, 117]);
    expect(d.barras).toHaveLength(30);
    expect(d.textos.map((x) => x.texto).join("")).toBe(A);
    expect(desenhoCracha("2000000000016")).toBeNull();
  });
});

describe("salvar o crachá no cadastro", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
  const comBanco = (falhar?: () => string | undefined) => {
    const ficha = { id: FUNC, branch_id: LOJA, nome: "Pessoa de teste", status: "ativo" };
    const p = entrar({
      papel: "rh",
      tabelas: { employees: [ficha], employee_current_salary: [], audit_logs: [] },
      rpc: { rh_dados_pessoais: () => ({ codigo_cracha: A, cpf_mascarado: null }) },
      falhar: (c) => (c.tabela === "employees" && c.operacao !== "ler" ? falhar?.() : undefined),
    });
    t.banco = p.banco;
    return (tabela: string) => p.gravacoes.filter((g) => g.tabela === tabela).map((g) => g.valores[0] as Linha);
  };
  const base = { branch_id: LOJA, nome: "Pessoa de teste" };

  it("cadastro novo sem código ganha um", async () => {
    const gravou = comBanco();
    await expect(salvarFuncionario(null, {}, formulario(base))).rejects.toThrow("foi para");
    expect(codigoCrachaValido(String(gravou("employees")[0].codigo_cracha))).toBe(true);
  });

  it("código inválido não é salvo", async () => {
    const gravou = comBanco();
    const r = await salvarFuncionario(null, {}, formulario({ ...base, codigo_cracha: "2000000000016" }));
    expect(r.erros?.codigo_cracha).toContain("Código inválido");
    expect(gravou("employees")).toEqual([]);
  });

  it("formulário sem o campo não apaga o código, e a troca não vai em claro para a auditoria", async () => {
    let gravou = comBanco();
    await expect(salvarFuncionario(FUNC, {}, formulario(base))).rejects.toThrow("foi para");
    expect(gravou("employees")[0]).not.toHaveProperty("codigo_cracha");
    gravou = comBanco();
    await expect(salvarFuncionario(FUNC, {}, formulario({ ...base, codigo_cracha: B }))).rejects.toThrow("foi para");
    expect(gravou("employees")[0].codigo_cracha).toBe(B);
    const auditoria = JSON.stringify(gravou("audit_logs"));
    expect(auditoria).toContain("codigo_cracha");
    expect(auditoria).not.toMatch(new RegExp(`${A}|${B}`));
  });
});
