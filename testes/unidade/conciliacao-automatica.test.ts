// Conciliação automática em partes: cada chamada faz as faixas que cabem no tempo da Vercel e a seguinte continua dali, sem repetir
// faixa, sem misturar com outra rodada e sem travar numa faixa que estourou o tempo.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ feitas: [] as { filMin: number; trierIds: string[]; ddaIds: string[] }[], demora: {} as Record<number, number>, falha: {} as Record<number, string>, admin: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.admin }));
vi.mock("@/lib/data/conciliacao", () => ({ montarMapaFiliais: async () => ({ porCnpj: new Map() }) }));
vi.mock("@/lib/conciliacao/servico", () => ({
  guardarArquivo: async () => ({ ok: false, mensagem: "não era para buscar o Trier neste teste" }),
  executarConciliacao: async (_c: unknown, _u: unknown, p: { filMin: number; trierIds: string[]; ddaIds: string[] }) => {
    vi.setSystemTime(Date.now() + (t.demora[p.filMin] ?? 1) * 1000);
    if (t.falha[p.filMin]) throw new Error(t.falha[p.filMin]);
    t.feitas.push(p);
    return { id: `c${p.filMin}`, avisos: [], pctBateu: 0.9, pendencias: { novas: 1, resolvidasAuto: 2 } };
  },
}));

import { GET as continua } from "@/app/api/cron/conciliacao-continua/route";
import { continuarConciliacaoAutomatica, lerUltimaAutomatica, rodarConciliacaoAutomatica, type ResultadoAutomatica } from "@/lib/conciliacao/automatica";

type Cliente = Parameters<typeof lerUltimaAutomatica>[0];
const cred = { url: "http://trier.teste/", usuario: "robo", senha: "teste", origem: "sistema" } as Parameters<typeof rodarConciliacaoAutomatica>[1];
const N = "Um (301–504)", V = "Dois (1–112)", I = "Três (201–205)";
let config: Linha[];
let rodadas: Linha[];
let c: Cliente;
const guardado = () => config.find((l) => l.chave === "automatica")?.valor as ResultadoAutomatica;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T12:10:00Z") });
  for (const m of ["error", "log"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  vi.stubEnv("CRON_SECRET", "segredo-da-vercel-para-o-teste");
  t.feitas = [];
  t.demora = {};
  t.falha = {};
  rodadas = [];
  config = [{ chave: "faixas", valor: [{ nome: "Um", min: 301, max: 504 }, { nome: "Dois", min: 1, max: 112 }, { nome: "Três", min: 201, max: 205 }] }];
  const dda = (id: string, filial: number) => ({ id, tipo: "dda_planilha", filial, enviado_em: "2026-12-29T10:00:00Z", arquivado_em: null, origem: "manual", meta: { vencFim: "2027-02-01", qtd: 5 } });
  c = supabaseFalso({
    tabelas: {
      conc_config: config, robo_execucoes: rodadas, sistema_config: [],
      conc_arquivos: [dda("d301", 301), dda("d1", 1), dda("d201", 201), { id: "trier1", nome: "Trier.xlsx", tipo: "trier", origem: "robo_trier", enviado_em: "2026-12-29T11:30:00Z", arquivado_em: null, meta: {} }],
    },
    unicos: { conc_config: [["chave"]] },
    rpc: { robo_execucao_abrir: (a) => (rodadas.push({ id: `r${rodadas.length + 1}`, rotina: a.p_rotina, situacao: "rodando" }), `r${rodadas.length}`) },
  }) as unknown as Cliente;
  t.admin = c;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const rodar = (forcar = false) => rodarConciliacaoAutomatica(c, cred, { userId: null, forcar });
const continuar = () => continuarConciliacaoAutomatica(c, { userId: null });

it("cabendo tudo, faz as três faixas numa chamada e não deixa nada para continuar", async () => {
  const r = await rodar();
  expect(r.faixas.map((f) => f.id)).toEqual(["c301", "c1", "c201"]);
  expect(guardado()).toMatchObject({ faltam: [], emCurso: null });
  expect(await continuar()).toBeNull();
});

it("faixa demorada: para, guarda o que fez e a chamada seguinte continua com o mesmo Trier, sem repetir faixa", async () => {
  t.demora = { 301: 100, 1: 170 };
  expect((await rodar()).faltam).toEqual([V, I]);
  expect(guardado().faixas.map((f) => f.faixa)).toEqual([N]);
  expect((await continuar())?.faltam).toEqual([I]);
  expect((await continuar())?.faltam).toEqual([]);
  expect(t.feitas.map((f) => [f.filMin, f.trierIds, f.ddaIds])).toEqual([[301, ["trier1"], ["d301"]], [1, ["trier1"], ["d1"]], [201, ["trier1"], ["d201"]]]);
  expect(guardado()).toMatchObject({ faixas: [{ id: "c301" }, { id: "c1" }, { id: "c201" }], faltam: [], ms: 271_000 });
  expect(await continuar()).toBeNull();
});

it("chamada encerrada no meio de uma faixa: espera o prazo dela, marca o erro e faz as outras", async () => {
  t.demora = { 301: 100 };
  await rodar();
  Object.assign(guardado(), { emCurso: { faixa: V, desde: new Date().toISOString() } });
  expect(await continuar()).toBeNull(); // pode estar rodando ainda
  expect(await rodar(true)).toMatchObject({ pulado: expect.stringContaining("rodando agora") });
  expect(guardado().faltam).toEqual([V, I]); // o aviso não apaga a rodada em curso
  vi.setSystemTime(Date.now() + 340_000);
  expect((await continuar())?.faixas).toMatchObject([{ id: "c301" }, { faixa: V, erro: expect.stringContaining("passou do tempo") }, { id: "c201" }]);
  expect(t.feitas.map((f) => f.filMin)).toEqual([301, 201]);
});

it("erro numa faixa não segura as outras; rodada de ontem não é continuada", async () => {
  t.falha = { 1: "Storage fora do ar" };
  expect((await rodar()).faixas).toMatchObject([{ id: "c301" }, { faixa: V, erro: "Storage fora do ar" }, { id: "c201" }]);
  Object.assign(guardado(), { faltam: [I], quando: "2026-12-28T12:10:00Z" });
  expect(await continuar()).toBeNull();
});

it("rodada que ficou pela metade não conta como feita: a da tarde roda mesmo sem arquivo novo", async () => {
  t.demora = { 301: 100 };
  await rodar();
  vi.setSystemTime(new Date("2026-12-29T13:20:00Z"));
  t.demora = {};
  expect((await rodar()).faixas).toHaveLength(3);
  expect(await rodar()).toMatchObject({ pulado: expect.stringContaining("Nada novo do banco") });
});

it("a rota só registra rodada quando há o que continuar", async () => {
  const chamar = async () => (await continua(new Request("https://portal.teste/api/cron/x", { headers: { authorization: "Bearer segredo-da-vercel-para-o-teste" } }))).json();
  expect(await chamar()).toEqual({ nada: true });
  expect(rodadas).toEqual([]);
  t.demora = { 301: 100 };
  await rodar();
  expect(await chamar()).toMatchObject({ faltam: [] });
  expect(rodadas).toMatchObject([{ rotina: "conciliacao", situacao: "ok", detalhes: { registros: { processados: 3, erros: 0 } } }]);
  expect((await continua(new Request("https://portal.teste/api/cron/x"))).status).toBeGreaterThanOrEqual(401);
});
