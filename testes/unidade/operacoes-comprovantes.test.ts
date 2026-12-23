import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Opcoes } from "../apoio/supabase-falso";
import { entrar, EU, formulario, LOJA, OUTRA_LOJA } from "./operacoes-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (para: string) => Promise.reject(new Error(`REDIRECT ${para}`)) }));

import { cadastrarComprovante, cancelarComprovante, conferirComprovante, conferirComprovantes, registrarAnexos } from "@/app/(app)/comprovantes/actions";
import { ehConferencia, ehSituacaoComprovante, ehTipoVenda } from "@/lib/comprovantes/rotulos";
import { comprovanteParecido, lerFiltrosComprovantes, linhasDaPlanilha, listarComprovantes, obterComprovante, opcoesDeFiltro, proximoAConferir, totaisComprovantes, urlDosFiltros } from "@/lib/data/comprovantes";
import { hojeBrasil } from "@/lib/validacao/datas";

const REDE_A = "00000000-0000-4000-8000-0000000000b1";
const REDE_B = "00000000-0000-4000-8000-0000000000b2";
const PERIODO = { de: "2026-11-01", ate: "2026-11-30" };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const venda = (n: number, mais: object = {}) => ({
  id: uuid(n), branch_id: LOJA, tipo: "convenio", empresa: "Empresa conveniada", cliente: `Cliente ${n}`, valor: 10, parcelas: 1, data_compra: "2026-11-10", criada_em: "2026-11-10T12:00:00.123456+00:00", numero_venda: String(n),
  situacao: "ativo", conferencia: "pendente", conferencia_obs: null, criada_por: EU, filial: { organization_id: REDE_A }, ...mais,
});
const usar = (vendas: object[], o: Opcoes = {}) => {
  const banco = entrar({ papel: "financeiro", ...o, tabelas: { venda_comprovantes: vendas as Record<string, unknown>[], ...o.tabelas } });
  t.banco = banco;
  return banco;
};
const filtros = (sp: Record<string, string> = {}) => lerFiltrosComprovantes({ ...PERIODO, ...sp });
const cai = (tabela: string, operacao = "ler"): Opcoes => ({ falhar: (c) => (c.tabela === tabela && c.operacao === operacao ? "canceling statement due to statement timeout" : undefined) });
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("busca por cliente, empresa ou nº da venda", () => {
  const vendas = [venda(1, { cliente: "Maria da Silva Jr." }), venda(2, { empresa: "Conveniada S.A. (Matriz)" }), venda(3, { numero_venda: "12.345-6" }), venda(4)];
  it.each([
    ["silva jr.", [1]],
    ["Maria Silva", [1]],
    ["s.a. (matriz)", [2]],
    ["12.345", [3]],
    ['12:345"', [3]],
    ["conveniada", [1, 2, 3, 4]],
    ["ninguém", []],
  ])("“%s”: a lista, os cartões e a planilha usam o mesmo texto", async (busca, esperado) => {
    const pedidos: Record<string, unknown>[] = [];
    usar(vendas, { rpc: { comprovantes_totais: (a) => (pedidos.push(a), []) } });
    const f = filtros({ busca });
    const numeros = (l: { id: string }[]) => l.map((c) => Number(c.id.slice(-12))).sort();
    expect(numeros((await listarComprovantes(f)).itens)).toEqual(esperado);
    expect(numeros((await linhasDaPlanilha(f)).linhas)).toEqual(esperado);
    await totaisComprovantes(f);
    const padrao = new RegExp(String(pedidos[0].p_busca).replace(/%/g, ".*"), "i");
    expect(vendas.filter((v) => [v.cliente, v.empresa, v.numero_venda].some((c) => padrao.test(c))).map((v) => Number(v.id.slice(-12)))).toEqual(esperado);
  });

  it("o campo volta com o que a pessoa escreveu; uma letra só ou só pontuação não filtra", () => {
    expect(filtros({ busca: " S.A. (Matriz) " }).busca).toBe("S.A. (Matriz)");
    for (const busca of ["a", "%", "%%%", '","', "()"]) expect(filtros({ busca }).busca).toBeUndefined();
  });
});

