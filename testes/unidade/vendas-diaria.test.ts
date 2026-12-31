import { describe, expect, it } from "vitest";
import { baseDaComparacao, lerDias, listarDias, MAX_DIAS } from "@/lib/vendas/diaria";

const ULTIMO = "2026-12-31";

describe("dias escolhidos na venda diária", () => {
  it("sem escolha abre no último dia com vendas", () => {
    expect(lerDias({}, ULTIMO)).toEqual({ de: ULTIMO, ate: ULTIMO, dias: 1, cortado: false });
  });
  it("só o dia preenchido mostra só aquele dia, com o campo Até vazio ou ausente", () => {
    expect(lerDias({ de: "2026-12-10" }, ULTIMO)).toMatchObject({ de: "2026-12-10", ate: "2026-12-10", dias: 1 });
    expect(lerDias({ de: "2026-12-10", ate: "" }, ULTIMO)).toMatchObject({ de: "2026-12-10", ate: "2026-12-10", dias: 1 });
  });
  it("de um dia a outro conta as duas pontas, e datas trocadas são desviradas", () => {
    expect(lerDias({ de: "2026-12-10", ate: "2026-12-15" }, ULTIMO)).toMatchObject({ de: "2026-12-10", ate: "2026-12-15", dias: 6 });
    expect(lerDias({ de: "2026-12-15", ate: "2026-12-10" }, ULTIMO)).toMatchObject({ de: "2026-12-10", ate: "2026-12-15", dias: 6 });
  });
  it("não passa do último dia, não volta antes do histórico e ignora data que não existe", () => {
    expect(lerDias({ de: "2026-12-30", ate: "2027-05-01" }, ULTIMO)).toMatchObject({ de: "2026-12-30", ate: ULTIMO });
    expect(lerDias({ de: "2020-01-01" }, ULTIMO).de).toBe("2025-01-01");
    expect(lerDias({ de: "2026-02-31" }, ULTIMO)).toMatchObject({ de: ULTIMO, ate: ULTIMO });
    expect(lerDias({ de: ["2026-12-01", "2026-12-02"] }, ULTIMO).de).toBe(ULTIMO);
  });
  it("período grande demais fica com os últimos dias e avisa", () => {
    const p = lerDias({ de: "2026-01-01", ate: ULTIMO }, ULTIMO);
    expect(p).toMatchObject({ ate: ULTIMO, dias: MAX_DIAS, cortado: true });
    expect(listarDias(p.de, p.ate)).toHaveLength(MAX_DIAS);
  });
});

describe("com o que a venda é comparada", () => {
  it("um dia é comparado com o mesmo dia da semana anterior", () => {
    expect(baseDaComparacao({ de: "2026-12-30", ate: "2026-12-30" }, "2026-12-30")).toMatchObject({ salto: 7, baseDe: "2026-12-23", baseAte: "2026-12-23" });
  });
  it("um período recua semanas inteiras, sem encostar nele mesmo", () => {
    expect(baseDaComparacao({ de: "2026-11-01", ate: "2026-11-30" }, "2026-12-30")).toMatchObject({ salto: 35, baseDe: "2026-09-27", baseAte: "2026-10-26" });
  });
  it("hoje, pela metade, fica fora; só hoje não tem comparação", () => {
    expect(baseDaComparacao({ de: "2026-12-25", ate: ULTIMO }, "2026-12-30")).toMatchObject({ ate: "2026-12-30", salto: 7 });
    expect(baseDaComparacao({ de: ULTIMO, ate: ULTIMO }, "2026-12-30")).toBeNull();
  });
});
