import { describe, expect, it, vi } from "vitest";
import { entrar, EU, LOJA } from "./operacoes-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/navigation", () => ({ redirect: (para: string) => Promise.reject(new Error(`REDIRECT ${para}`)) }));

import { GET } from "@/app/api/comprovantes/planilha/route";
import { gerarCsv, type TipoColuna, type Valor } from "@/lib/relatorios/csv";

/** A célula como sai no arquivo: título, cabeçalho e a linha. */
const celula = (valor: Valor, tipo?: TipoColuna) => gerarCsv([{ titulo: "T", colunas: [{ chave: "a", titulo: "A", tipo }], linhas: [{ a: valor }] }]).replace(/^﻿T\r\nA\r\n/, "").replace(/\r\n$/, "");

describe("planilha em CSV", () => {
  it.each([
    ["=1+1", "'=1+1"],
    ["+55 48 0000-0000", "'+55 48 0000-0000"],
    ["-desconto", "'-desconto"],
    ["@loja", "'@loja"],
    ["\t=1", "'\t=1"],
    ["\r=1", `"'\r=1"`],
    ["\n=1", `"'\n=1"`],
    ['=A1;"x"', `"'=A1;""x"""`],
  ])("texto %j sai como texto, não como fórmula", (valor, saida) => {
    expect(celula(valor)).toBe(saida);
  });

  it.each<[Valor, TipoColuna | undefined, string]>([
    ["Maria = José + 1", undefined, "Maria = José + 1"],
    ["1;2", undefined, '"1;2"'],
    // saldo de horas do ponto
    ["+1:05", undefined, "+1:05"],
    ["−0:35", undefined, "−0:35"],
    [-3, undefined, "-3"],
    [-10.5, "moeda", "-10,50"],
    ["-10.5", "moeda", "-10,50"],
    [-3, "inteiro", "-3"],
    [0, "inteiro", "0"],
    ["2026-11-10", "data", "10/11/2026"],
    [null, "moeda", ""],
  ])("%j (%s) continua igual", (valor, tipo, saida) => {
    expect(celula(valor, tipo)).toBe(saida);
  });

  it.each<TipoColuna>(["inteiro", "numero", "moeda"])("texto em coluna de %s também não vira fórmula nem quebra a linha", (tipo) => {
    expect(celula("=1;2", tipo)).toBe(`"'=1;2"`);
    expect(celula("sem dados", tipo)).toBe("sem dados");
  });

  it("comprovantes: o que a loja digitou chega ao financeiro como texto", async () => {
    t.banco = entrar({
      papel: "financeiro",
      tabelas: {
        venda_comprovantes: [
          { id: "00000000-0000-4000-8000-000000000001", branch_id: LOJA, tipo: "convenio", empresa: "@empresa", cliente: "=1+1", valor: 10, parcelas: 1, data_compra: "2026-11-10", criada_em: "2026-11-10T12:00:00+00:00", numero_venda: "-7", situacao: "ativo", conferencia: "pendente", criada_por: EU, criada_por_nome: "Loja" },
        ],
      },
    });
    const planilha = await (await GET(new Request("http://localhost/api/comprovantes/planilha?de=2026-11-01&ate=2026-11-30"))).text();
    expect(planilha).toContain(";'@empresa;'=1+1;10,00;1;10/11/2026;'-7;");
  });
});
