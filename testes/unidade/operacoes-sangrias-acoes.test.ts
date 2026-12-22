import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Opcoes } from "../apoio/supabase-falso";
import { entrar, EU, formulario, LOJA } from "./operacoes-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown, gravar: (async () => "") as (lancamento: { codigo_lancamento_integracao: string }) => Promise<string> }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (para: string) => Promise.reject(new Error(`REDIRECT ${para}`)) }));
// o Omie de mentira: nada sai da máquina
vi.mock("@/lib/conciliacao/omie-api", async (original) => ({
  ...(await original<object>()),
  chavesOmie: async () => ({ app_key: "x", app_secret: "y" }),
  listarDepartamentosOmie: async () => [{ codigo: "10", descricao: "F001 LOJA DE TESTE" }],
  listarContasReceberDoCliente: async () => [],
  gravarContaReceber: (_ch: unknown, _emp: unknown, lancamento: { codigo_lancamento_integracao: string }) => t.gravar(lancamento),
}));

import { conferirSangrias, enviarPendentesAoOmie, mudarSituacao, registrarComprovantes, cadastrarSangria } from "@/app/(app)/sangrias/actions";
import { recadoDoBanco } from "@/lib/comprovantes/recado";
import { hojeBrasil } from "@/lib/validacao/datas";

const CONTA = "00000000-0000-4000-8000-0000000000c1";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Cada uma com um valor: iguais na mesma leva seriam barradas como repetidas. */
const sangria = (n: number, mais: object = {}) => ({
  id: uuid(n), branch_id: LOJA, conta_id: CONTA, conta_apelido: "Banco A", data_retirada: "2026-11-09", data_deposito: `2026-11-${String(10 + n)}`, criada_em: "2026-11-10T12:00:00Z",
  numero_deposito: String(n), valor: n * 100, situacao: "conferida", criada_por: EU, omie_codigo: null, omie_sugerido: null, omie_situacao: null, omie_mensagem: null, conferida_por_nome: "Financeiro",
  filial: { codigo: "001", organizacao: { nome_fantasia: "VARELA" } }, ...mais,
});
const usar = (sangrias: object[], o: Opcoes = {}) => {
  const banco = entrar({ papel: "financeiro", ...o, tabelas: { caixa_sangrias: sangrias as Record<string, unknown>[], fin_contas_bancarias: [{ id: CONTA, omie_varela: 77, omie_nazario: null }], ...o.tabelas } });
  t.banco = banco;
  return banco;
};
const noOmie = (banco: ReturnType<typeof usar>, n: number) => {
  const { omie_codigo, omie_situacao } = banco.linha("caixa_sangrias", uuid(n))!;
  return omie_codigo ?? omie_situacao;
};
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  t.gravar = async (l) => String(9000 + Number(l.codigo_lancamento_integracao.slice(-12)));
});

describe("mandar a leva ao Omie", () => {
  it("o Omie bloqueia na 2ª de 5: as 3 que faltavam aparecem no resumo e continuam “A enviar”", async () => {
    const tentadas: string[] = [];
    t.gravar = async (l) => {
      tentadas.push(l.codigo_lancamento_integracao);
      if (tentadas.length === 2) throw new Error("API bloqueada por consumo indevido. Tente novamente em 1800 segundos.");
      return "9001";
    };
    const banco = usar([1, 2, 3, 4, 5].map((n) => sangria(n)));
    const { erro } = await enviarPendentesAoOmie();
    expect(erro).toContain("1 lançada(s) no Omie");
    expect(erro).toContain("1 com erro");
    expect(erro).toContain("3 não enviada(s)");
    expect(tentadas).toHaveLength(2);
    expect([1, 2, 3, 4, 5].map((n) => noOmie(banco, n))).toEqual([9001, "erro", null, null, null]);
  });

  it("todas vão: nada sobra no resumo", async () => {
    usar([1, 2].map((n) => sangria(n)));
    expect(await enviarPendentesAoOmie()).toEqual({ ok: "2 lançada(s) no Omie." });
  });

  it("sem conseguir ler as contas da Carteira, nada sobe e ninguém é acusado de não ter conta", async () => {
    const gravar = vi.fn(async () => "1");
    t.gravar = gravar;
    const banco = usar([1, 2].map((n) => sangria(n)), { falhar: (c) => (c.tabela === "fin_contas_bancarias" ? "statement timeout" : undefined) });
    const { erro } = await enviarPendentesAoOmie();
    expect(erro).toContain("2 não enviada(s)");
    expect(erro).not.toContain("timeout");
    expect(gravar).not.toHaveBeenCalled();
    expect(banco.gravou()).toEqual([]);
  });

  it.each([
    ["uma", () => mudarSituacao(uuid(1), {}, formulario({ acao: "conferir" }))],
    ["em lote", () => conferirSangrias({}, formulario({ ids: uuid(1) }))],
  ])("conferir (%s) e não conseguir ler para mandar: a conferência vale e a pessoa sabe que falta o Omie", async (_, conferir) => {
    // a leitura do envio é a única que traz a filial com a empresa
    const banco = usar([sangria(1, { situacao: "pendente" })], { falhar: (c) => (c.operacao === "ler" && c.colunas.includes("organizacao") ? "statement timeout" : undefined) });
    const r = await conferir();
    expect(r.erro).toMatch(/conferida/);
    expect(r.erro).toMatch(/não foi ao Omie|não enviada/);
    expect(r.erro).not.toContain("timeout");
    expect(banco.linha("caixa_sangrias", uuid(1))?.situacao).toBe("conferida");
  });
});

