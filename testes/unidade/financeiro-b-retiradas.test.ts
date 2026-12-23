// Retiradas de caixa: somas inteiras (a API devolve no máximo 1.000 linhas por vez) e a situação da conferência da loja.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/auth/session", () => ({ SEM_PERMISSAO: "sem permissão", sessaoPara: async () => ({ id: "eu", papel: "financeiro" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { salvarConferenciaRetirada } from "@/app/(app)/financeiro/retiradas/actions";
import { fluxoDiario } from "@/lib/data/caixa";
import { proximoDiaUtil } from "@/lib/financeiro/retiradas";
import { caixasColetados, detalheRetiradas, resumoRetiradas, totaisRetiradas } from "@/lib/data/retiradas";

const LOJA = "00000000-0000-4000-8000-0000000000f1";
const OUTRA = "00000000-0000-4000-8000-0000000000f2";
const CONTA = "00000000-0000-4000-8000-0000000000c1";
const f = { retDe: "2026-12-07", retAte: "2026-12-13", depDe: "2026-12-08", depAte: "2026-12-14" };

const retirada = (n: number, l: Linha = {}) => ({ id: `r-${String(n).padStart(5, "0")}`, branch_id: LOJA, tipo: "S", historico: "RETIRADA DE CAIXA P/ DEPOSITO", historico_cod: 2, data: f.retDe, hora: "10:00:00", numero_caixa: null, operador: "OPERADOR", valor: 10, ...l });
const deposito = (n: number, l: Linha = {}) => ({ id: `d-${String(n).padStart(5, "0")}`, branch_id: LOJA, conta_id: CONTA, conta_apelido: "Banco", data_retirada: f.retDe, data_deposito: f.depDe, criada_em: "2026-12-08T12:00:00Z", numero_deposito: null, valor: 10, situacao: "pendente", observacao: null, ...l });
const conferencia = (quando: string, l: Linha = {}) => ({ id: `c-${quando}`, branch_id: LOJA, retirada_de: f.retDe, retirada_ate: f.retAte, deposito_de: f.depDe, deposito_ate: f.depAte, conta_id: null, total_retirada: 100, total_declarado: 90, diferenca: 10, conferido: true, comentario: null, criado_por_nome: "Pessoa", criado_em: `2026-12-${quando}:00Z`, ...l });
const varios = <T>(n: number, fazer: (i: number) => T) => Array.from({ length: n }, (_, i) => fazer(i));

function usar(tabelas: Record<string, Linha[]>, o: Opcoes = {}) {
  const falso = supabaseFalso({ ...o, tabelas });
  estado.banco = falso;
  return falso.gravacoes;
}
const formulario = (campos: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ filial: LOJA, ret_de: f.retDe, ret_ate: f.retAte, dep_de: f.depDe, dep_ate: f.depAte, ...campos })) fd.set(k, v);
  return fd;
};

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("mais de 1.000 linhas no período", () => {
  it("o resumo soma todas as retiradas e depósitos, inclusive os dos últimos dias", async () => {
    usar({
      caixa_movimentos: [...varios(1200, (i) => retirada(i)), retirada(9000, { branch_id: OUTRA, data: f.retAte, valor: 7.5 })],
      caixa_sangrias: [...varios(1100, (i) => deposito(i)), deposito(9000, { branch_id: OUTRA, data_deposito: f.depAte, valor: 7.5 })],
    });
    const r = await resumoRetiradas(f);
    expect(r).toMatchObject({ totalRetirada: 12007.5, totalDeclarado: 11007.5, diferenca: 1000 });
    expect(r.linhas.find((l) => l.branchId === OUTRA)).toMatchObject({ retirada: 7.5, declarado: 7.5, diferenca: 0 });
  });

  it("a conferência grava o total inteiro da loja", async () => {
    const gravou = usar({ caixa_movimentos: varios(1001, (i) => retirada(i)), caixa_sangrias: varios(1001, (i) => deposito(i)) });
    expect(await salvarConferenciaRetirada({}, formulario({ conferido: "on" }))).toEqual({ ok: "Conferência salva." });
    expect(gravou.find((g) => g.tabela === "caixa_retirada_conferencias")?.valores[0]).toMatchObject({ total_retirada: 10010, total_declarado: 10010, conferido: true });
  });

  it("falha no meio da leitura vira erro, não um total pela metade", async () => {
    let lidas = 0;
    usar({ caixa_movimentos: varios(1500, (i) => retirada(i)) }, { falhar: (c) => (c.tabela === "caixa_movimentos" && ++lidas === 2 ? "canceling statement due to statement timeout" : undefined) });
    await expect(resumoRetiradas(f)).rejects.toThrow("statement timeout");
  });

  it("o caixa do dia soma todos os lançamentos da empresa", async () => {
    usar({
      branches: [{ id: LOJA, codigo: "F301", nome: "Loja", ativo: true, regional: null, organizations: { nome_fantasia: "VARELA" } }],
      fin_fluxo_diario: [],
      fin_lancamentos: varios(1500, (i) => ({ id: `l-${i}`, branch_id: LOJA, data: "2026-12-01", tipo: i % 3 ? "pagar" : "receber", valor: 1 })),
    });
    expect((await fluxoDiario("2026-12-01"))[0]).toMatchObject({ pagoAuto: 1000, recebidoLancado: 500 });
  });
});

