import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({
  banco: null as unknown,
  depois: [] as (() => Promise<unknown>)[],
  consultar: (() => []) as unknown as (dims: string[], mes: string | undefined) => Record<string, unknown>[],
  entrar: async () => ({ token: "t" }),
  credenciais: (() => ({ email: "e", senha: "s" })) as () => unknown,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (f: () => Promise<unknown>) => void t.depois.push(f) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("@/lib/integracoes/segredos", () => ({ credenciaisClickServico: async () => t.credenciais() }));
vi.mock("@/lib/click/api", async (original) => ({
  ...(await original<typeof import("@/lib/click/api")>()),
  entrarClick: () => t.entrar(),
  tokenDoPainel: async (_s: unknown, painel: string) => ({ painelId: painel, token: "t", ultimaCarga: "2026-12-22T05:00:00Z" }),
  consultarClick: async (_p: unknown, dims: string[], _m: string[], filtro: { f_ano_mes?: string[] } = {}) => t.consultar(dims, filtro.f_ano_mes?.[0]),
}));

import { GET as rotaIndicadores } from "@/app/api/cron/click-indicadores/route";
import { GET as rotaProdutos } from "@/app/api/cron/click-produtos/route";
import { coletarClick } from "@/lib/click/coleta";
import { ultimaColetaClick } from "@/lib/data/click";

type Admin = Parameters<typeof coletarClick>[0];
const CRED = { email: "e", senha: "s" };
const SEGREDO = "segredo-da-vercel-para-o-teste";
let chamadas: { nome: string; args: Linha }[] = [];
let rodadas: Linha[] = [];

function montar(o: Opcoes = {}) {
  chamadas = [];
  rodadas = [];
  const anota = (nome: string) => (args: Linha) => (chamadas.push({ nome, args }), 1);
  t.banco = supabaseFalso({
    ...o,
    tabelas: { click_coletas: [], robo_execucoes: rodadas, branches: [{ id: "b1", codigo: "F001", cidade: "Criciúma", ativo: true }, { id: "tlv", codigo: "TLV-CRICIUMA", cidade: "Criciúma", ativo: true }], ...o.tabelas },
    rpc: {
      click_gravar_mes: anota("mes"),
      click_gravar_tele: anota("tele"),
      click_gravar_estoque: anota("estoque"),
      robo_execucao_abrir: (a) => (rodadas.push({ id: `r${rodadas.length + 1}`, rotina: a.p_rotina }), `r${rodadas.length}`),
      ...o.rpc,
    },
  });
  return t.banco as Admin;
}
const gravou = (nome: string) => chamadas.filter((c) => c.nome === nome);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T14:00:00Z") });
  vi.stubEnv("CRON_SECRET", SEGREDO);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  t.depois = [];
  t.entrar = async () => ({ token: "t" });
  t.credenciais = () => CRED;
  t.consultar = () => [];
});

describe("Atualizado em, nos Indicadores", () => {
  const coleta = (hora: string, extra: Linha) => ({ id: hora, iniciado_em: `2026-12-22T${hora}:00Z`, terminado_em: `2026-12-22T${hora}:30Z`, ok: true, mensagem: "certo", carga_click: null, resumo: {}, ...extra });

  it("indicadores certos às 7h, com erro às 8h, produtos certos às 9h: vale 7h, com o aviso da falha das 8h", async () => {
    montar({ tabelas: { click_coletas: [coleta("07:00", {}), coleta("08:00", { ok: false, mensagem: "O Click recusou o login." }), coleta("09:00", { resumo: { tipo: "produtos" } })] } });
    expect(await ultimaColetaClick()).toMatchObject({ boa: { terminado_em: "2026-12-22T07:00:30Z" }, falha: { em: "2026-12-22T08:00:00Z", mensagem: "O Click recusou o login." } });
  });
  it("sem falha depois da última boa, não há aviso; a busca em andamento não é falha", async () => {
    montar({ tabelas: { click_coletas: [coleta("06:00", { ok: false }), coleta("07:00", {}), coleta("13:58", { terminado_em: null, ok: null })] } });
    expect(await ultimaColetaClick()).toMatchObject({ boa: { terminado_em: "2026-12-22T07:00:30Z" }, falha: null });
  });
  it("busca que começou e nunca terminou é falha", async () => {
    montar({ tabelas: { click_coletas: [coleta("07:00", {}), coleta("08:00", { terminado_em: null, ok: null, mensagem: null })] } });
    expect((await ultimaColetaClick()).falha).toMatchObject({ em: "2026-12-22T08:00:00Z", mensagem: expect.stringMatching(/não terminou/) });
  });
  it("só o robô de produtos rodou: não há busca dos indicadores", async () => {
    montar({ tabelas: { click_coletas: [coleta("09:00", { resumo: { tipo: "produtos" } })] } });
    expect(await ultimaColetaClick()).toEqual({ boa: null, falha: null });
  });
  it("leitura que falha não vira 'ainda sem busca'", async () => {
    montar({ falhar: (c) => (c.tabela === "click_coletas" ? "falhou" : undefined) });
    await expect(ultimaColetaClick()).rejects.toThrow("falhou");
  });
});

