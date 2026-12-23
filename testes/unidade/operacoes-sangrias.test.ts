import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Opcoes } from "../apoio/supabase-falso";
import { entrar, LOJA, OUTRA_LOJA } from "./operacoes-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));

import { contarSangriasParaOmie, lerFiltrosSangrias, listarSangrias, obterSangria, opcoesDeCadastro, totaisSangrias } from "@/lib/data/sangrias";
import { hojeBrasil } from "@/lib/validacao/datas";

const BANCO_A = "00000000-0000-4000-8000-0000000000c1";
const BANCO_B = "00000000-0000-4000-8000-0000000000c2";
const PERIODO = { de: "2026-11-01", ate: "2026-11-30" };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sangria = (n: number, mais: object = {}) => ({ id: uuid(n), branch_id: LOJA, conta_id: BANCO_A, data_deposito: "2026-11-10", criada_em: "2026-11-10T12:00:00Z", situacao: "pendente", valor: 1, omie_codigo: null, omie_situacao: null, ...mais });
const usar = (sangrias: object[], o: Opcoes = {}) => {
  const banco = entrar({ papel: "financeiro", ...o, tabelas: { caixa_sangrias: sangrias as Record<string, unknown>[], ...o.tabelas } });
  t.banco = banco;
  return banco;
};
const filtros = (sp: Record<string, string> = {}) => lerFiltrosSangrias({ ...PERIODO, ...sp });
const cai = (tabela: string): Opcoes => ({ falhar: (c) => (c.tabela === tabela ? "statement timeout" : undefined) });
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("totais das sangrias", () => {
  const variadas = [
    ...Array.from({ length: 1200 }, (_, i) => sangria(i + 1)),
    sangria(2001, { situacao: "conferida", valor: 10.1 }),
    sangria(2002, { situacao: "conferida", valor: 20.2 }),
    sangria(2003, { situacao: "cancelada", valor: 5 }),
    sangria(2004, { situacao: "conferida", valor: 1000, branch_id: OUTRA_LOJA }),
    sangria(2005, { situacao: "conferida", valor: 300, conta_id: BANCO_B }),
    sangria(2006, { situacao: "conferida", valor: 7000, data_deposito: "2026-12-01" }),
  ];

  it("com mais de 1.000 sangrias, somam todas", async () => {
    usar(variadas);
    expect((await totaisSangrias(filtros())).pendente).toEqual({ qtd: 1200, valor: 1200 });
  });

  it("escolher uma situação filtra a lista, não os outros cartões", async () => {
    usar(variadas);
    const r = await totaisSangrias(filtros({ situacao: "pendente", filial: LOJA, conta: BANCO_A }));
    expect(r).toEqual({ pendente: { qtd: 1200, valor: 1200 }, conferida: { qtd: 2, valor: 30.3 }, cancelada: { qtd: 1, valor: 5 } });
  });

  it("quando o banco já soma, usa a soma dele, com os mesmos filtros", async () => {
    const pedidos: unknown[] = [];
    usar([], { rpc: { sangrias_totais: (a) => (pedidos.push(a), [{ situacao: "conferida", qtd: 12001, valor: 98765.4 }]) } });
    const r = await totaisSangrias(filtros({ situacao: "pendente", filial: LOJA, conta: BANCO_A }));
    expect(r).toEqual({ pendente: { qtd: 0, valor: 0 }, conferida: { qtd: 12001, valor: 98765.4 }, cancelada: { qtd: 0, valor: 0 } });
    expect(pedidos).toEqual([{ p_de: PERIODO.de, p_ate: PERIODO.ate, p_filial: LOJA, p_conta: BANCO_A }]);
  });

  it.each(["caixa_sangrias", "rpc:sangrias_totais"])("se a consulta falha (%s), dá erro em vez de zero", async (tabela) => {
    usar(variadas, cai(tabela));
    await expect(totaisSangrias(filtros())).rejects.toThrow();
  });
});

