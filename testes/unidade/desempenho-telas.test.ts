// Telas que demoravam: leem só o que mostram, e nenhuma falha vira zero.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
const { listarEnvios, TAMANHO_PAGINA_ENVIOS } = await import("@/lib/conciliacao/omie-envio");
const fct = await import("@/lib/conciliacao/regras");
const gi = await import("@/lib/conciliacao-gi/regras");
const { resumoDoPeriodo } = await import("@/lib/data/conciliacao");
const { checklistsParaConfirmar } = await import("@/lib/data/coordenacao");

type Cliente = Parameters<typeof listarEnvios>[0];
const usar = (o: Opcoes) => (banco.atual = supabaseFalso(o)) as unknown as Cliente;
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("envios ao Omie", () => {
  const lotes = Array.from({ length: 120 }, (_, i) => ({ lote: `l${i}`, quando: "2026-12-01T10:00:00Z", por: null, via: "api", arquivo_id: null, arquivo: null, qtd: 2, valor: "10.50", filiais: [1], empresa: "varela", total: 120 }));
  const rpc = { conc_envios_lotes: (a: Linha) => lotes.slice(Number(a.p_pular), Number(a.p_pular) + Number(a.p_limite)) };
  it("traz uma página por vez, com o total", async () => {
    const r = await listarEnvios(usar({ rpc }), 3);
    expect([r.lotes.length, r.lotes[0].lote, r.lotes[0].valor, r.total, r.pagina, r.paginas]).toEqual([120 - 2 * TAMANHO_PAGINA_ENVIOS, "l100", 10.5, 120, 3, 3]);
  });
  it("página que não existe mais volta para a primeira", async () => {
    const r = await listarEnvios(usar({ rpc }), 9);
    expect([r.pagina, r.lotes[0].lote, r.total]).toEqual([1, "l0", 120]);
  });
  it("sem nenhum envio", async () => expect(await listarEnvios(usar({ rpc: { conc_envios_lotes: () => [] } }), 1)).toEqual({ lotes: [], total: 0, pagina: 1, paginas: 1 }));
});

describe.each([["FCT", fct.previaPendencias, "conc_"], ["GI", gi.previaPendencias, "gi_conc_"]] as const)("regras automáticas (%s)", (_, previa, pre) => {
  const pendencias = Array.from({ length: 1001 }, (_, i) => ({ chave: `c${String(i).padStart(5, "0")}`, status: i < 1000 ? "pendente" : "resolvido", auto: i === 1000, regra_id: i === 1000 ? "r1" : null, conciliacao_id: "x", beneficiario: "FICTÍCIO", valor: 10, problema: "SO_DDA", filial: 1 }));
  it("sem regra de pendência só conta: não lê as contas da conciliação", async () => {
    const lidas: string[] = [];
    const db = usar({ tabelas: { [`${pre}pendencias`]: pendencias, [`${pre}itens`]: [] }, falhar: (c) => void lidas.push(c.tabela) });
    const r = await previa(db, []);
    expect([r.abertas, [...r.tratadas]]).toEqual([1000, [["r1", 1]]]);
    expect(lidas).not.toContain(`${pre}itens`);
  });
  it("falha na contagem aparece, não vira zero", async () => {
    await expect(previa(usar({ tabelas: { [`${pre}pendencias`]: pendencias }, falhar: () => "tempo esgotado" }), [])).rejects.toThrow("tempo esgotado");
  });
});

describe("resumo da conciliação", () => {
  const item = (i: number, enviado: boolean) => ({ id: String(i).padStart(6, "0"), conciliacao_id: "c", vencimento: "2027-01-10", desconto: { valor: 1, noVencimento: true }, enviado_em: enviado ? "2026-12-20T10:00:00Z" : null, dados: {} });
  const conc_itens = Array.from({ length: 1501 }, (_, i) => item(i, i >= 2));
  const rpc = { conc_resumo_periodo: () => [{ filial: 1, grupo: "exato", qtd: 1501, valor: 100, qtd_aberto: 2, valor_aberto: 5 }] };
  it("soma os descontos além das 1.000 linhas e separa o que ainda falta enviar", async () => {
    usar({ tabelas: { conc_itens }, rpc });
    const r = await resumoDoPeriodo("c");
    expect([r.desconto.noVencimento.qtd, r.aberto.descontoNoVencimento, r.bateu, r.aberto.exato]).toEqual([1501, 2, 1501, 2]);
  });
  it("leitura de desconto ou de boleto fora do padrão que falha interrompe", async () => {
    for (const contagem of [false, true]) {
      usar({ tabelas: { conc_itens }, rpc, falhar: (c) => (c.tabela === "conc_itens" && c.contagem === contagem ? "tempo esgotado" : undefined) });
      await expect(resumoDoPeriodo("c")).rejects.toThrow("tempo esgotado");
    }
  });
});

it("checklists para confirmar: falha não vira 'nenhum'", async () => {
  usar({ tabelas: { coord_checklists: [] }, falhar: () => "tempo esgotado" });
  await expect(checklistsParaConfirmar("eu")).rejects.toThrow("tempo esgotado");
});