describe("busca dos indicadores", () => {
  const equipe = [{ vendedor_codigo: 500, nome: "VENDEDOR TESTE", equipe: "Criciúma" }];
  /** 50 filiais × 30 dias = 1.500 linhas, metade da venda no e-commerce. */
  const vendas = () => Array.from({ length: 1500 }, (_, i) => ({ data: `2026-12-${String((i % 30) + 1).padStart(2, "0")}`, branch_id: `f${Math.floor(i / 30) + 1}`, vendedor_codigo: 500, venda: 100, ecom_venda: 50, atendimentos: 10, ecom_atendimentos: 5 }));
  const filiais = () => [{ id: "tlv", codigo: "TLV-CRICIUMA", cidade: "Criciúma", ativo: true }, ...Array.from({ length: 50 }, (_, i) => ({ id: `f${i + 1}`, codigo: `F${String(i + 1).padStart(3, "0")}`, cidade: "x", ativo: true }))];

  beforeEach(() => {
    t.consultar = (dims, mes) => {
      if (mes !== "Dez/2026") return [];
      if (dims.includes("vendedor") && dims.includes("dt_movimento")) return Array.from({ length: 50 }, (_, i) => ({ dt_movimento: "30/12/2026", filial: String(i + 1), vendedor: "VENDEDOR TESTE", venda_liquida: 100, margem_bruta_rs: 40, valor_desconto: 10, qtd_clientes: 10, qtd_itens: 10 }));
      return [];
    };
  });

  it("o e-commerce sai da central também na linha 1.500 da venda do Trier", async () => {
    await coletarClick(montar({ tabelas: { vendas_televendas_vendedores: equipe, vendas_vendedor_dia: vendas(), branches: filiais() } }), CRED, { refazerMeses: 1 });
    const dias = gravou("tele")[0].args.p_dias as { filial: number; venda: number }[];
    expect(dias).toHaveLength(50);
    expect(dias.filter((d) => d.venda !== 50)).toEqual([]);
  });

  it("sem conseguir ler as filiais, o mês não é gravado com o e-commerce na central", async () => {
    let leituras = 0; // a primeira leitura de branches é a das centrais; a segunda, a da conta
    const r = await coletarClick(montar({ tabelas: { vendas_televendas_vendedores: equipe, vendas_vendedor_dia: vendas(), branches: filiais() }, falhar: (c) => (c.tabela === "branches" && ++leituras === 2 ? "falhou" : undefined) }), CRED, { refazerMeses: 1 });
    expect(gravou("tele")).toEqual([]);
    expect(r.ok).toBe(false);
  });

  it("só o estoque entrou: a busca não conta como certa", async () => {
    t.consultar = (dims) => {
      if (dims.includes("curva")) return [{ filial: "1", linha: "x", curva: "A", periodo_parado: "", est_valor: 10 }];
      if (dims.includes("exc_data_dia")) return [{ exc_data_dia: "22/12/2026" }];
      throw new Error("o Click não respondeu");
    };
    const r = await coletarClick(montar(), CRED, { refazerMeses: 1 });
    expect(r).toMatchObject({ ok: false, estoque: 1, meses: [] });
  });

  it("não conseguir contar os meses já lidos não vira 25 meses de novo", async () => {
    const r = await coletarClick(montar({ falhar: (c) => (c.tabela === "click_vendas_dia" ? "falhou" : undefined) }), CRED);
    expect(gravou("mes").map((c) => c.args.p_mes)).toEqual(["2026-12-01", "2026-11-01"]);
    expect(r.erros.join(" ")).toMatch(/meses antigos/);
  });
});

describe("rotinas do Click", () => {
  const rodar = async (rota: (r: Request) => Promise<Response>) => {
    const r = await rota(new Request("https://portal.teste/api/cron/x", { headers: { authorization: `Bearer ${SEGREDO}` } }));
    for (const f of t.depois.splice(0)) await f();
    return r;
  };
  it("deixam registro do que aconteceu", async () => {
    montar();
    expect((await rodar(rotaIndicadores)).status).toBe(200);
    t.entrar = async () => {
      throw new Error("O Click recusou o login.");
    };
    await rodar(rotaIndicadores);
    await rodar(rotaProdutos);
    expect(rodadas).toEqual([
      expect.objectContaining({ rotina: "click-indicadores", situacao: "ok" }),
      expect.objectContaining({ rotina: "click-indicadores", situacao: "erro", resumo: expect.stringContaining("recusou o login") }),
      expect.objectContaining({ rotina: "click-produtos", situacao: "erro", resumo: expect.stringContaining("recusou o login") }),
    ]);
  });
  it.each([["click-indicadores", rotaIndicadores], ["click-produtos", rotaProdutos]])("%s: sem usuário é pulada; não conseguir ler o usuário é erro", async (_, rota) => {
    montar();
    t.credenciais = () => null;
    expect(await (await rodar(rota)).json()).toEqual({ pulado: "Usuário do Click não cadastrado em Configurações → Integrações." });
    t.credenciais = () => {
      throw new Error("Não consegui ler as integrações: timeout");
    };
    expect((await rodar(rota)).status).toBe(503);
    expect(rodadas.map((r) => r.situacao)).toEqual(["pulada", "erro"]);
  });
});
