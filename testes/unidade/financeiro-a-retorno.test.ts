import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));
vi.mock("@/lib/auth/session", () => ({
  SEM_PERMISSAO: "Você não tem permissão para fazer isso.",
  sessaoPara: async () => ({ id: "00000000-0000-4000-8000-000000000001", nome: "Pessoa de teste", papel: "financeiro" }),
}));

import { lancarEncargos } from "@/app/(app)/financeiro/caixa-contabil/importar/encargos-actions";
import { excluirRateio, lancarManual, preencherOmie } from "@/app/(app)/financeiro/dre/actions";
import { alterarFechamentoMes, excluirLancamento, salvarLancamento } from "@/app/(app)/financeiro/lancamentos/actions";
import { liberarMesContabil } from "@/app/(app)/financeiro/trava-contabil-actions";
import { dados } from "@/lib/data/consulta";
import { Recado, recadoDe } from "@/lib/financeiro/erros";
import { gravarLote } from "@/lib/financeiro/importacao-omie";
import { planejarMigracao } from "@/lib/financeiro/migracao-legado";

const LOJA = "00000000-0000-4000-8000-0000000000a1";
const CATEGORIA = "00000000-0000-4000-8000-0000000000c1";
const REGISTRO = "00000000-0000-4000-8000-0000000000d1";
const DO_BANCO = "canceling statement due to statement timeout";

function banco(o: Opcoes = {}) {
  const falso = supabaseFalso({
    ...o,
    tabelas: {
      contabil_meses_travados: [{ competencia: "2026-07-01", travado_por_nome: "Outra pessoa", travado_em: "2026-08-05T12:00:00Z" }],
      fin_categorias: [{ id: CATEGORIA, tipo: "pagar", grupo: "Grupo", nome: "Energia", ativo: true }],
      fin_lancamentos: [{ id: REGISTRO, competencia: "2026-08", data: "2026-08-10", tipo: "pagar", valor: 10, branch_id: LOJA, categoria_id: CATEGORIA }],
      dre_contabil_rateios: [{ id: REGISTRO, empresa: "EMPRESA", competencia: "2026-08-01", item: "ICMS", linha: "impostos_vendas", valor: -100, observacao: null }],
      ...o.tabelas,
    },
  });
  estado.banco = falso;
  return { ...falso, auditou: () => falso.gravacoes.filter((g) => g.tabela === "audit_logs").flatMap((g) => g.valores) };
}
const foraDoAr = (tabela: string): Opcoes => ({ falhar: (c) => (c.tabela === tabela ? DO_BANCO : undefined) });
const form = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("financeiro: a ação diz o que aconteceu", () => {
  it("tirar rateio: conta o que saiu e guarda o valor na auditoria", async () => {
    const b = banco();
    expect(await excluirRateio(form({ id: REGISTRO }))).toEqual({ ok: "ICMS saiu do rateio de agosto de 2026." });
    expect(b.auditou()).toMatchObject([{ acao: "excluir", valor_anterior: { item: "ICMS", linha: "impostos_vendas", valor: -100 } }]);
  });

  it("tirar rateio: com o banco fora do ar, avisa e não registra exclusão", async () => {
    const b = banco(foraDoAr("dre_contabil_rateios"));
    expect(await excluirRateio(form({ id: REGISTRO }))).toEqual({ erro: "Não foi possível tirar o rateio. Tente de novo." });
    expect(b.auditou()).toEqual([]);
  });

  it("preencher pelo Omie: mês que não aceita diz quais aceitam", async () => {
    banco();
    expect(await preencherOmie(form({ mes: "2026-08" }))).toEqual({ erro: "Só dá para preencher pelo Omie setembro de 2026 e outubro de 2026." });
  });

  it("preencher pelo Omie: falha do banco vira frase, sem o texto dele", async () => {
    banco(foraDoAr("rpc:dre_contabil_preencher_omie"));
    expect((await preencherOmie(form({ mes: "2026-10" }))) ?? {}).toEqual({ erro: "Não foi possível preencher pelo Omie. Nada mudou na DRE; tente de novo." });
  });

  it("digitar a DRE: se não deu para ler os valores de hoje, avisa em vez de derrubar a tela", async () => {
    banco(foraDoAr("dre_contabil"));
    const r = await lancarManual({}, form({ empresa: "EMPRESA", [`v:${LOJA}:vendas:2026-08`]: "100" }));
    expect(r).toEqual({ erro: "Não foi possível ler os valores já gravados. Nada foi salvo; tente de novo." });
  });

  it("liberar o mês: avisa quando não liberou e quando já estava liberado", async () => {
    banco(foraDoAr("contabil_meses_travados"));
    expect(await liberarMesContabil(form({ mes: "2026-07" }))).toEqual({ erro: "Não foi possível liberar 07/2026. Tente de novo." });
    banco();
    expect(await liberarMesContabil(form({ mes: "2026-06" }))).toEqual({ ok: "06/2026 já estava liberado." });
  });

  it("excluir lançamento: falha não vira endereço com o texto do banco", async () => {
    banco({ falhar: (c) => (c.operacao === "excluir" ? DO_BANCO : undefined) });
    expect(await excluirLancamento(form({ id: REGISTRO }))).toEqual({ erro: "Não foi possível excluir o lançamento. Tente de novo." });
  });

  it("excluir lançamento: se o banco não excluiu nada, não diz que excluiu nem registra na auditoria", async () => {
    const b = banco({ escondida: (c) => c.operacao === "excluir" });
    expect(await excluirLancamento(form({ id: REGISTRO }))).toEqual({ erro: "O lançamento não foi excluído. Atualize a página e tente de novo." });
    expect(b.auditou()).toEqual([]);
  });

  it("lançamento: sem saber se o mês está fechado, não grava e explica", async () => {
    const b = banco(foraDoAr("fin_meses_fechados"));
    const campos = { branch_id: LOJA, tipo: "pagar", categoria_id: CATEGORIA, valor: "10,00", data: "2026-08-10" };
    const erro = "Não foi possível conferir se 08/2026 está fechado. Nada foi gravado; tente de novo.";
    expect(await salvarLancamento(null, {}, form(campos))).toMatchObject({ erro });
    expect(await excluirLancamento(form({ id: REGISTRO }))).toEqual({ erro });
    expect(b.gravacoes).toEqual([]);
  });

  it("fechar o mês: falha não vira endereço com o texto do banco", async () => {
    banco(foraDoAr("fin_meses_fechados"));
    expect(await alterarFechamentoMes(form({ competencia: "2026-08", acao: "fechar" }))).toEqual({ erro: "Não foi possível fechar o mês. Tente de novo." });
  });

  it("juros e multas do Omie: a recusa volta para o diálogo, com o motivo", async () => {
    banco({ tabelas: { contabil_meses_travados: [{ competencia: "2026-11-01" }] } });
    expect(await lancarEncargos(form({ mes: "2026-11" }))).toEqual({ erro: "Este mês está travado pelo contador: nada pode ser lançado nele." });
  });
});

