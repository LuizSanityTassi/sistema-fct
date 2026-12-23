// Relatório "Contas por Período" do Omie: o valor de cada conta, inclusive quando a célula vem como texto.
import { describe, expect, it } from "vitest";
import { lerRelatorioPagar } from "@/lib/fluxo-caixa/omie-pivot";

const CABECALHO = ["Minha Empresa", "Data de Previsão", "Departamento", "Grupo", "Categoria", "2. Contas a Pagar"];
/** Uma conta por valor, todas da mesma empresa e do mesmo dia (na tabela dinâmica, a célula de baixo herda a de cima). */
const relatorio = (valores: unknown[], totalGeral?: unknown) =>
  lerRelatorioPagar([
    ["Contas por Período"],
    CABECALHO,
    ...valores.map((v, i) => (i === 0 ? ["Varela", "05/01/2027", "Loja 1", "Fixas", "Conta 1", v] : [null, null, null, null, `Conta ${i + 1}`, v])),
    ...(totalGeral === undefined ? [] : [["Total geral", null, null, null, null, totalGeral]]),
  ]);
const valores = (r: ReturnType<typeof relatorio>) => r.empresas[0]?.linhas.map((l) => l.valor) ?? [];

describe("valores do relatório do Omie", () => {
  it("número do Excel e texto em português valem o mesmo", () => {
    const r = relatorio([-1000.5, "-2.500", "-1.234.567", "-1.234,56", "R$ -10,00", "-1,234.56"], "-1.240.546,62");
    expect(valores(r)).toEqual([1000.5, 2500, 1234567, 1234.56, 10, 1234.56]);
    expect(r).toMatchObject({ avisos: [], totalGeral: 1240546.62 });
  });

  it("valor que não dá para ler fica de fora com aviso, e não some calado", () => {
    // "-1,234" pode ser mil duzentos e trinta e quatro ou um e pouco: não adivinha
    const r = relatorio([-100, "1.23.4", null, 0, "#N/D", "-1,234"], -100);
    expect(valores(r)).toEqual([100]);
    expect(r.avisos).toEqual(["3 contas ficaram de fora porque não entendi o valor: linha 4 (“1.23.4”), linha 7 (“#N/D”) e linha 8 (“-1,234”)."]);
  });

  it("muitos valores ilegíveis viram um aviso só", () => {
    const r = relatorio([-100, ...Array.from({ length: 40 }, () => "x")]);
    expect(r.avisos).toHaveLength(1);
    expect(r.avisos[0]).toMatch(/^40 contas .*linha 4 .*linha 8 \(“x”\) e mais 35\.$/);
  });

  it("total geral ilegível não vira conferência certa", () => {
    const r = relatorio([-100], "total?");
    expect(r.totalGeral).toBeNull();
    expect(r.avisos).toEqual(["Não entendi o “Total geral” do relatório (“total?”): a soma lida não foi conferida."]);
  });
});
