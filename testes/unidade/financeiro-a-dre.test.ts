import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/session", () => ({
  SEM_PERMISSAO: "Você não tem permissão para fazer isso.",
  sessaoPara: async () => ({ id: "00000000-0000-4000-8000-000000000001", nome: "Pessoa de teste", papel: "contador" }),
}));

import { lancarManual, salvarRateio } from "@/app/(app)/financeiro/dre/actions";
import { formatarMoeda } from "@/lib/formatos";

const LOJA = "00000000-0000-4000-8000-0000000000a1";
const form = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};
type Falha = { message: string; code: string };
type Rpc = Record<string, (args: Linha) => { data?: unknown; error?: Falha }>;
/** Banco falso em que cada função responde com dados ou com o erro (e o código) que o teste quiser. */
function banco(o: Opcoes, rpc: Rpc = {}) {
  const falso = supabaseFalso(o);
  const chamadas: { nome: string; args: Linha }[] = [];
  const responder = async (nome: string, args: Linha = {}) => {
    chamadas.push({ nome, args });
    const r = rpc[nome]?.(args) ?? { error: { message: `Could not find the function public.${nome}`, code: "PGRST202" } };
    return { data: r.data ?? null, error: r.error ?? null };
  };
  estado.banco = { ...falso, rpc: responder };
  return { ...falso, chamadas, auditou: () => falso.gravacoes.filter((g) => g.tabela === "audit_logs").flatMap((g) => g.valores) };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("DRE: lançar à mão", () => {
  const DOIS_MESES = { empresa: "EMPRESA", [`v:${LOJA}:vendas:2026-09`]: "700", [`v:${LOJA}:vendas:2026-10`]: "500+200" };

  it("manda os meses juntos, numa gravação só", async () => {
    const b = banco({ tabelas: { dre_contabil: [] } }, { dre_contabil_lancar_manual_meses: () => ({ data: 2 }) });
    expect(await lancarManual({}, form(DOIS_MESES))).toEqual({ ok: "EMPRESA: 2 valores alterados." });
    expect(b.chamadas).toEqual([
      {
        nome: "dre_contabil_lancar_manual_meses",
        args: {
          p_empresa: "EMPRESA",
          p_valores: [
            { competencia: "2026-09-01", branch_id: LOJA, linha: "vendas", valor: 700, formula: null },
            { competencia: "2026-10-01", branch_id: LOJA, linha: "vendas", valor: 700, formula: "500+200" },
          ],
        },
      },
    ]);
    expect(b.auditou()).toHaveLength(1);
  });

  it("se um mês não aceita, nada fica pela metade: diz o motivo e não registra gravação", async () => {
    const b = banco({ tabelas: { dre_contabil: [] } }, { dre_contabil_lancar_manual_meses: () => ({ error: { message: "O mês 10/2026 está travado pelo contador.", code: "P0001" } }) });
    expect(await lancarManual({}, form(DOIS_MESES))).toEqual({ erro: "O mês 10/2026 está travado pelo contador. Nada foi salvo." });
    expect([b.chamadas.length, b.auditou()]).toEqual([1, []]);
  });

  it("antes da migração, grava mês a mês; se parar no meio, diz qual ficou salvo e registra só ele", async () => {
    const b = banco(
      { tabelas: { dre_contabil: [] } },
      { dre_contabil_lancar_manual: (a) => (a.p_competencia === "2026-10-01" ? { error: { message: "canceling statement due to statement timeout", code: "57014" } } : { data: 1 }) },
    );
    expect(await lancarManual({}, form(DOIS_MESES))).toEqual({ erro: "Não foi possível salvar outubro de 2026. Ficou salvo: setembro de 2026. Tente de novo o que falta." });
    expect(b.auditou()).toMatchObject([{ valor_novo: { empresa: "EMPRESA", lancamento_manual: [{ mes: "2026-09", valor: 700, antes: 0 }] } }]);
    expect(b.auditou()[0].valor_novo).toMatchObject({ lancamento_manual: { length: 1 } });
  });
});

describe("DRE: rateio por faturamento", () => {
  const ICMS = { empresa: "EMPRESA", mes: "2026-10", item: "ICMS", linha: "impostos_vendas", valor: "100" };
  const linha = (item: string, valor = -100, extra: Linha = {}) => ({ id: `id-${item}`, empresa: "EMPRESA", competencia: "2026-10-01", item, linha: "impostos_vendas", valor, observacao: null, ...extra });

  it("“ICMS” e depois “ícms ” no mesmo mês: fica uma linha, com o último valor, e a auditoria guarda o de antes", async () => {
    const tabelas: Record<string, Linha[]> = { dre_contabil_rateios: [] };
    const b = banco({ tabelas });
    expect(await salvarRateio({}, form(ICMS))).toEqual({ ok: "ICMS rateado entre as filiais." });
    expect(await salvarRateio({}, form({ ...ICMS, item: " ícms ", valor: "250" }))).toEqual({ ok: `ícms rateado entre as filiais, no lugar de ICMS (${formatarMoeda(100)}).` });
    expect(tabelas.dre_contabil_rateios).toMatchObject([{ item: "ícms", valor: -250 }]);
    expect(b.auditou()).toMatchObject([
      { acao: "criar", valor_novo: { item: "ICMS", valor: -100 } },
      { acao: "editar", valor_anterior: { item: "ICMS", valor: -100 }, valor_novo: { item: "ícms", valor: -250 } },
    ]);
  });

  it("outro mês e outra empresa não são o mesmo item", async () => {
    const tabelas = { dre_contabil_rateios: [linha("ICMS", -1, { competencia: "2026-09-01" }), linha("ICMS", -2, { id: "outra", empresa: "OUTRA" })] };
    banco({ tabelas });
    await salvarRateio({}, form(ICMS));
    expect(tabelas.dre_contabil_rateios.map((r) => r.valor)).toEqual([-1, -2, -100]);
  });

  it("se já houver dois iguais, não escolhe por conta própria: pede para tirar um", async () => {
    const tabelas = { dre_contabil_rateios: [linha("ICMS"), linha("Icms", -90)] };
    const b = banco({ tabelas });
    expect(await salvarRateio({}, form(ICMS))).toEqual({ erro: "Este item já aparece 2 vezes em outubro de 2026 (ICMS, Icms), e todas contam na DRE. Deixe só uma na lista abaixo e salve de novo." });
    expect(b.gravacoes).toEqual([]);
  });

  it("sem conseguir ler o que já existe, não grava às cegas", async () => {
    const b = banco({ tabelas: { dre_contabil_rateios: [] }, falhar: (c) => (c.tabela === "dre_contabil_rateios" && c.operacao === "ler" ? "timeout" : undefined) });
    expect(await salvarRateio({}, form(ICMS))).toEqual({ erro: "Não foi possível salvar o rateio. Tente de novo." });
    expect(b.gravacoes).toEqual([]);
  });

  it("duas pessoas ao mesmo tempo: a segunda recebe o aviso, e não um item em dobro", async () => {
    // a outra pessoa grava entre a leitura e a gravação desta
    const tabelas: Record<string, Linha[]> = { dre_contabil_rateios: [] };
    banco({
      tabelas,
      unicos: { dre_contabil_rateios: [["empresa", "competencia", "item"]] },
      falhar: (c) => {
        if (c.operacao === "inserir" && !tabelas.dre_contabil_rateios.length) tabelas.dre_contabil_rateios.push(linha("ICMS", -1));
        return undefined;
      },
    });
    expect(await salvarRateio({}, form(ICMS))).toEqual({ erro: "Alguém acabou de mexer neste item em outubro de 2026. Atualize a página, confira o valor e salve de novo se precisar." });
    expect(tabelas.dre_contabil_rateios).toMatchObject([{ valor: -1 }]);
  });
});
