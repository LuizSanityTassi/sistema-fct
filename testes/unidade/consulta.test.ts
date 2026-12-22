import { describe, expect, it, vi } from "vitest";
import { contagemFalhou, contagemOk, emLotes, lerTudo, mensagemDoErro } from "@/lib/data/consulta";
import { ehChaveDe, ehUmDe, lerPagina, termoDeBusca, textoDe } from "@/lib/validacao/parametros";

/** Banco de mentira com o corte de 1.000 linhas do Supabase. */
const tabela = (n: number) => {
  const linhas = Array.from({ length: n }, (_, i) => ({ id: i + 1 }));
  return vi.fn(async (de: number, ate: number) => ({ data: linhas.slice(de, Math.min(ate + 1, de + 1000)), error: null }));
};

describe("lerTudo", () => {
  it.each([0, 1, 999, 1000, 1001, 5001, 10001])("traz as %i linhas, sem repetir nem perder", async (n) => {
    const consulta = tabela(n);
    const linhas = await lerTudo(consulta);
    expect(linhas).toHaveLength(n);
    expect(new Set(linhas.map((l) => l.id)).size).toBe(n);
    expect(consulta).toHaveBeenCalledTimes(Math.floor(n / 1000) + 1);
  });
  it("erro na segunda página interrompe tudo: nunca devolve a metade", async () => {
    const consulta = async (de: number) => (de === 0 ? { data: Array.from({ length: 1000 }, () => ({})), error: null } : { data: null, error: { message: "canceling statement due to statement timeout", code: "57014" } });
    await expect(lerTudo(consulta)).rejects.toThrow(/statement timeout/);
  });
  it("passar do máximo é erro, não corte em silêncio", async () => {
    await expect(lerTudo(tabela(5000), 3000)).rejects.toThrow(/3\.000 linhas/);
  });
});

describe("contagem", () => {
  it("falha não vira zero", () => {
    expect(contagemOk(0)).toEqual({ falhou: false, total: 0 });
    expect(contagemFalhou({ message: "permission denied" })).toEqual({ falhou: true, total: null, motivo: "permission denied" });
  });
  it("mensagem do erro em qualquer formato", () => {
    expect(mensagemDoErro(new Error("a"))).toBe("a");
    expect(mensagemDoErro({ message: "b", code: "57014" })).toBe("b");
    expect(mensagemDoErro(undefined)).toBe("erro desconhecido");
  });
});

describe("emLotes", () => {
  it("divide sem perder", () => {
    const l = emLotes(Array.from({ length: 301 }, (_, i) => i), 150);
    expect(l.map((x) => x.length)).toEqual([150, 150, 1]);
    expect(l.flat()).toHaveLength(301);
    expect(emLotes([], 10)).toEqual([]);
  });
});

describe("parâmetros da URL", () => {
  const ROTULOS = { aberto: "Aberto", resolvido: "Resolvido" };
  it("só chave própria do mapa vale como filtro", () => {
    expect(ehChaveDe(ROTULOS, "aberto")).toBe(true);
    for (const v of ["toString", "constructor", "__proto__", "hasOwnProperty", "", undefined, ["aberto"]]) expect(ehChaveDe(ROTULOS, v)).toBe(false);
  });
  it("valor de uma lista", () => {
    expect(ehUmDe(["alta", "baixa"], "alta")).toBe(true);
    expect(ehUmDe(["alta", "baixa"], "urgente")).toBe(false);
  });
  it("página", () => {
    expect(lerPagina("3")).toBe(3);
    for (const v of ["0", "-1", "1.5", "abc", "1e9", undefined, ["2"], "99999999999"]) expect(lerPagina(v)).toBe(1);
  });
  it("texto repetido na URL vira vazio", () => {
    expect(textoDe({ q: " dor " }, "q")).toBe("dor");
    expect(textoDe({ q: ["a", "b"] }, "q")).toBe("");
  });
  it("busca não carrega comando do PostgREST nem curinga do LIKE", () => {
    expect(termoDeBusca("a,b)or(nome.eq.x")).toBe("a b or nome eq x");
    expect(termoDeBusca('100% "novo" \\_*')).toBe("100 novo");
    expect(termoDeBusca("  São   João ")).toBe("São João");
    expect(termoDeBusca(undefined)).toBe("");
  });
});
