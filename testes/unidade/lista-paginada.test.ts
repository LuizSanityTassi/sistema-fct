import { describe, expect, it } from "vitest";
import { lerLista } from "@/lib/data/consulta";

/** Responde como o PostgREST: faixa além do fim dá 416, sem corpo nem total. */
const banco = (quantas: number, pedidos: number[] = []) => async (de: number, ate: number) => {
  pedidos.push(de);
  if (de >= quantas && de > 0) return { data: null, count: null, error: { message: "Requested range not satisfiable", code: "PGRST103" } };
  return { data: Array.from({ length: quantas }, (_, i) => i).slice(de, ate + 1), count: quantas, error: null };
};

describe("lista paginada", () => {
  it("traz a página pedida e o total com uma consulta", async () => {
    const pedidos: number[] = [];
    expect(await lerLista(banco(45, pedidos), 2, 20)).toEqual({ linhas: Array.from({ length: 20 }, (_, i) => i + 20), total: 45, pagina: 2, paginas: 3 });
    expect(pedidos).toEqual([20]);
  });

  it.each([
    [40, 3, 2, 20],
    [41, 9, 3, 1],
    [5, 2, 1, 5],
  ])("com %i itens, a página %i cai na %i", async (quantas, pedida, veio, linhas) => {
    const r = await lerLista(banco(quantas), pedida, 20);
    expect([r.pagina, r.linhas.length, r.total]).toEqual([veio, linhas, quantas]);
  });

  it("lista vazia continua vazia, e não vira erro", async () => {
    expect(await lerLista(banco(0), 4, 20)).toEqual({ linhas: [], total: 0, pagina: 1, paginas: 1 });
  });

  it("falha de verdade vira erro, nunca lista vazia", async () => {
    await expect(lerLista(async () => ({ data: null, count: null, error: { message: "timeout", code: "57014" } }), 1, 20)).rejects.toThrow("timeout");
    await expect(lerLista(async () => ({ data: [], count: null, error: null }), 1, 20)).rejects.toThrow("sem o total");
  });
});
