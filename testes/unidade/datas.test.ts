import { describe, expect, it } from "vitest";
import {
  diaBrasil,
  diasAtras,
  diasEntre,
  ehData,
  ehHorario,
  ehMes,
  ehPrimeiroDiaDoMes,
  hojeBrasil,
  instanteBrasil,
  lerData,
  lerPeriodo,
  limitesDoMes,
  limitesDoPeriodo,
  mesBrasil,
  somarDias,
  somarMeses,
  ultimoDiaDoMes,
} from "@/lib/validacao/datas";

describe("ehData", () => {
  it.each(["2026-01-31", "2026-02-28", "2028-02-29", "2000-02-29", "1900-01-01", "2100-12-31"])("aceita %s", (d) => expect(ehData(d)).toBe(true));
  it.each([
    "2026-02-31",
    "2026-02-29", // não é bissexto
    "2100-02-29", // século não bissexto
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-01-00",
    "2026-1-5",
    "31/02/2026",
    "2026-02-31T00:00:00",
    " 2026-01-01",
    "0202-03-01", // ano digitado pela metade
    "",
    null,
    undefined,
    20260101,
    ["2026-01-01"],
  ])("recusa %j", (d) => expect(ehData(d)).toBe(false));
  it("lerData devolve null no lugar do que não existe", () => {
    expect(lerData("2026-02-31")).toBeNull();
    expect(lerData("2026-02-28")).toBe("2026-02-28");
  });
});

describe("mês e horário", () => {
  it("mês vai de 01 a 12", () => {
    expect(ehMes("2026-12")).toBe(true);
    expect(ehMes("2026-13")).toBe(false);
    expect(ehMes("2026-00")).toBe(false);
    expect(ehMes("2026-1")).toBe(false);
  });
  it("competência guardada é o primeiro dia", () => {
    expect(ehPrimeiroDiaDoMes("2026-12-01")).toBe(true);
    expect(ehPrimeiroDiaDoMes("2026-13-01")).toBe(false);
    expect(ehPrimeiroDiaDoMes("2026-12-02")).toBe(false);
  });
  it("horário vai de 00:00 a 23:59", () => {
    for (const h of ["00:00", "08:30", "23:59"]) expect(ehHorario(h)).toBe(true);
    for (const h of ["24:00", "25:10", "12:60", "8:30", "12:30:00", ""]) expect(ehHorario(h)).toBe(false);
  });
});

describe("hoje em São Paulo", () => {
  it("depois das 21h daqui o servidor já está no dia seguinte, e o dia continua o de cá", () => {
    const vinteDuasHoras = new Date("2026-12-23T01:00:00Z"); // 22h de 22/12 em São Paulo
    expect(vinteDuasHoras.toISOString().slice(0, 10)).toBe("2026-12-23");
    expect(hojeBrasil(vinteDuasHoras)).toBe("2026-12-22");
    expect(diasAtras(1, vinteDuasHoras)).toBe("2026-12-21");
  });
  it("na virada do mês e do ano", () => {
    const reveillon = new Date("2027-01-01T02:59:59Z");
    expect(hojeBrasil(reveillon)).toBe("2026-12-31");
    expect(mesBrasil(reveillon)).toBe("2026-12");
    expect(hojeBrasil(new Date("2027-01-01T03:00:00Z"))).toBe("2027-01-01");
  });
  it("dia de um instante gravado no banco", () => expect(diaBrasil("2026-12-23T02:30:00+00:00")).toBe("2026-12-22"));
});

describe("contas de calendário", () => {
  it("soma dias passando por mês, ano e bissexto", () => {
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDias("2028-02-28", 1)).toBe("2028-02-29");
    expect(somarDias("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("conta dias, com sinal", () => {
    expect(diasEntre("2026-12-01", "2026-12-31")).toBe(30);
    expect(diasEntre("2026-12-31", "2026-12-01")).toBe(-30);
  });
  it("último dia do mês e soma de meses", () => {
    expect(ultimoDiaDoMes("2026-02")).toBe("2026-02-28");
    expect(ultimoDiaDoMes("2028-02-10")).toBe("2028-02-29");
    expect(somarMeses("2026-12", 1)).toBe("2027-01");
    expect(somarMeses("2026-01", -13)).toBe("2024-12");
  });
});

describe("dia e hora de São Paulo → instante", () => {
  it("hoje são três horas", () => expect(instanteBrasil("2026-12-22", "08:30")).toBe("2026-12-22T11:30:00.000Z"));
  it("com horário de verão (existiu até 2019) são duas", () => {
    expect(instanteBrasil("2018-12-22", "08:30")).toBe("2018-12-22T10:30:00.000Z");
    expect(instanteBrasil("2019-02-17", "12:00")).toBe("2019-02-17T15:00:00.000Z"); // o verão acabou na virada deste dia
  });
  it("o fim do período é o começo do dia seguinte: o último segundo do dia entra", () => {
    const { inicio, fim } = limitesDoPeriodo("2026-12-22", "2026-12-22");
    const ultimoSegundo = "2026-12-23T02:59:59.700Z"; // 23:59:59,7 de 22/12
    expect(inicio).toBe("2026-12-22T03:00:00.000Z");
    expect(ultimoSegundo >= inicio && ultimoSegundo < fim).toBe(true);
    expect(limitesDoMes("2026-02")).toEqual({ inicio: "2026-02-01T03:00:00.000Z", fim: "2026-03-01T03:00:00.000Z" });
  });
});

describe("lerPeriodo", () => {
  const padrao = { de: "2026-12-01", ate: "2026-12-22" };
  it("sem nada na URL vale o padrão, sem aviso", () => expect(lerPeriodo(undefined, undefined, padrao)).toEqual({ ...padrao, aviso: null }));
  it("período certo passa como veio", () => expect(lerPeriodo("2026-11-01", "2026-11-30", padrao)).toEqual({ de: "2026-11-01", ate: "2026-11-30", aviso: null }));
  it("31 de fevereiro não vira filtro e a pessoa fica sabendo", () => {
    const p = lerPeriodo("2026-02-31", "2026-12-10", padrao);
    expect(p.de).toBe("2026-12-01");
    expect(p.aviso).toMatch(/data inicial não existe/);
  });
  it("início depois do fim", () => {
    expect(lerPeriodo("2026-12-20", "2026-12-10", padrao)).toMatchObject({ de: "2026-12-01", ate: "2026-12-10" });
    expect(lerPeriodo("2026-12-20", "2026-11-10", padrao)).toMatchObject({ de: "2026-11-10", ate: "2026-11-10" });
    expect(lerPeriodo("2026-12-20", "2026-12-10", padrao).aviso).toMatch(/depois da final/);
  });
});