describe("situação da conferência da loja", () => {
  const cem = { caixa_movimentos: [retirada(1, { valor: 100 })], caixa_sangrias: [deposito(1, { valor: 90 })] };
  const situacao = async (tabelas: Record<string, Linha[]>, filtros = {}) => {
    usar({ ...cem, ...tabelas });
    return (await resumoRetiradas({ ...f, ...filtros })).linhas.find((l) => l.branchId === LOJA)?.situacao;
  };

  it("sem registro: a conferir; só comentário: comentado; conferido com os mesmos valores: conferido", async () => {
    expect(await situacao({})).toBe("a_conferir");
    expect(await situacao({ caixa_retirada_conferencias: [conferencia("15T10:00", { conferido: false, comentario: "Vou ver" })] })).toBe("comentado");
    expect(await situacao({ caixa_retirada_conferencias: [conferencia("15T10:00")] })).toBe("conferido");
  });

  it("vale o registro mais novo, nos dois sentidos", async () => {
    const [antes, depois] = ["15T10:00", "16T10:00"];
    expect(await situacao({ caixa_retirada_conferencias: [conferencia(antes), conferencia(depois, { conferido: false, comentario: "Conferência desfeita." })] })).toBe("comentado");
    expect(await situacao({ caixa_retirada_conferencias: [conferencia(depois), conferencia(antes, { conferido: false, comentario: "Vou ver" })] })).toBe("conferido");
  });

  it("sangria lançada ou cancelada depois de conferir aparece como mudança", async () => {
    const conferida = { caixa_retirada_conferencias: [conferencia("15T10:00")] };
    expect(await situacao({ ...conferida, caixa_sangrias: [deposito(1, { valor: 90 }), deposito(2, { valor: 5 })] })).toBe("mudou");
    expect(await situacao({ ...conferida, caixa_sangrias: [deposito(1, { valor: 90, situacao: "cancelada" })] })).toBe("mudou");
  });

  it("loja conferida que ficou sem movimento continua na lista", async () => {
    usar({ caixa_movimentos: [], caixa_sangrias: [], caixa_retirada_conferencias: [conferencia("15T10:00", { total_retirada: 0 })] });
    expect((await resumoRetiradas(f)).linhas).toMatchObject([{ branchId: LOJA, retirada: 0, declarado: 0, situacao: "mudou" }]);
  });

  it("conferência de outro período ou de outro banco não conta", async () => {
    expect(await situacao({ caixa_retirada_conferencias: [conferencia("15T10:00", { deposito_ate: "2026-12-15" }), conferencia("16T10:00", { conta_id: CONTA })] })).toBe("a_conferir");
  });

  it("o detalhe da loja traz a mesma situação e o registro que ela usa", async () => {
    // 30 registros mais novos de outros períodos não escondem a conferência deste
    const outros = varios(30, (i) => conferencia(`20T10:${String(i).padStart(2, "0")}`, { retirada_ate: "2026-12-14" }));
    usar({ ...cem, caixa_retirada_conferencias: [conferencia("15T10:00", { total_declarado: 80 }), ...outros] });
    const d = await detalheRetiradas(f, LOJA);
    expect(d).toMatchObject({ situacao: "mudou", ultima: { total_retirada: 100, total_declarado: 80 } });
    expect(d.conferencias).toHaveLength(30);
  });
});