describe("comprovante da sangria", () => {
  const caminho = `sangrias/${uuid(1)}/arquivo.pdf`;
  const lista = [{ caminho, nome: "comprovante.pdf", mime: "application/pdf", tamanho: 10 }];
  const arquivos = () => ({ [`documentos/${caminho}`]: new Blob(["x"]) });

  it("mandar de novo o que já foi registrado não apaga o arquivo", async () => {
    const banco = usar([sangria(1)], { tabelas: { sangria_anexos: [] }, unicos: { sangria_anexos: [["storage_path"]] }, arquivos: arquivos() });
    expect(await registrarComprovantes(uuid(1), lista)).toEqual({ ok: "Comprovante anexado." });
    expect(await registrarComprovantes(uuid(1), lista)).toEqual({ ok: "Comprovante anexado." });
    expect(Object.keys(banco.arquivos)).toEqual([`documentos/${caminho}`]);
  });

  it("se o banco recusa, o arquivo solto sai e a mensagem é para gente", async () => {
    const banco = usar([sangria(1)], { arquivos: arquivos(), falhar: (c) => (c.tabela === "sangria_anexos" ? "statement timeout" : undefined) });
    const { erro } = await registrarComprovantes(uuid(1), lista);
    expect(erro).toContain("Não consegui registrar o comprovante");
    expect(erro).not.toContain("timeout");
    expect(Object.keys(banco.arquivos)).toEqual([]);
  });

  it("se a resposta do banco se perde, o arquivo fica: o registro pode ter sido gravado", async () => {
    const banco = usar([sangria(1)], { arquivos: arquivos() });
    t.banco = { ...banco, from: (tabela: string) => (tabela === "sangria_anexos" ? { upsert: async () => ({ error: { message: "TypeError: fetch failed", code: "" } }) } : banco.from(tabela)) };
    expect((await registrarComprovantes(uuid(1), lista)).erro).toContain("Não consegui registrar");
    expect(Object.keys(banco.arquivos)).toEqual([`documentos/${caminho}`]);
  });
});

describe("valor digitado", () => {
  const cadastrar = (valor: string) => cadastrarSangria({}, formulario({ branch_id: LOJA, conta_id: CONTA, data_retirada: hojeBrasil(), data_deposito: hojeBrasil(), valor }));

  it.each(["48,210", "1.25,00", "10,5,0", "0", "-10"])("“%s” não é gravado: a pessoa corrige", async (valor) => {
    const banco = usar([]);
    expect((await cadastrar(valor)).erros).toHaveProperty("valor");
    expect(banco.gravou()).toEqual([]);
  });

  it.each([["48,21", 48.21], ["2.500", 2500], ["2.500,5", 2500.5]])("“%s” é gravado como %s", async (digitado, valor) => {
    const banco = usar([]);
    await cadastrar(digitado);
    expect(banco.gravacoes.find((g) => g.tabela === "caixa_sangrias")?.valores).toMatchObject([{ valor }]);
  });
});

describe("mensagem quando o banco recusa", () => {
  const hoje = hojeBrasil();
  it.each([
    ["cadastrar", () => cadastrarSangria({}, formulario({ branch_id: LOJA, conta_id: CONTA, data_retirada: hoje, data_deposito: hoje, valor: "10,00" }))],
    ["cancelar", () => mudarSituacao(uuid(1), {}, formulario({ acao: "cancelar", nota: "lançada em dobro" }))],
    ["conferir em lote", () => conferirSangrias({}, formulario({ ids: uuid(1) }))],
    ["mandar a leva", () => enviarPendentesAoOmie()],
  ])("%s: o texto técnico fica no log", async (_, agir) => {
    usar([sangria(1, { situacao: "pendente" })], { falhar: (c) => (c.tabela === "caixa_sangrias" ? "canceling statement due to statement timeout" : undefined) });
    const { erro } = await agir();
    expect(erro).toBeTruthy();
    expect(erro).not.toMatch(/statement|timeout/);
  });

  it("a regra do banco, escrita para a pessoa, aparece inteira", () => {
    expect(recadoDoBanco("teste", { code: "P0001", message: "Escolha uma conta da carteira liberada para sangria." }, "Outra frase")).toBe("Escolha uma conta da carteira liberada para sangria.");
    expect(recadoDoBanco("teste", { code: "57014", message: "statement timeout" }, "Não consegui agora.")).toBe("Não consegui agora.");
  });
});
