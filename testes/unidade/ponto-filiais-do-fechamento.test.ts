import { describe, expect, it } from "vitest";
import { classificarFilial, RECORTES, type FilialNoMes, type Recorte } from "@/lib/ponto/fechamento";

const filial = (o: Partial<FilialNoMes> = {}): FilialNoMes => ({ pessoas: 5, marcou: true, fechamento: null, ajustesPendentes: 0, inconsistencias: 0, marcaramSemJornada: 0, previstosSemMarcar: 0, ...o });

describe("quais filiais entram no fechamento do ponto", () => {
  it.each<[string, Partial<FilialNoMes>, string, boolean]>([
    ["marcou e está tudo certo", {}, "pronta", true],
    ["marcou e tem ajuste para decidir", { ajustesPendentes: 1, inconsistencias: 3 }, "aguardando", true],
    ["marcou e tem dia com problema", { inconsistencias: 2, marcaramSemJornada: 1 }, "inconsistencias", true],
    ["quem marcou não tem jornada", { marcaramSemJornada: 1 }, "sem_jornada", true],
    ["já fechada", { fechamento: "fechado", inconsistencias: 4 }, "fechada", true],
    ["fechada, mesmo sem nenhuma marcação", { fechamento: "fechado", marcou: false }, "fechada", true],
    ["reaberta", { fechamento: "reaberto" }, "pronta", true],
    ["ninguém marcou", { marcou: false }, "sem_marcacao", false],
    ["ninguém marcou, mas há escala: vira falta e continua fora da conta", { marcou: false, previstosSemMarcar: 2, inconsistencias: 47 }, "sem_marcacao", false],
    ["sem ninguém no quadro", { marcou: false, pessoas: 0 }, "fora", false],
  ])("%s", (_, o, situacao, entra) => {
    const c = classificarFilial(filial(o));
    expect(c).toMatchObject({ situacao, entra, reaberta: o.fechamento === "reaberto" });
    expect(c.motivo.length).toBeGreaterThan(10);
  });
  it("o motivo diz quantas pessoas, no singular e no plural", () => {
    expect(classificarFilial(filial({ marcaramSemJornada: 1 })).motivo).toBe("1 pessoa marcou ponto sem jornada: o saldo não é apurado.");
    expect(classificarFilial(filial({ marcaramSemJornada: 3 })).motivo).toBe("3 pessoas marcaram ponto sem jornada: o saldo não é apurado.");
    expect(classificarFilial(filial({ marcou: false, previstosSemMarcar: 2 })).motivo).toContain("2 pessoas com jornada ou escala");
  });
  it("os recortes fecham a conta: a fechar + fechadas = entram; entram + sem marcação + fora = cadastradas", () => {
    const todas: FilialNoMes[] = [filial(), filial({ ajustesPendentes: 1 }), filial({ fechamento: "fechado" }), filial({ fechamento: "reaberto", inconsistencias: 1 }), filial({ marcou: false }), filial({ marcou: false, pessoas: 0 }), filial({ marcaramSemJornada: 2 })];
    const n = (r: Recorte) => todas.filter((f) => RECORTES[r].testa(classificarFilial(f), f)).length;
    expect(n("a_fechar") + n("fechadas")).toBe(n("entram"));
    expect(n("entram") + n("sem_marcacao") + n("fora")).toBe(n("todas"));
    expect([n("entram"), n("reabertas"), n("prontas")]).toEqual([5, 1, 1]);
  });
});