describe("salvar a conferência", () => {
  const cem = { caixa_movimentos: [retirada(1, { valor: 100 })], caixa_sangrias: [deposito(1, { valor: 90 })] };
  const gravada = (g: ReturnType<typeof usar>) => g.filter((x) => x.tabela === "caixa_retirada_conferencias").map((x) => x.valores[0]);

  it("sem comentário e sem marcar não grava nada", async () => {
    const g = usar({ ...cem });
    expect((await salvarConferenciaRetirada({}, formulario())).erro).toMatch(/comentário ou marque/);
    expect(gravada(g)).toEqual([]);
  });

  it("desmarcar uma loja conferida desfaz a conferência e fica no histórico", async () => {
    const g = usar({ ...cem, caixa_retirada_conferencias: [conferencia("15T10:00")] });
    expect(await salvarConferenciaRetirada({}, formulario())).toEqual({ ok: "Conferência desfeita." });
    expect(gravada(g)).toMatchObject([{ conferido: false, comentario: "Conferência desfeita." }]);
    expect((await totaisRetiradas(f, LOJA)).situacao).toBe("comentado");
  });

  it("se os valores mudaram, não há conferência valendo para desfazer", async () => {
    const g = usar({ ...cem, caixa_retirada_conferencias: [conferencia("15T10:00", { total_declarado: 80 })] });
    expect((await salvarConferenciaRetirada({}, formulario())).erro).toMatch(/comentário ou marque/);
    expect(gravada(g)).toEqual([]);
  });

  it("se os totais não puderem ser lidos, avisa e não grava", async () => {
    const g = usar({ ...cem }, { falhar: (c) => (c.tabela === "caixa_sangrias" ? "canceling statement due to statement timeout" : undefined) });
    const r = await salvarConferenciaRetirada({}, formulario({ comentario: "Texto longo", conferido: "on" }));
    expect(r.erro).toMatch(/Tente de novo/);
    expect(r.erro).not.toContain("statement");
    expect(gravada(g)).toEqual([]);
  });

  it("se o banco recusar a gravação, a mensagem é para a pessoa", async () => {
    usar({ ...cem }, { falhar: (c) => (c.operacao === "inserir" ? "new row violates row-level security policy" : undefined) });
    const r = await salvarConferenciaRetirada({}, formulario({ conferido: "on" }));
    expect(r.erro).toMatch(/Tente de novo/);
    expect(r.erro).not.toContain("row-level");
  });
});

it("se não der para saber até que dia o Trier foi lido, dá erro em vez de dizer que nada foi buscado", async () => {
  usar({}, { falhar: (c) => (c.tabela === "caixa_movimentos_coletas" ? "timeout" : undefined) });
  await expect(caixasColetados()).rejects.toThrow("timeout");
});

