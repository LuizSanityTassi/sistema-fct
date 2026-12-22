// Robôs do a pagar, do caixa do Omie e das retiradas do Trier: toda rodada deixa registro de como terminou, e a resposta para quem
// chama continua a mesma.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

type Parte = { pendentes: number; feitos: string[]; erros: string[] };
const t = vi.hoisted(() => ({
  admin: null as unknown,
  depois: [] as (() => Promise<unknown>)[],
  caixa: (() => ({ pendentes: 0, feitos: [], erros: [] })) as () => Parte,
  encargos: (() => ({ pendentes: 0, feitos: [], erros: [] })) as () => Parte,
  retiradas: (() => ({})) as () => object,
  cred: {} as object,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (f: () => Promise<unknown>) => void t.depois.push(f) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.admin }));
vi.mock("@/lib/financeiro/caixa-omie", async (original) => ({ ...(await original<typeof import("@/lib/financeiro/caixa-omie")>()), coletarCaixaOmie: async () => t.caixa() }));
vi.mock("@/lib/financeiro/encargos-omie", async (original) => ({ ...(await original<typeof import("@/lib/financeiro/encargos-omie")>()), coletarEncargosOmie: async () => t.encargos() }));
vi.mock("@/lib/caixa/movimentos", async (original) => ({ ...(await original<typeof import("@/lib/caixa/movimentos")>()), coletarMovimentosCaixa: async () => t.retiradas() }));
vi.mock("@/lib/integracoes/segredos", async (original) => ({ ...(await original<typeof import("@/lib/integracoes/segredos")>()), chavesOmieServico: async () => null, credenciaisTrierServico: async () => t.cred }));

import { GET as caixaOmie } from "@/app/api/cron/caixa-omie/route";
import { GET as pagarOmie } from "@/app/api/cron/pagar-omie/route";
import { GET as retiradasTrier } from "@/app/api/cron/retiradas-trier/route";

const SEGREDO = "segredo-da-vercel-para-o-teste";
let rodadas: Linha[];

/** Chama a rota como o banco chama e roda o trabalho que ela deixou para depois da resposta. */
async function rodada(rota: (r: Request) => Promise<Response>, consulta = "") {
  const r = await rota(new Request(`https://portal.teste/api/cron/x${consulta}`, { headers: { authorization: `Bearer ${SEGREDO}` } }));
  const abertas = rodadas.length;
  for (const f of t.depois.splice(0)) await f();
  return { status: r.status, corpo: (await r.json()) as object, abertasAntesDaResposta: abertas };
}
const quebra = (texto: string) => () => {
  throw new Error(texto);
};

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SEGREDO);
  for (const m of ["error", "log"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  t.depois = [];
  rodadas = [];
  t.cred = { url: "http://trier.teste/", usuario: "robo", senha: "teste", origem: "sistema" };
  t.admin = supabaseFalso({
    tabelas: { robo_execucoes: rodadas, sistema_config: [] },
    rpc: { robo_execucao_abrir: (a) => (rodadas.push({ id: `r${rodadas.length + 1}`, rotina: a.p_rotina, situacao: "rodando" }), `r${rodadas.length}`) },
  });
});

describe("caixa do Omie", () => {
  const dias = (n: number) => Array.from({ length: n }, (_, i) => `varela 2026-12-${i + 1} (10)`);
  it.each([
    ["tudo lido", { pendentes: 2, feitos: dias(2), erros: [] }, { pendentes: 1, feitos: dias(1), erros: [] }, "ok", /^Caixa: 2 de 2 dias lidos\. Juros, multas e descontos: 1 de 1 dia lido\.$/],
    ["acabou o tempo", { pendentes: 9, feitos: dias(4), erros: [] }, { pendentes: 9, feitos: [], erros: [] }, "parcial", /4 de 9 .*0 de 9 .*próxima rodada/],
    ["parte com erro", { pendentes: 2, feitos: dias(1), erros: ["Varela 2026-12-02: deadlock detected"] }, { pendentes: 0, feitos: [], erros: [] }, "parcial", /1 de 2 .*próxima rodada/],
    ["nada deu certo", { pendentes: 2, feitos: [], erros: ["Varela: chaves da Omie não configuradas"] }, { pendentes: 0, feitos: [], erros: [] }, "erro", /0 de 2/],
    ["nada para buscar", { pendentes: 0, feitos: [], erros: [] }, { pendentes: 0, feitos: [], erros: [] }, "pulada", /já estavam guardados/],
  ])("%s", async (_, caixa, encargos, situacao, resumo) => {
    t.caixa = () => caixa;
    t.encargos = () => encargos;
    expect(await rodada(caixaOmie)).toEqual({ status: 202, corpo: { aceito: true }, abertasAntesDaResposta: 0 });
    expect(rodadas).toMatchObject([{ rotina: "caixa-omie", situacao, resumo: expect.stringMatching(resumo), terminada_em: expect.any(String) }]);
    expect(rodadas[0].resumo).not.toMatch(/deadlock/);
  });

  it("se o caixa quebrar, os juros e multas são lidos mesmo assim, e o registro guarda o motivo", async () => {
    t.caixa = quebra("tempo esgotado no banco");
    t.encargos = () => ({ pendentes: 1, feitos: dias(1), erros: [] });
    await rodada(caixaOmie);
    expect(rodadas).toMatchObject([{ situacao: "parcial", resumo: expect.stringMatching(/^Caixa: a leitura falhou\. Juros, multas e descontos: 1 de 1 dia lido\./), detalhes: { caixa: { erros: ["tempo esgotado no banco"] } } }]);
  });
});

