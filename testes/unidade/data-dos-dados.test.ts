// De quando são os dados: a frase de cada situação, sempre no horário de São Paulo.
import { describe, expect, it } from "vitest";
import { descreverFrescor, quandoAtualizou } from "@/lib/integracoes/frescor";

const AGORA = new Date("2026-12-23T12:30:00-03:00");
const linha = (fonte: string, em: string | null, parado_desde: string | null = null) => descreverFrescor({ fonte, em, parado_desde }, AGORA);

describe("quando atualizou", () => {
  it("hoje, ontem e há dias, pelo calendário e não por 24 horas", () => {
    expect(quandoAtualizou("2026-12-23T09:30:00-03:00", AGORA)).toBe("hoje às 09h30");
    expect(quandoAtualizou("2026-12-22T23:50:00-03:00", AGORA)).toBe("ontem às 23h50");
    expect(quandoAtualizou("2026-12-18T16:24:00-03:00", AGORA)).toBe("há 5 dias (18/12 às 16h24)");
    // 01h UTC do dia 23 ainda é dia 22 em São Paulo
    expect(quandoAtualizou("2026-12-23T01:00:00Z", AGORA)).toBe("ontem às 22h00");
    expect(quandoAtualizou("2026-12-23T00:05:00-03:00", new Date("2026-12-23T00:10:00-03:00"))).toBe("hoje às 00h05");
  });
});

describe("situação da fonte", () => {
  it("em dia", () => expect(linha("compras-trier", "2026-12-23T09:00:00-03:00")).toMatchObject({ velho: false, texto: "atualizado hoje às 09h00" }));
  it("o dia de hoje é parcial", () => expect(linha("vendas-hoje", "2026-12-23T12:00:00-03:00")).toMatchObject({ velho: false, texto: "dados parciais do dia, atualizados hoje às 12h00" }));
  it("passou do prazo do robô", () => expect(linha("vendas-hoje", "2026-12-18T16:24:00-03:00")).toMatchObject({ velho: true, texto: "última atualização há 5 dias (18/12 às 16h24)" }));
  it("dado recente com incidente aberto não passa por normal", () => {
    const f = linha("compras-trier", "2026-12-23T09:00:00-03:00", "2026-12-23T10:00:00-03:00");
    expect([f.velho, f.texto]).toEqual([true, "a busca está com falha; o último dado válido é de hoje às 09h00"]);
  });
  it("nunca gravou: diz isso, não mostra data inventada", () => expect(linha("crm-bunker", null)).toMatchObject({ velho: true, texto: "ainda sem dado gravado" }));
  it("retorno do banco parado leva o nome da empresa", () => expect(linha("Retorno do banco: Um", null, "2026-12-23T11:30:00-03:00")).toEqual({ nome: "Retorno do banco: Um", texto: "sem arquivo novo; aviso aberto hoje às 11h30", velho: true }));
});