describe("lista das sangrias", () => {
  it("depois de conferir a última página inteira, volta para a última que existe", async () => {
    usar(Array.from({ length: 60 }, (_, i) => sangria(i + 1, { situacao: i < 50 ? "pendente" : "conferida" })));
    const r = await listarSangrias(filtros({ situacao: "pendente", pagina: "2" }));
    expect([r.itens.length, r.total, r.pagina, r.paginas]).toEqual([50, 50, 1, 1]);
  });

  it("conta os comprovantes de cada uma, e falha em vez de dizer que não tem", async () => {
    const tabelas = { sangria_anexos: [{ id: "a1", sangria_id: uuid(1) }, { id: "a2", sangria_id: uuid(1) }] };
    usar([sangria(1), sangria(2)], { tabelas });
    const { qtdAnexos } = await listarSangrias(filtros());
    expect([qtdAnexos.get(uuid(1)), qtdAnexos.get(uuid(2))]).toEqual([2, undefined]);
    usar([sangria(1)], { tabelas, ...cai("sangria_anexos") });
    await expect(listarSangrias(filtros())).rejects.toThrow();
  });
});

describe("leitura que falha não vira “nada”", () => {
  it("uma sangria: não encontrada é uma coisa, não consegui ler é outra", async () => {
    usar([sangria(1)], { tabelas: { sangria_anexos: [] } });
    expect((await obterSangria(uuid(1)))?.anexos).toEqual([]);
    expect(await obterSangria(uuid(9))).toBeNull();
    usar([sangria(1)], cai("caixa_sangrias"));
    await expect(obterSangria(uuid(1))).rejects.toThrow();
    usar([sangria(1)], cai("sangria_anexos"));
    await expect(obterSangria(uuid(1))).rejects.toThrow();
  });

  it("quantas esperam o Omie", async () => {
    const esperando = { situacao: "conferida", criada_em: "2026-11-10T12:00:00Z" };
    usar([sangria(1, esperando), sangria(2, { ...esperando, omie_situacao: "erro" }), sangria(3, { ...esperando, omie_situacao: "parecida" }), sangria(4, { ...esperando, omie_codigo: 5 })]);
    expect(await contarSangriasParaOmie()).toBe(2);
    usar([sangria(1, esperando)], cai("caixa_sangrias"));
    await expect(contarSangriasParaOmie()).rejects.toThrow();
    // a resposta de contagem pode voltar sem número e sem erro
    usar([sangria(1, esperando)], { semNumero: () => true });
    await expect(contarSangriasParaOmie()).rejects.toThrow();
  });

  it.each(["lojas_para_sangria", "contas_para_deposito"])("as opções do cadastro (%s)", async (funcao) => {
    const rpc = { lojas_para_sangria: () => [{ id: LOJA, codigo: "T01", nome: "Loja" }], contas_para_deposito: () => [{ id: BANCO_A, apelido: "Banco A" }] };
    usar([], { rpc });
    expect((await opcoesDeCadastro()).lojas).toHaveLength(1);
    usar([], { rpc, ...cai(`rpc:${funcao}`) });
    await expect(opcoesDeCadastro()).rejects.toThrow();
  });
});

describe("filtros da URL", () => {
  it("sem nada escolhido: do começo do mês até hoje, ou o começo que a tela pedir", () => {
    const hoje = hojeBrasil();
    expect(lerFiltrosSangrias({})).toMatchObject({ de: `${hoje.slice(0, 8)}01`, ate: hoje, situacao: undefined, pagina: 1, aviso: null });
    expect(lerFiltrosSangrias({ de: "" }, "2026-01-05").de).toBe("2026-01-05");
  });

  it("período ao contrário ou data que não existe não dá lista vazia calada: mostra o que valeu", () => {
    const invertido = lerFiltrosSangrias({ de: "2026-12-10", ate: "2026-11-20" }, "2026-11-01");
    expect(invertido).toMatchObject({ de: "2026-11-01", ate: "2026-11-20" });
    expect(invertido.aviso).toContain("A data inicial era depois da final");
    expect(lerFiltrosSangrias({ de: "2026-02-31", ate: "2026-11-20" }, "2026-11-01")).toMatchObject({ de: "2026-11-01", aviso: expect.stringContaining("não existe") });
  });

  it.each(["toString", "constructor", "qualquer"])("situação “%s” é ignorada", (situacao) => {
    expect(lerFiltrosSangrias({ situacao }).situacao).toBeUndefined();
  });
});
