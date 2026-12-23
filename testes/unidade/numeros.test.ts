import { describe, expect, it } from "vitest";
import { lerPreco } from "@/lib/cartazes/regras";
import { lerConta } from "@/lib/financeiro/conta";
import { lerValorDigitado } from "@/lib/rh/lancamentos";
import { lerValor } from "@/lib/sangrias/rotulos";
import { lerCelula, lerNumero } from "@/lib/validacao/numeros";

describe("lerNumero", () => {
  it.each([
    // o caso que gravava salário de R$ 2,50
    ["2.500", 2500],
    ["1.234.567", 1234567],
    ["2.500,50", 2500.5],
    ["2500,5", 2500.5],
    ["2022.02", 2022.02],
    ["1,234.56", 1234.56],
    ["R$ 1.518,00", 1518],
    ["r$10", 10],
    [" 220 ", 220],
    ["0,99", 0.99],
    [",5", 0.5],
    ["8,", 8],
    ["-3,5", -3.5],
    ["−1.200", -1200],
    ["0", 0],
    ["000", 0],
  ])("%s → %d", (t, esperado) => expect(lerNumero(t)).toBe(esperado));

  it.each([
    // ambíguo ou quebrado: melhor pedir de novo do que gravar mil vezes mais ou menos
    "0,125", "0.125", "1,234", "12.34.56", "1.23,45", "1.2345", "2.5000", "1.000.00", "10,555",
    "", "   ", null, undefined, "R$", ",", ".", "-", "abc", "12a", "1e5", "Infinity", "NaN", "0x10", "1/2", "--5", "5-",
  ])("%s não é lido", (t) => expect(lerNumero(t)).toBeNull());

  it("aceita mais casas quando a tela pede", () => {
    expect(lerNumero("0,125", { casas: 4 })).toBe(0.125);
    expect(lerNumero("0.125", { casas: null })).toBe(0.125);
    expect(lerNumero("1.234,5678", { casas: 4 })).toBe(1234.5678);
    expect(lerNumero("1,23456", { casas: 4 })).toBeNull();
  });

  it("lê de volta todo valor que o portal escreve", () => {
    for (const v of [0, 0.01, 0.1, 1, 9.99, 10, 999.99, 1000, 1000.01, 2500, 12345.67, 999999.99, 1234567.89]) {
      expect(lerNumero(v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }))).toBe(v);
      expect(lerNumero(v.toLocaleString("pt-BR"))).toBe(v);
      expect(lerNumero(v.toFixed(2))).toBe(v);
      expect(lerNumero(v.toFixed(2).replace(".", ","))).toBe(v);
      expect(lerNumero(String(v))).toBe(v);
    }
  });
});

describe("as telas leem do mesmo jeito", () => {
  it("célula: vazio apaga, texto é erro, centavos arredondados", () => {
    expect(lerCelula("")).toBeNull();
    expect(lerCelula(" R$ ")).toBeNull();
    expect(lerCelula("abc")).toBeNaN();
    expect(lerCelula("2.500")).toBe(2500);
    expect(lerCelula("9,587")).toBe(9.59);
  });
  it("lançamentos da folha: negativo é erro", () => {
    expect(lerValorDigitado("9,58")).toBe(9.58);
    expect(lerValorDigitado("1.234")).toBe(1234);
    expect(lerValorDigitado("-5")).toBeNaN();
    expect(lerValorDigitado("")).toBeNull();
  });
  it("sangria, comprovante e DRE: só maior que zero", () => {
    expect(lerValor("59.145")).toBe(59145);
    expect(lerValor("2.530,00")).toBe(2530);
    expect(lerValor("0")).toBeNull();
    expect(lerValor("-10")).toBeNull();
  });
  it("preço do cartaz", () => {
    expect(lerPreco("12,90")).toBe(12.9);
    expect(lerPreco("1.234")).toBe(1234);
    expect(lerPreco("1.234,5")).toBe(1234.5);
    expect(lerPreco("1000000")).toBeNull();
  });
  it("conta na célula do caixa contábil", () => {
    expect(lerConta("2.500")).toEqual({ valor: 2500, conta: null });
    expect(lerConta("348300+200-100")).toEqual({ valor: 348400, conta: "348300+200-100" });
    expect(lerConta("(1.234,56+10)*2")).toEqual({ valor: 2489.12, conta: "(1.234,56+10)*2" });
    // "0.125" era lido como 125
    expect(lerConta("1000*0.125")).toEqual({ valor: 125, conta: "1000*0.125" });
    expect(lerConta("10/3")).toEqual({ valor: 3.33, conta: "10/3" });
    expect(lerConta("10/0")).toBeNull();
    expect(lerConta("12.34.56")).toBeNull();
  });
});