describe("o que a tela mostra com um banco escolhido", () => {
  const CONTA_B = "00000000-0000-4000-8000-0000000000c2";
  const tabelas = {
    caixa_movimentos: [retirada(1, { valor: 100 }), retirada(2, { valor: 50, branch_id: OUTRA })],
    caixa_sangrias: [
      deposito(1, { valor: 60 }), deposito(2, { valor: 40, conta_id: CONTA_B, situacao: "conferida" }),
      deposito(3, { valor: 50, conta_id: CONTA_B, branch_id: OUTRA, situacao: "conferida" }), deposito(4, { valor: 999, situacao: "cancelada" }),
    ],
  };
  it("a diferença é da loja inteira: depósito em outro banco não aparece como falta", async () => {
    usar(tabelas);
    const r = await resumoRetiradas({ ...f, conta: CONTA });
    expect(r).toMatchObject({ totalRetirada: 150, totalDeclarado: 60, declaradoTodos: 150, diferencaLoja: 0 });
    expect(r.linhas.map((l) => [l.branchId, l.declarado, l.diferencaLoja, l.depositos])).toEqual([[LOJA, 60, 0, 1], [OUTRA, 0, 0, 0]]);
    const d = await detalheRetiradas({ ...f, conta: CONTA }, LOJA);
    expect(d).toMatchObject({ totalDeclarado: 60, declaradoTodos: 100, diferencaLoja: 0 });
    expect(d.declarados.map((x) => x.valor)).toEqual([60]);
  });
  it("sem banco escolhido as duas contas são a mesma", async () => {
    usar(tabelas);
    const r = await resumoRetiradas(f);
    expect([r.totalDeclarado, r.diferenca]).toEqual([r.declaradoTodos, r.diferencaLoja]);
  });
});

describe("o que pode explicar a diferença", () => {
  it("separa depósito em outra data, retirada de outro dia e o que falta conferir no extrato", async () => {
    usar({
      caixa_movimentos: [retirada(1, { valor: 100 })],
      caixa_sangrias: [
        deposito(1, { valor: 10 }), deposito(2, { valor: 20, data_retirada: "2026-12-01", situacao: "conferida" }),
        deposito(3, { valor: 30, data_retirada: f.retAte, data_deposito: "2026-12-15" }), deposito(4, { valor: 5, data_deposito: "2026-12-15", situacao: "cancelada" }),
      ],
    });
    expect((await resumoRetiradas(f)).prazos).toEqual({ depositadoFora: { valor: 30, quantidade: 1 }, deOutrosDias: { valor: 20, quantidade: 1 }, aConferir: { valor: 10, quantidade: 1 }, depositoSoEm: null });
  });
  it("retirada antes do fim de semana ou de feriado só pode ser depositada no próximo dia útil", async () => {
    expect(proximoDiaUtil("2026-12-11", [])).toBe("2026-12-14");
    expect(proximoDiaUtil("2026-12-24", ["2026-12-25"])).toBe("2026-12-28");
    usar({ ponto_feriados: [{ data: "2026-12-25", branch_id: null }, { data: "2026-12-28", branch_id: LOJA }] });
    const prazo = async (depAte: string) => (await resumoRetiradas({ ...f, retAte: "2026-12-24", depAte })).prazos.depositoSoEm;
    expect(await prazo("2026-12-27")).toBe("2026-12-28");
    expect(await prazo("2026-12-28")).toBeNull();
  });
});

describe("conferir com um banco escolhido", () => {
  const cem = { caixa_movimentos: [retirada(1, { valor: 100 })], caixa_sangrias: [deposito(1, { valor: 90 })] };

  it("continua como sempre enquanto a empresa não decide", async () => {
    const g = usar({ ...cem }, { rpc: { recursos_ligados: () => [] } });
    expect((await salvarConferenciaRetirada({}, formulario({ conta: CONTA, conferido: "on" }))).ok).toBe("Conferência salva.");
    expect(g.find((x) => x.tabela === "caixa_retirada_conferencias")?.valores[0]).toMatchObject({ conta_id: CONTA, total_retirada: 100, total_declarado: 90 });
  });

  it("com o recurso ligado, não grava a conferência; sem banco escolhido, grava", async () => {
    const g = usar({ ...cem }, { rpc: { recursos_ligados: () => ["retiradas_banco_so_depositos"] } });
    expect((await salvarConferenciaRetirada({}, formulario({ conta: CONTA, conferido: "on" }))).erro).toMatch(/Escolha “Todos”/);
    expect(g).toEqual([]);
    expect((await salvarConferenciaRetirada({}, formulario({ conferido: "on" }))).ok).toBe("Conferência salva.");
  });
});