describe("lista dos comprovantes", () => {
  it("página além do fim traz a última que existe", async () => {
    usar(Array.from({ length: 60 }, (_, i) => venda(i + 1)));
    const r = await listarComprovantes(filtros({ pagina: "7" }));
    expect([r.itens.length, r.total, r.pagina, r.paginas]).toEqual([10, 60, 2, 2]);
  });

  it.each<[string, string, () => Promise<unknown>]>([
    ["a lista", "venda_comprovantes", () => listarComprovantes(filtros())],
    ["os anexos da lista", "venda_comprovante_anexos", () => listarComprovantes(filtros())],
    ["os anexos da planilha", "venda_comprovante_anexos", () => linhasDaPlanilha(filtros())],
    ["o comprovante", "venda_comprovantes", () => obterComprovante(uuid(1))],
    ["os anexos dele", "venda_comprovante_anexos", () => obterComprovante(uuid(1))],
    ["as redes", "organizations", () => opcoesDeFiltro(true)],
    ["as filiais", "branches", () => opcoesDeFiltro(true)],
    ["as lojas do cadastro", "rpc:lojas_para_comprovante", () => opcoesDeFiltro(false)],
    ["o repetido", "venda_comprovantes", () => comprovanteParecido({ branch_id: LOJA, data_compra: "2026-11-10", cliente: "Cliente 1", valor: 10 })],
    ["o próximo da fila", "venda_comprovantes", () => proximoAConferir(venda(1), null)],
  ])("sem conseguir ler %s, dá erro em vez de “nada”", async (_, tabela, ler) => {
    usar([venda(1)], { rpc: { lojas_para_comprovante: () => [] }, ...cai(tabela) });
    await expect(ler()).rejects.toThrow();
  });

  it("comprovante que não existe é “não encontrado”", async () => {
    usar([venda(1)]);
    expect(await obterComprovante(uuid(9))).toBeNull();
    expect(await obterComprovante("abc")).toBeNull();
  });
});

describe("próximo a conferir", () => {
  // a ordem da fila: compra mais antiga, depois a hora do cadastro, depois o código
  const fila = [
    venda(5, { data_compra: "2026-11-08" }),
    venda(3, { data_compra: "2026-11-09", criada_em: "2026-11-09T08:00:00+00:00" }),
    venda(1, { data_compra: "2026-11-09", criada_em: "2026-11-09T09:00:00+00:00", branch_id: OUTRA_LOJA, filial: { organization_id: REDE_B } }),
    venda(2, { data_compra: "2026-11-09", criada_em: "2026-11-09T09:00:00+00:00" }),
    venda(4, { data_compra: "2026-11-12" }),
  ];
  const fora = [venda(8, { data_compra: "2026-11-08", conferencia: "conferido" }), venda(9, { data_compra: "2026-11-08", situacao: "cancelado" }), venda(10, { data_compra: "2026-11-08", conferencia: "divergente" })];
  const percorrer = async (comeco: number, f: Parameters<typeof proximoAConferir>[1], passos: number) => {
    const visitados: number[] = [];
    let atual = [...fila, ...fora].find((v) => v.id === uuid(comeco))!;
    for (let i = 0; i < passos; i++) {
      const id = await proximoAConferir(atual, f);
      if (!id) return visitados;
      visitados.push(Number(id.slice(-12)));
      atual = fila.find((v) => v.id === id)!;
    }
    return visitados;
  };

  it("pular segue para a frente e, no fim da fila, volta ao começo", async () => {
    usar([...fila, ...fora]);
    expect(await percorrer(5, null, 6)).toEqual([3, 1, 2, 4, 5, 3]);
  });

  it("a partir de um que já saiu da fila, vai para o que vem depois dele", async () => {
    usar([...fila, ...fora]);
    expect(await percorrer(8, null, 2)).toEqual([3, 1]);
  });

  it("com os filtros da lista, só traz o que está neles", async () => {
    usar([...fila, ...fora]);
    expect(await percorrer(5, filtros({ filial: LOJA }), 4)).toEqual([3, 2, 4, 5]);
    expect(await percorrer(1, filtros({ rede: REDE_B }), 1)).toEqual([]);
    expect(await percorrer(3, filtros({ ate: "2026-11-09", conferencia: "conferido" }), 3)).toEqual([1, 2, 5]);
  });

  it("se é o único, não há próximo", async () => {
    usar([fila[0]]);
    expect(await proximoAConferir(fila[0], null)).toBeNull();
  });
});

describe("filtros da URL", () => {
  it.each([{}, { filial: LOJA, tipo: "crediario", conferencia: "divergente" }, { situacao: "todos", conferencia: "todas" }, { busca: "S.A. & Cia (100%) +", rede: REDE_A }])(
    "%j: passam inteiros para os cartões, a planilha e o comprovante aberto",
    (sp) => {
      const f = lerFiltrosComprovantes({ ...PERIODO, ...sp }, { conferencia: "pendente" });
      expect(lerFiltrosComprovantes(Object.fromEntries(new URLSearchParams(urlDosFiltros(f))))).toEqual(f);
    },
  );

  it("período ao contrário avisa o que está sendo mostrado", () => {
    const f = lerFiltrosComprovantes({ de: "2026-12-10", ate: "2026-11-20" }, { de: "2026-09-01" });
    expect(f).toMatchObject({ de: "2026-09-01", ate: "2026-11-20", aviso: expect.stringContaining("A data inicial era depois da final") });
    expect(filtros().aviso).toBeNull();
  });

  it.each(["toString", "constructor", "hasOwnProperty"])("“%s” não vale como tipo, situação nem conferência", (v) => {
    expect([ehTipoVenda(v), ehSituacaoComprovante(v), ehConferencia(v)]).toEqual([false, false, false]);
    expect(filtros({ tipo: v, situacao: v, conferencia: v })).toMatchObject({ tipo: undefined, situacao: "ativo", conferencia: undefined });
  });
});

