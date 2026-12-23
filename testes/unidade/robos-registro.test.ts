// Conciliação, envio ao Omie, caixas, compras e avisos: toda rodada deixa registro, e o que não fez o trabalho não vira "deu certo".
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({
  admin: null as unknown, cred: {} as object, conciliacao: (() => ({})) as () => object, envio: (() => ({})) as () => object, caixa: (() => ({})) as () => object,
  espelho: (() => ({})) as () => object, importado: {} as object, ligados: true, avisos: (() => ({})) as () => object,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.admin }));
vi.mock("@/lib/integracoes/segredos", async (o) => ({ ...(await o<object>()), credenciaisTrierServico: async () => t.cred }));
vi.mock("@/lib/conciliacao/automatica", async (o) => ({ ...(await o<object>()), rodarConciliacaoAutomatica: async () => t.conciliacao() }));
vi.mock("@/lib/conciliacao/omie-envio", async (o) => ({ ...(await o<object>()), enviarExatosAutomatico: async () => t.envio() }));
vi.mock("@/lib/caixa/robo-diario", async (o) => ({ ...(await o<object>()), rodarRoboDiario: async () => t.caixa() }));
vi.mock("@/lib/conciliacao/trier-robo", async (o) => ({ ...(await o<object>()), buscarEspelhoNotasTrier: async () => t.espelho() }));
vi.mock("@/lib/compras/importar-espelho", () => ({ importarEspelhoPdf: async () => t.importado }));
vi.mock("@/lib/caixa/avisos", () => ({ avisosLigados: async () => t.ligados, enviarAvisos: async () => t.avisos() }));

import { GET as avisosCaixa } from "@/app/api/cron/avisos-caixa/route";
import { GET as caixaTrier } from "@/app/api/cron/caixa-trier/route";
import { GET as comprasTrier } from "@/app/api/cron/compras-trier/route";
import { GET as conciliacao } from "@/app/api/cron/conciliacao/route";
import { GET as omieExatos } from "@/app/api/cron/omie-exatos/route";

const SEGREDO = "segredo-da-vercel-para-o-teste";
let rodadas: Linha[];
const chamar = async (rota: (r: Request) => Promise<Response>) => {
  const r = await rota(new Request("https://portal.teste/api/cron/x", { headers: { authorization: `Bearer ${SEGREDO}` } }));
  return { status: r.status, corpo: (await r.json()) as Linha };
};
const faixa = (o: object) => ({ faixa: "Lojas", ...o });
const rodadaConc = (o: object) => () => ({ quando: "2026-12-23T12:10:00Z", manual: false, dda: 3, faixas: [], ms: 1, ...o });

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SEGREDO);
  for (const m of ["error", "log"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  rodadas = [];
  t.ligados = true;
  t.cred = { url: "http://trier.teste/", usuario: "robo", senha: "teste", origem: "sistema" };
  t.admin = supabaseFalso({
    tabelas: { robo_execucoes: rodadas, sistema_config: [], cmp_importacoes: [], conc_conciliacoes: [{ id: "c1", titulo: "Lojas", criado_em: "2026-12-23T12:00:00Z" }] },
    rpc: { robo_execucao_abrir: (a) => (rodadas.push({ id: `r${rodadas.length + 1}`, rotina: a.p_rotina, situacao: "rodando" }), `r${rodadas.length}`) },
  });
});

describe("conciliação", () => {
  it.each([
    ["todas as faixas", { faixas: [faixa({ id: "a" })] }, "ok", undefined],
    ["sem retorno do banco não é sucesso", { faixas: [faixa({ semDados: "Sem retorno do banco" })] }, "parcial", "aguardando"],
    ["uma faixa sem retorno", { faixas: [faixa({ id: "a" }), faixa({ semDados: "x" })] }, "parcial", "aguardando"],
    ["uma faixa com erro", { faixas: [faixa({ id: "a" }), faixa({ erro: "sem tempo" })] }, "parcial", undefined],
    ["Trier fora do ar", { erro: "Trier: não respondeu" }, "erro", undefined],
    ["nada novo desde a última", { pulado: "Nada novo do banco desde a rodada" }, "pulada", undefined],
    ["nenhum arquivo do banco", { dda: 0, pulado: "Nenhum retorno de DDA do banco no sistema" }, "parcial", "aguardando"],
  ])("%s", async (_, r, situacao, motivo) => {
    t.conciliacao = rodadaConc(r);
    expect(await chamar(conciliacao)).toMatchObject({ status: 200, corpo: r });
    expect(rodadas).toMatchObject([{ rotina: "conciliacao", situacao }]);
    expect((rodadas[0].detalhes as Linha).motivo).toBe(motivo);
  });
  it("sem acesso ao Trier fica como desligada", async () => {
    t.cred = { url: "", usuario: "", senha: "", origem: null };
    t.conciliacao = rodadaConc({ dda: 0, pulado: "sem usuário e senha" });
    await chamar(conciliacao);
    expect(rodadas).toMatchObject([{ situacao: "pulada", detalhes: { motivo: "desligada" } }]);
  });
});

