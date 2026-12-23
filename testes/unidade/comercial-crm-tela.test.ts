import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ banco: null as unknown, importar: (() => {}) as unknown as (dia: string, prazo?: number) => unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/auth/session", () => ({ SEM_PERMISSAO: "Você não tem permissão para fazer isso.", sessaoPara: async () => ({ id: "u1", nome: "Pessoa de Teste", papel: "admin" }) }));
vi.mock("@/lib/integracoes/segredos", () => ({ chaveBunker: async () => "chave" }));
vi.mock("@/lib/crm/bunker-api", async (original) => ({ ...(await original<typeof import("@/lib/crm/bunker-api")>()), importarDiaBunker: async (_c: unknown, _k: string, dia: string, _q: string, prazo?: number) => t.importar(dia, prazo) }));

import { buscarCrmBunker } from "@/app/(app)/vendas/crm/actions";
import { diasIncompletosCrm } from "@/lib/data/crm";

const usar = (tabelas: Record<string, Linha[]> = {}) => void (t.banco = supabaseFalso({ tabelas }));
const pedir = (de: string, ate: string) => {
  const fd = new FormData();
  fd.set("de", de);
  fd.set("ate", ate);
  return buscarCrmBunker({}, fd);
};
const br = (d: string) => d.split("-").reverse().join("/");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T14:00:00Z") });
  usar();
});

describe("buscar o CRM pela tela", () => {
  it("os três dias dividem o tempo da página, e o que não coube vem dito dia a dia", async () => {
    const comeco = Date.now();
    const prazos: number[] = [];
    t.importar = (dia, prazo) => {
      prazos.push((prazo ?? Infinity) - comeco);
      return dia === "2026-12-21" ? { dia, ok: false, mensagem: `${br(dia)}: não deu tempo de buscar este dia.` } : { dia, ok: true, mensagem: `${br(dia)}: 10 vendas.` };
    };
    const r = await pedir("2026-12-19", "2026-12-21");
    expect(prazos).toHaveLength(3);
    expect(Math.max(...prazos)).toBeLessThan(290_000);
    expect(r.ok).toContain("19/12/2026");
    expect(r.avisos).toEqual(["21/12/2026: não deu tempo de buscar este dia."]);
  });

  it("dia gravado pela metade aparece como aviso, não como sucesso", async () => {
    t.importar = (dia) => ({ dia, ok: true, incompleto: true, mensagem: `${br(dia)}: INCOMPLETO.` });
    const r = await pedir("2026-12-21", "2026-12-21");
    expect(r.ok).toBeUndefined();
    expect(r.avisos).toEqual(["21/12/2026: INCOMPLETO."]);
  });
});

describe("dias pela metade", () => {
  const imp = (dia: string, criado: string, resumo: Linha) => ({ id: `${dia}-${criado}`, dias: [dia], criado_em: `2026-12-${criado}T10:00:00Z`, resumo });
  it("mostra os do período, e buscar de novo tira a marca", async () => {
    usar({
      crm_importacoes: [
        imp("2026-12-10", "11", { incompleto: true, motivo: "o Bunker anunciou 5.000 vendas e entregou 4.000" }),
        imp("2026-12-11", "12", { incompleto: true, motivo: "x" }),
        imp("2026-12-11", "13", { incompleto: false }), // buscado de novo, veio inteiro
        imp("2026-12-12", "13", { conferencia: {} }), // importação antiga, sem a marca
        imp("2026-11-30", "13", { incompleto: true, motivo: "fora do período" }),
      ],
    });
    expect(await diasIncompletosCrm("2026-12-01", "2026-12-31")).toEqual([{ dia: "2026-12-10", motivo: "o Bunker anunciou 5.000 vendas e entregou 4.000" }]);
  });
  it("sem nenhum, lista vazia; consulta que falha não vira lista vazia", async () => {
    expect(await diasIncompletosCrm("2026-12-01", "2026-12-31")).toEqual([]);
    t.banco = supabaseFalso({ falhar: () => "falhou" });
    await expect(diasIncompletosCrm("2026-12-01", "2026-12-31")).rejects.toThrow("falhou");
  });
});
