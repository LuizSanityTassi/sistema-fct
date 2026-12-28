// A conta vai à Omie sempre com o valor já descontado. Sem isso, o boleto com desconto da planilha do portal do banco ia
// pelo valor cheio, maior que o cobrado, e ficava em aberto no banco. Só o desconto antecipado não entra: a conta é paga
// no vencimento.
import { describe, expect, it } from "vitest";
import type { TituloDDA } from "@/lib/conciliacao/motor";
import { Omie, type ItemOmie } from "@/lib/conciliacao/omie";

const VENC = 20_000;

function item(desconto: TituloDDA["desconto"], valor = 100): ItemOmie {
  const d: TituloDDA = {
    arquivo: "", geracao: null, mov: "01", barra: "1".repeat(44), doc: "0".repeat(15), raiz: "0".repeat(8), tipo: "2", nome: "FORNECEDOR TESTE",
    venc: VENC, valor, numdoc: "1", desconto, emis: null, pagador: "", fil: 301, filForte: false,
  };
  return { id: "x", tipo: "boleto", d, ts: [], resultado: "SO_DDA" };
}
const linha = (i: ItemOmie) => Omie.montarLinhas([i], { categoria: "c", conta: "b" })[0];

describe("desconto no valor enviado à Omie", () => {
  it("desconto sem data, da planilha, entra no valor", () => {
    const l = linha(item({ valor: 12.34, ate: null, percentual: null, noVencimento: null }));
    expect(l.F).toBe(87.66);
    expect(l.S).toContain("Valor já com desconto de R$ 12,34 (boleto R$ 100,00)");
    expect(l.S).not.toMatch(/válido pagando|Invalid|NaN/);
  });
  it("desconto que vale no vencimento continua entrando, com a data", () => {
    const l = linha(item({ valor: 5, ate: VENC, percentual: null, noVencimento: true }));
    expect(l.F).toBe(95);
    expect(l.S).toContain("válido pagando até");
  });
  it("desconto só antecipado não entra, porque a conta é paga no vencimento", () => {
    const l = linha(item({ valor: 5, ate: VENC - 7, percentual: null, noVencimento: false }));
    expect(l.F).toBe(100);
    expect(l.S).not.toContain("desconto");
  });
  it("sem desconto, ou com desconto que zera a conta, vai o valor do boleto", () => {
    expect(linha(item(null)).F).toBe(100);
    expect(linha(item({ valor: 100, ate: null, percentual: null, noVencimento: null })).F).toBe(100);
  });
});