describe("ações dos comprovantes", () => {
  const novo = { branch_id: LOJA, tipo: "convenio", empresa: "Empresa", cliente: "Maria (filha) Jr.", valor: "10,00", parcelas: "1", data_compra: hojeBrasil() };

  it.each(["Maria (filha) Jr.", "maria filha jr.", "Maria,  Filha - Jr."])("cadastrar de novo “%s” pergunta antes, mesmo com a pontuação diferente", async (cliente) => {
    const banco = usar([venda(1, { cliente: "Maria (filha) Jr.", data_compra: hojeBrasil() })]);
    expect((await cadastrarComprovante({}, formulario({ ...novo, cliente }))).parecido).toBe(uuid(1));
    expect(banco.gravou()).toEqual([]);
  });

  it("centavos com três casas não são gravados: a pessoa corrige", async () => {
    const banco = usar([]);
    expect((await cadastrarComprovante({}, formulario({ ...novo, valor: "48,210" }))).erros).toHaveProperty("valor");
    expect(banco.gravou()).toEqual([]);
  });

  it("sem conseguir ver se já existe um igual, não cadastra outro", async () => {
    const banco = usar([venda(1)], cai("venda_comprovantes"));
    const r = await cadastrarComprovante({}, formulario(novo));
    expect(r.erro).toContain("Não consegui conferir se essa venda já foi cadastrada");
    expect(banco.gravou()).toEqual([]);
  });

  it("em lote, falha ao ver os anexos não vira “nenhum tem anexo”", async () => {
    const banco = usar([venda(1)], { tabelas: { venda_comprovante_anexos: [{ id: "a1", comprovante_id: uuid(1) }] }, ...cai("venda_comprovante_anexos") });
    const { erro } = await conferirComprovantes({}, formulario({ ids: uuid(1) }));
    expect(erro).toContain("Não consegui ver quais têm anexo");
    expect(banco.gravou()).toEqual([]);
  });

  it("sem conseguir ler como estava antes, não confere: a auditoria ficaria sem o anterior", async () => {
    const banco = usar([venda(1)], cai("venda_comprovantes"));
    const { erro } = await conferirComprovante(uuid(1), {}, formulario({ acao: "conferir" }));
    expect(erro).toContain("Não consegui ler o comprovante");
    expect(banco.gravou()).toEqual([]);
  });

  it.each<[string, Opcoes, () => Promise<{ erro?: string }>]>([
    ["cadastrar", cai("venda_comprovantes", "inserir"), () => cadastrarComprovante({}, formulario(novo))],
    ["cancelar", cai("venda_comprovantes", "alterar"), () => cancelarComprovante(uuid(1), {}, formulario({ motivo: "cadastrado em dobro" }))],
    ["conferir", cai("venda_comprovantes", "alterar"), () => conferirComprovante(uuid(1), {}, formulario({ acao: "conferir" }))],
    ["conferir em lote", cai("venda_comprovantes", "alterar"), () => conferirComprovantes({}, formulario({ ids: uuid(1) }))],
  ])("%s: o texto técnico fica no log", async (_, falha, agir) => {
    usar([venda(1)], { tabelas: { venda_comprovante_anexos: [{ id: "a1", comprovante_id: uuid(1) }] }, ...falha });
    const { erro } = await agir();
    expect(erro).toBeTruthy();
    expect(erro).not.toMatch(/statement|timeout/);
  });

  it("mandar de novo o anexo já registrado não apaga o arquivo; recusado, o arquivo solto sai", async () => {
    const caminho = `comprovantes/${uuid(1)}/arquivo.pdf`;
    const lista = [{ caminho, nome: "cupom.pdf", mime: "application/pdf", tamanho: 10 }];
    const arquivos = () => ({ [`documentos/${caminho}`]: new Blob(["x"]) });
    let banco = usar([venda(1)], { tabelas: { venda_comprovante_anexos: [] }, unicos: { venda_comprovante_anexos: [["storage_path"]] }, arquivos: arquivos() });
    for (let i = 0; i < 2; i++) expect(await registrarAnexos(uuid(1), lista)).toEqual({ ok: "Anexo enviado." });
    expect(Object.keys(banco.arquivos)).toHaveLength(1);
    banco = usar([venda(1)], { arquivos: arquivos(), ...cai("venda_comprovante_anexos", "gravar") });
    const { erro } = await registrarAnexos(uuid(1), lista);
    expect(erro).toContain("Não consegui registrar o anexo");
    expect(erro).not.toContain("timeout");
    expect(Object.keys(banco.arquivos)).toHaveLength(0);
  });
});