describe("financeiro: gravar um lote que para no meio", () => {
  const linhas = Array.from({ length: 700 }, (_, i) => ({ branch_id: LOJA, tipo: "pagar" as const, categoria_id: CATEGORIA, valor: 1, data: "2026-08-10", competencia: "2026-08", lote_id: "lote-1", descricao: String(i) }));
  /** O segundo pedaço de 500 falha. */
  const paraNoMeio = (o: Opcoes = {}) => {
    let pedaco = 0;
    return banco({ ...o, falhar: (c) => (c.operacao === "inserir" && c.tabela === "fin_lancamentos" && ++pedaco === 2 ? DO_BANCO : undefined) });
  };
  const gravar = (b: ReturnType<typeof banco>) => gravarLote(b as unknown as Parameters<typeof gravarLote>[0], "lote-1", linhas);

  it("quem pode excluir: tira o que tinha entrado e diz que nada ficou", async () => {
    const erro = await gravar(paraNoMeio()).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(Recado);
    expect(erro).toHaveProperty("message", "Não consegui gravar os lançamentos. Nenhum lançamento deste lote ficou no sistema.");
  });

  it("quem não pode excluir (contador): diz quantos ficaram e o que fazer", async () => {
    await expect(gravar(paraNoMeio({ escondida: (c) => c.operacao === "excluir" }))).rejects.toThrow("500 lançamentos deste lote ficaram gravados. Peça ao financeiro para desfazer o lote");
  });
});

describe("migração do sistema anterior", () => {
  it("sem conseguir contar o que já entrou, a prévia falha em vez de dizer que nada entrou", async () => {
    const vazio = { categorias: [], filiais: [], lancamentos: [], overrides: [], saldos: [], orcamento: [], fluxoMensal: [], fluxoDiario: [], inadimplencia: [] };
    const b = banco({ semNumero: () => true });
    await expect(planejarMigracao(b as unknown as Parameters<typeof planejarMigracao>[0], vazio, {})).rejects.toThrow("A contagem voltou sem número");
  });
});

describe("recadoDe", () => {
  it("mostra a frase escrita para a pessoa e a recusa das travas; o resto vai para o log", async () => {
    const travado = { message: "O mês 08/2026 está travado pelo contador.", code: "P0001" };
    expect(recadoDe(new Recado("Escolha o arquivo."), "teste", "padrão")).toBe("Escolha o arquivo.");
    expect(recadoDe(travado, "teste", "padrão")).toBe(travado.message);
    const lancado = await dados(Promise.resolve({ data: null, error: travado })).catch((e: unknown) => e);
    expect(recadoDe(lancado, "teste", "padrão")).toBe(travado.message);
    expect(console.error).not.toHaveBeenCalled();
    expect(recadoDe({ message: DO_BANCO, code: "57014" }, "teste", "padrão")).toBe("padrão");
    expect(console.error).toHaveBeenCalledWith("[teste]", DO_BANCO);
  });
});