describe("retiradas do Trier", () => {
  const r = { de: "2026-12-19", ate: "2026-12-21", pedidos: 171, gravados: 171, movimentos: 2040, faltam: 0, erros: [] as string[], ms: 1000 };
  it.each([
    ["tudo buscado", {}, "ok", /^19\/12\/2026 a 21\/12\/2026: 171 de 171 dias de loja buscados/],
    ["acabou o tempo", { gravados: 100, faltam: 71 }, "parcial", /100 de 171 .*Faltaram 71\./],
    ["parte com erro", { gravados: 170, erros: ["F1 2026-12-20: deadlock detected"] }, "parcial", /170 de 171/],
    ["nada deu certo", { gravados: 0, erros: ["F1 2026-12-20: deadlock detected"] }, "erro", /0 de 171/],
    ["nada para buscar", { pedidos: 0, gravados: 0, movimentos: 0 }, "pulada", /já estavam guardados/],
  ])("%s", async (_, muda, situacao, resumo) => {
    t.retiradas = () => ({ ...r, ...muda });
    expect(await rodada(retiradasTrier)).toEqual({ status: 200, corpo: { ok: true, de: null, ate: null }, abertasAntesDaResposta: 0 });
    expect(rodadas).toMatchObject([{ rotina: "retiradas-trier", situacao, resumo: expect.stringMatching(resumo) }]);
    expect(rodadas[0].resumo).not.toMatch(/deadlock/);
  });

  it("Trier fora do ar no meio da rodada fica registrado como erro", async () => {
    t.retiradas = quebra("o Trier não respondeu");
    await rodada(retiradasTrier);
    expect(rodadas).toMatchObject([{ situacao: "erro", resumo: "o Trier não respondeu" }]);
  });

  it("sem usuário e senha, ou sem conseguir ler, a resposta é a de sempre e a rodada fica registrada", async () => {
    t.cred = { url: "", usuario: "", senha: "", origem: null };
    expect(await rodada(retiradasTrier)).toMatchObject({ status: 200, corpo: { pulado: expect.stringMatching(/não tem usuário e senha/) } });
    t.cred = { url: "", usuario: "", senha: "", origem: null, erro: "permission denied for table" };
    expect(await rodada(retiradasTrier)).toMatchObject({ status: 503, corpo: { erro: expect.stringMatching(/Não consegui ler agora/) } });
    expect(rodadas).toMatchObject([{ situacao: "pulada" }, { situacao: "erro", resumo: expect.stringMatching(/Não consegui ler agora/) }]);
  });

  it("pedido com data errada é recusado e não conta como rodada", async () => {
    expect((await rodada(retiradasTrier, "?de=2026-02-31")).status).toBe(400);
    expect(rodadas).toEqual([]);
  });
});

it("a pagar do Omie: responde na hora, e a falha fica registrada", async () => {
  expect(await rodada(pagarOmie, "?modo=completo")).toEqual({ status: 202, corpo: { aceito: true, modo: "completo" }, abertasAntesDaResposta: 0 });
  expect(rodadas).toMatchObject([{ rotina: "pagar-omie", situacao: "erro", resumo: expect.stringMatching(/^Nada foi atualizado\. VARELA: as chaves da Omie não estão configuradas/), detalhes: { modo: "completo" } }]);
});
