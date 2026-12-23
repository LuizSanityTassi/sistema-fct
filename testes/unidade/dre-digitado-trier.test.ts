// DRE: o que vale × o número do Trier. O banco (função do robô, histórico e volta ao automático) está em testes/banco/financeiro-a-dre.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown, sessao: { id: "eu", papel: "contador" } as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/session", () => ({ SEM_PERMISSAO: "sem permissão", sessaoPara: async () => estado.sessao }));
import { voltarAoTrier } from "@/app/(app)/financeiro/dre/actions";
import { conferenciaTrier } from "@/lib/data/dre-trier";

const LOJA = "00000000-0000-4000-8000-0000000000f1";
const OUTRA = "00000000-0000-4000-8000-0000000000f2";
const lido = (branch_id: string, linha: string, valor: number, l: Linha = {}) => ({ empresa: "EMPRESA", branch_id, competencia: "2026-10-01", linha, valor, lido_em: "2026-11-01T12:00:00Z", ...l });
const naDre = (branch_id: string, linha: string, valor: number, l: Linha = {}) => ({ id: `${branch_id}${linha}${valor}`, empresa: "EMPRESA", branch_id, competencia: "2026-10-01", linha, valor, manual: true, origem: "trier", ...l });
const evento = (tipo: string, antes: number, l: Linha = {}) => ({ quando: "2026-11-02T12:00:00Z", quem: "Pessoa Fictícia", tipo, branch_id: LOJA, competencia: "2026-10-01", linha: "vendas", antes, depois: null, conta: null, motivo: null, ...l });
const usar = (dre_trier_valores: Linha[], dre_contabil: Linha[], historico: Linha[] = []) => void (estado.banco = supabaseFalso({ tabelas: { dre_trier_valores, dre_contabil, dre_filiais_bloqueadas: [] }, rpc: { dre_historico: () => historico } }));
const situacoes = async () => (await conferenciaTrier(["EMPRESA"], ["2026-10"])).map((c) => [c.linha, c.origem, c.vale, c.situacao]);

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("comparação", () => {
  it("separa igual, digitado diferente, célula sem valor e valor da planilha", async () => {
    usar(
      [lido(LOJA, "vendas", 300), lido(LOJA, "custo_mercadoria", -200), lido(LOJA, "devolucoes", -9), lido(OUTRA, "vendas", 50)],
      [naDre(LOJA, "vendas", 280, { origem: null }), naDre(LOJA, "custo_mercadoria", -200), naDre(OUTRA, "vendas", 40, { origem: null, manual: false })],
    );
    expect(await situacoes()).toEqual([["custo_mercadoria", "trier", -200, "igual"], ["devolucoes", "vazio", null, "diferente"], ["vendas", "digitado", 280, "diferente"], ["vendas", "outra", 40, "diferente"]]);
  });
  it("mostra o digitado que o robô trocou, até alguém decidir", async () => {
    usar([lido(LOJA, "vendas", 300)], [naDre(LOJA, "vendas", 300)], [evento("trier", 280)]);
    expect((await situacoes())[0][3]).toBe("trocada");
    usar([lido(LOJA, "vendas", 300)], [naDre(LOJA, "vendas", 300)], [evento("voltou_ao_trier", 280), evento("trier", 280)]);
    expect((await situacoes())[0][3]).toBe("igual");
    // o robô trocou um digitado que já era igual: não há conflito
    usar([lido(LOJA, "vendas", 300)], [naDre(LOJA, "vendas", 300)], [evento("trier", 300)]);
    expect((await situacoes())[0][3]).toBe("igual");
  });
  it("filial fora da DRE não aparece como diferença", async () => {
    estado.banco = supabaseFalso({ tabelas: { dre_trier_valores: [lido(LOJA, "vendas", 300), lido(OUTRA, "vendas", 50)], dre_contabil: [naDre(LOJA, "vendas", 300)], dre_filiais_bloqueadas: [{ branch_id: OUTRA }] }, rpc: { dre_historico: () => [] } });
    expect((await conferenciaTrier(["EMPRESA"], ["2026-10"])).map((c) => c.filial)).toEqual([LOJA]);
  });
  it("histórico que não abre vira erro, não uma lista sem histórico", async () => {
    estado.banco = supabaseFalso({ tabelas: { dre_trier_valores: [lido(LOJA, "vendas", 300)], dre_contabil: [], dre_filiais_bloqueadas: [] }, rpc: { dre_historico: () => { throw new Error("tempo esgotado"); } } });
    await expect(conferenciaTrier(["EMPRESA"], ["2026-10"])).rejects.toThrow();
  });
});

describe("voltar ao número do Trier", () => {
  const pedido = (extra: Record<string, string> = {}) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ empresa: "EMPRESA", filial: LOJA, mes: "2026-10", linha: "vendas", motivo: "conferido no relatório", ...extra })) fd.set(k, v);
    return voltarAoTrier({}, fd);
  };
  it("só venda, custo e devolução, com motivo", async () => {
    const chamadas: Linha[] = [];
    estado.banco = supabaseFalso({ rpc: { dre_voltar_ao_trier: (a) => (chamadas.push(a), 300) } });
    expect((await pedido({ motivo: "ok" })).erro).toMatch(/motivo/);
    expect((await pedido({ linha: "depreciacao" })).erro).toMatch(/não encontrado/);
    expect((await pedido({ mes: "2026-13" })).erro).toMatch(/não encontrado/);
    expect(chamadas).toEqual([]);
    expect((await pedido()).ok).toMatch(/voltou ao número do Trier/);
    expect(chamadas).toEqual([{ p_empresa: "EMPRESA", p_competencia: "2026-10-01", p_branch: LOJA, p_linha: "vendas", p_motivo: "conferido no relatório" }]);
  });
});
