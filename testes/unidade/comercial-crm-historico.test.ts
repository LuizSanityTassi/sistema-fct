import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({
  admin: null as unknown,
  depois: [] as (() => Promise<unknown>)[],
  importar: (() => Promise.resolve({})) as unknown as (dia: string, prazo: number | undefined) => Promise<unknown>,
  chave: (() => "chave") as () => string | null,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (f: () => Promise<unknown>) => void t.depois.push(f) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.admin }));
vi.mock("@/lib/integracoes/segredos", () => ({ chaveBunkerServico: async () => t.chave() }));
vi.mock("@/lib/crm/bunker-api", async (original) => ({
  ...(await original<typeof import("@/lib/crm/bunker-api")>()),
  importarDiaBunker: (_c: unknown, _k: string, dia: string, _q: string, prazo?: number) => t.importar(dia, prazo),
}));

import { GET as diario } from "@/app/api/cron/crm-bunker/route";
import { GET as historico } from "@/app/api/cron/crm-bunker-historico/route";

const SEGREDO = "segredo-da-vercel-para-o-teste";
const chamar = (rota: (r: Request) => Promise<Response>) => rota(new Request("https://portal.teste/api/cron/x", { headers: { authorization: `Bearer ${SEGREDO}` } }));
const MINUTO = 60_000;

let config: Linha;
let rodadas: Linha[];
const valor = () => config.valor as { ligado: boolean; proximo: string; ate: string; em_andamento?: string | null; feitos: number; erros: string[]; tentativas?: Record<string, number> };
const br = (d: string) => d.split("-").reverse().join("/");
const certo = (dia: string) => ({ dia, ok: true, mensagem: `${br(dia)}: gravado.` });
const errado = (dia: string) => ({ dia, ok: false, mensagem: `${br(dia)}: o Bunker não respondeu.` });

function montar(v: Linha = {}, o: Partial<Opcoes> = {}) {
  config = { chave: "crm_cesta_historico", atualizado_em: "2026-12-22T09:00:00+00:00", valor: { ligado: true, proximo: "2026-11-30", ate: "2026-11-27", feitos: 0, erros: [], ...v } };
  rodadas = [];
  t.admin = supabaseFalso({
    ...o,
    tabelas: { sistema_config: [config], robo_execucoes: rodadas },
    rpc: { robo_execucao_abrir: (a) => (rodadas.push({ id: `r${rodadas.length + 1}`, rotina: a.p_rotina, situacao: "rodando" }), `r${rodadas.length}`) },
  });
}
/** A chamada do banco e o trabalho que fica para depois da resposta. */
async function rodada() {
  const r = await chamar(historico);
  for (const f of t.depois.splice(0)) await f();
  return r;
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SEGREDO);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T10:00:00Z") });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  t.depois = [];
  t.chave = () => "chave";
  montar();
});