describe("envio ao Omie", () => {
  it("diz por que segurou a conta", async () => {
    t.envio = () => ({ enviadas: 0, bloqueadas: 2, erros: 0, motivo: "segurada: já existe conta parecida na Omie" });
    expect(await chamar(omieExatos)).toMatchObject({ status: 200, corpo: { ok: true, conciliacoes: 1, enviadas: 0, bloqueadas: 2, erros: 0 } });
    expect(rodadas).toMatchObject([{ situacao: "ok", resumo: expect.stringMatching(/2 segurada\(s\).*já existe conta parecida/) }]);
  });
  it.each([[3, 1, "parcial"], [0, 1, "erro"], [2, 0, "ok"]])("%i enviadas e %i com erro: %s", async (enviadas, erros, situacao) => {
    t.envio = () => ({ enviadas, bloqueadas: 0, erros });
    await chamar(omieExatos);
    expect(rodadas).toMatchObject([{ situacao, detalhes: { registros: { processados: enviadas, erros } } }]);
  });
});

it("caixas do Trier: certo, parcial, erro e sem acesso", async () => {
  const r = { pedidos: 4, lidas: 4, caixas: 9, quebras: 1, erros: 0, faltam: 0, ms: 1, primeirosErros: [] };
  for (const o of [{}, { lidas: 3, faltam: 1 }, { lidas: 0, erros: 4, primeirosErros: ["F1: fora do ar"] }, { pulado: "já lidos" }, { pulado: "sem senha", semAcesso: true }]) {
    t.caixa = () => ({ ...r, ...o });
    await chamar(caixaTrier);
  }
  expect(rodadas.map((x) => [x.situacao, (x.detalhes as Linha).motivo])).toEqual([["ok", undefined], ["parcial", undefined], ["erro", undefined], ["pulada", undefined], ["pulada", "desligada"]]);
});

it("notas do Trier: importadas, sem nota, com erro e Trier fora do ar", async () => {
  t.espelho = () => ({ pdf: "", ms: 5 });
  t.importado = { ok: "10 notas lidas", avisos: [] };
  expect((await chamar(comprasTrier)).status).toBe(200);
  t.importado = { erro: "PDF em outro formato", avisos: [] };
  expect((await chamar(comprasTrier)).status).toBe(500);
  t.espelho = () => ({ semMovimento: true });
  expect(await chamar(comprasTrier)).toMatchObject({ status: 200, corpo: { semMovimento: true } });
  t.espelho = () => {
    throw new Error("o Trier não respondeu");
  };
  expect(await chamar(comprasTrier)).toMatchObject({ status: 500, corpo: { erro: "o Trier não respondeu" } });
  expect(rodadas.map((x) => x.situacao)).toEqual(["ok", "erro", "ok", "erro"]);
});

it("avisos de quebra: o registro não guarda o nome de quem recebe", async () => {
  t.avisos = () => ({ enviados: 2, jaAvisados: 0, falhas: [{ nome: "Pessoa Fictícia", erro: "caixa cheia" }], semResponsavel: 0, destinatarios: 3 });
  await chamar(avisosCaixa);
  t.ligados = false;
  expect(await chamar(avisosCaixa)).toMatchObject({ status: 200, corpo: { pulado: expect.any(String) } });
  expect(rodadas).toMatchObject([{ situacao: "parcial" }, { situacao: "pulada", detalhes: { motivo: "desligada" } }]);
  expect(JSON.stringify(rodadas)).not.toContain("Pessoa Fictícia");
});