describe("histórico do CRM", () => {
  it("dia que trava a função não prende a fila: a rodada seguinte segue, e ele volta no fim, até 3 vezes", async () => {
    const buscados: string[] = [];
    // o dia 30 nunca devolve resposta (a função é cortada em 300 s)
    t.importar = (dia) => {
      buscados.push(dia);
      return dia === "2026-11-30" ? new Promise(() => {}) : Promise.resolve(certo(dia));
    };
    for (let i = 0; i < 10; i++) {
      const r = await chamar(historico);
      expect(r.status).toBeLessThan(300);
      const f = t.depois.shift();
      if (f) await Promise.race([f(), new Promise((ok) => setTimeout(ok, 20))]);
      vi.setSystemTime(Date.now() + 5 * MINUTO);
    }
    expect(buscados.filter((d) => d === "2026-11-30")).toHaveLength(3);
    expect(buscados.filter((d) => d !== "2026-11-30")).toEqual(["2026-11-29", "2026-11-28", "2026-11-27"]);
    expect(valor()).toMatchObject({ ligado: false, feitos: 3 });
    expect(valor().erros).toHaveLength(1);
    expect(valor().erros[0]).toContain("30/11/2026");
  });

  it("conta a tentativa antes de buscar o dia", async () => {
    let antes: unknown;
    t.importar = async (dia) => {
      antes ??= structuredClone(valor());
      return certo(dia);
    };
    await rodada();
    expect(antes).toMatchObject({ proximo: "2026-11-29", tentativas: { "2026-11-30": 1 } });
  });

  it("dia com erro volta depois de acabar a fila, e o robô não se desliga enquanto houver dia faltando", async () => {
    let falhou = false;
    const buscados: string[] = [];
    t.importar = async (dia) => {
      buscados.push(dia);
      if (dia !== "2026-11-29" || falhou) return certo(dia);
      falhou = true;
      return errado(dia);
    };
    await rodada();
    expect(valor()).toMatchObject({ ligado: true, tentativas: { "2026-11-29": 1 } });
    await rodada();
    expect(buscados).toEqual(["2026-11-30", "2026-11-29", "2026-11-28", "2026-11-27", "2026-11-29"]);
    expect(valor()).toMatchObject({ ligado: false, feitos: 4, erros: [], em_andamento: null });
    expect(Object.keys(valor().tentativas ?? {})).toEqual([]);
  });

  it("dia gravado incompleto também volta", async () => {
    const vezes: Record<string, number> = {};
    t.importar = async (dia) => {
      vezes[dia] = (vezes[dia] ?? 0) + 1;
      return { ...certo(dia), incompleto: dia === "2026-11-28" && vezes[dia] === 1 };
    };
    for (let i = 0; i < 3; i++) await rodada();
    expect(vezes["2026-11-28"]).toBe(2);
    expect(valor()).toMatchObject({ ligado: false, erros: [] });
  });

  it("cada dia recebe um prazo menor que os 300 s da função", async () => {
    const prazos: number[] = [];
    const comeco = Date.now();
    t.importar = async (dia, prazo) => {
      prazos.push((prazo ?? Infinity) - comeco);
      vi.setSystemTime(Date.now() + MINUTO);
      return certo(dia);
    };
    await rodada();
    expect(prazos.length).toBeGreaterThan(1);
    expect(Math.max(...prazos)).toBeLessThan(285_000);
  });

  it("não começa dia que não cabe no tempo que resta", async () => {
    const buscados: string[] = [];
    t.importar = async (dia) => {
      buscados.push(dia);
      vi.setSystemTime(Date.now() + 160_000);
      return certo(dia);
    };
    await rodada();
    expect(buscados).toEqual(["2026-11-30"]);
    expect(valor().proximo).toBe("2026-11-29");
  });

  it("duas chamadas juntas: só uma trabalha", async () => {
    t.importar = async (dia) => certo(dia);
    const r = await Promise.all([chamar(historico), chamar(historico)]);
    expect(t.depois).toHaveLength(1);
    expect(r.map((x) => x.status).toSorted()).toEqual([200, 202]);
  });

  it("não conseguir ler a configuração não apaga a configuração", async () => {
    let leituras = 0;
    montar({}, { falhar: (c) => (c.tabela === "sistema_config" && c.operacao === "ler" && ++leituras > 1 ? "falhou" : undefined) });
    t.importar = async (dia) => certo(dia);
    await rodada().catch(() => {});
    expect(valor()).toMatchObject({ ligado: true, ate: "2026-11-27" });
    expect(valor().proximo).toBeTruthy();
  });

  it("o fim mudado pela pessoa no meio da rodada vale", async () => {
    t.importar = async (dia) => {
      if (dia === "2026-11-30") Object.assign(config, { valor: { ...valor(), ate: "2026-11-29" }, atualizado_em: "2026-12-22T10:00:30+00:00" });
      return certo(dia);
    };
    await rodada();
    expect(valor()).toMatchObject({ ligado: false, ate: "2026-11-29", proximo: "2026-11-28", feitos: 2 });
  });

  it("desligado, ou com outra rodada em andamento, não faz nada", async () => {
    montar({ ligado: false });
    expect(await (await rodada()).json()).toEqual({ pulado: "histórico desligado" });
    montar({ em_andamento: new Date(Date.now() - MINUTO).toISOString() });
    expect(await (await rodada()).json()).toEqual({ pulado: "outra rodada em andamento" });
    expect(rodadas).toEqual([]);
  });

  it("deixa registro da rodada", async () => {
    t.importar = async (dia) => (dia === "2026-11-29" ? errado(dia) : certo(dia));
    await rodada();
    expect(rodadas).toEqual([expect.objectContaining({ rotina: "crm-bunker-historico", situacao: "parcial" })]);
    expect(rodadas[0].resumo).toContain("29/11/2026");
  });
});

describe("CRM do dia", () => {
  it("busca ontem primeiro e depois anteontem, com prazo, e deixa registro", async () => {
    const pedidos: [string, boolean][] = [];
    const comeco = Date.now();
    t.importar = async (dia, prazo) => (pedidos.push([dia, !!prazo && prazo - comeco < 285_000]), certo(dia));
    const r = await chamar(diario);
    expect(r.status).toBe(200);
    expect(pedidos).toEqual([["2026-12-21", true], ["2026-12-20", true]]);
    expect(rodadas).toEqual([expect.objectContaining({ rotina: "crm-bunker", situacao: "ok" })]);
  });

  it("um dia com erro é parcial; os dois, erro", async () => {
    t.importar = async (dia) => (dia === "2026-12-20" ? errado(dia) : certo(dia));
    expect((await chamar(diario)).status).toBe(200);
    t.importar = async (dia) => errado(dia);
    expect((await chamar(diario)).status).toBe(500);
    expect(rodadas.map((x) => x.situacao)).toEqual(["parcial", "erro"]);
  });

  it("sem a chave é pulada; não conseguir ler a chave é erro", async () => {
    t.chave = () => null;
    const r = await chamar(diario);
    expect([r.status, Object.keys(await r.json())]).toEqual([200, ["pulado"]]);
    t.chave = () => {
      throw new Error("Não consegui ler as integrações: timeout");
    };
    expect((await chamar(diario)).status).toBe(500);
    expect(rodadas.map((x) => x.situacao)).toEqual(["pulada", "erro"]);
  });
});
