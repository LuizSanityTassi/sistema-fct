import { cleanup, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Opcoes } from "../apoio/supabase-falso";
import type { AppRole } from "@/lib/roles";
import { hojeBrasil } from "@/lib/validacao/datas";
import { entrar, EU, LOJA, OUTRA_PESSOA } from "../unidade/operacoes-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => Promise.reject(new Error(`REDIRECT ${para}`)),
  notFound: () => Promise.reject(new Error("404")),
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/",
}));

import ComprovantePage from "@/app/(app)/comprovantes/[id]/page";
import NovoComprovantePage from "@/app/(app)/comprovantes/novo/page";
import ComprovantesPage from "@/app/(app)/comprovantes/page";
import ConferirComprovantePage from "@/app/(app)/financeiro/comprovantes/[id]/page";
import ConferenciaComprovantesPage from "@/app/(app)/financeiro/comprovantes/page";
import ConferenciaSangriasPage from "@/app/(app)/financeiro/sangrias/page";
import RelatoriosPage from "@/app/(app)/relatorios/page";
import SangriasPage from "@/app/(app)/sangrias/page";

type Pagina = (p: never) => Promise<React.ReactElement>;
const hoje = hojeBrasil();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const filial = { codigo: "001", nome: "Loja 1", cnpj: null, organization_id: "r1", rede: null };
const venda = (n: number, mais: object = {}) => ({
  id: uuid(n), branch_id: LOJA, tipo: "convenio", empresa: "Empresa", cliente: `Cliente ${n}`, valor: 10, parcelas: 1, data_compra: hoje, criada_em: `${hoje}T08:00:00+00:00`, situacao: "ativo", conferencia: "pendente", criada_por: EU, filial, ...mais,
});
const sangria = (n: number) => ({ id: uuid(n), branch_id: LOJA, situacao: "pendente", valor: 10, data_deposito: hoje, data_retirada: hoje, criada_em: `${hoje}T08:00:00+00:00`, conta_apelido: "Banco", criada_por: EU, filial });
const varias = (de: (n: number) => object, quantas: number) => Array.from({ length: quantas }, (_, i) => de(i + 1)) as Record<string, unknown>[];
const zerado = { comprovantes_totais: () => [], sangrias_totais: () => [], lojas_para_comprovante: () => [], lojas_para_sangria: () => [], contas_para_deposito: () => [] };

const abrir = async (pagina: Pagina, papel: AppRole, o: Opcoes = {}, sp: Record<string, string> = {}, id = "") => {
  t.banco = entrar({ papel, ...o, rpc: { ...zerado, ...o.rpc } });
  render(await pagina({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) } as never));
};
const cai = (tabela: string): Opcoes["falhar"] => (c) => (c.tabela === tabela ? "canceling statement due to statement timeout" : undefined);
const alertas = () => screen.queryAllByRole("alert").map((a) => a.textContent).join(" ");
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("falha não vira zero nem “nada”", () => {
  it.each<[string, Pagina, string]>([
    ["/comprovantes", ComprovantesPage, "comprovantes_totais"],
    ["/financeiro/comprovantes", ConferenciaComprovantesPage, "comprovantes_totais"],
    ["/sangrias", SangriasPage, "sangrias_totais"],
    ["/financeiro/sangrias", ConferenciaSangriasPage, "sangrias_totais"],
  ])("%s: sem os totais, os cartões mostram “—” e a tela diz o que faltou", async (_, pagina, funcao) => {
    const tabelas = () => ({ venda_comprovantes: varias(venda, 1), caixa_sangrias: varias(sangria, 1) });
    await abrir(pagina, "financeiro", { tabelas: tabelas(), falhar: cai(`rpc:${funcao}`) });
    expect(alertas()).toContain("Não consegui consultar agora: os totais do período");
    expect(screen.queryAllByText(/^R\$\s0,00$/)).toHaveLength(0);
    cleanup();
    await abrir(pagina, "financeiro", { tabelas: tabelas() });
    expect(alertas()).toBe("");
    expect(screen.getAllByText(/^R\$\s0,00$/)).toHaveLength(3);
  });

  it("novo comprovante: sem ler as lojas, não diz que o usuário está sem filial", async () => {
    await expect(abrir(NovoComprovantePage, "usuario", { falhar: cai("rpc:lojas_para_comprovante") })).rejects.toThrow();
    await abrir(NovoComprovantePage, "usuario");
    expect(screen.getByText("Seu usuário não está ligado a nenhuma filial")).toBeTruthy();
  });

  it("comprovante de um colega: sem ler as lojas, avisa em vez de só sumir com o “anexar”", async () => {
    const tabelas = { venda_comprovantes: [venda(1, { criada_por: OUTRA_PESSOA })] };
    await abrir(ComprovantePage, "usuario", { tabelas, falhar: cai("rpc:lojas_para_comprovante") }, {}, uuid(1));
    expect(alertas()).toContain("se você pode anexar nesta loja");
  });
});

describe("conferência", () => {
  it.each<[string, Pagina]>([
    ["comprovantes", ConferenciaComprovantesPage],
    ["sangrias", ConferenciaSangriasPage],
  ])("%s: conferida a última página, mostra as que ainda faltam em vez de “Nada a conferir”", async (_, pagina) => {
    await abrir(pagina, "financeiro", { tabelas: { venda_comprovantes: varias(venda, 60), caixa_sangrias: varias(sangria, 60) } }, { pagina: "3" });
    expect(screen.queryByText("Nada a conferir")).toBeNull();
    expect(screen.getByText("Mostrando 51–60 de 60")).toBeTruthy();
  });

  it("comprovante aberto pela lista: o próximo e a volta seguem com os filtros dela", async () => {
    const tabelas = { venda_comprovantes: varias(venda, 3) };
    await abrir(ConferirComprovantePage, "financeiro", { tabelas }, { filial: LOJA, de: hoje, ate: hoje, pagina: "2" }, uuid(1));
    const filtros = `filial=${LOJA}&de=${hoje}&ate=${hoje}&situacao=ativo&conferencia=todas&pagina=2`;
    // o botão desenhado sobre o link tem papel de botão
    const endereco = (nome: string) => screen.getByText(nome).closest("a")?.getAttribute("href");
    expect(endereco("Próximo")).toBe(`/financeiro/comprovantes/${uuid(2)}?${filtros}`);
    expect(endereco("Conferência")).toBe(`/financeiro/comprovantes?${filtros}`);
    cleanup();
    await abrir(ConferirComprovantePage, "financeiro", { tabelas }, {}, uuid(3));
    expect(endereco("Próximo")).toBe(`/financeiro/comprovantes/${uuid(1)}`);
    expect(endereco("Conferência")).toBe("/financeiro/comprovantes");
  });
});

describe("período ao contrário na URL", () => {
  it.each<[string, Pagina, Record<string, string>]>([
    ["/relatorios", RelatoriosPage, { tipo: "chamados" }],
    ["/comprovantes", ComprovantesPage, {}],
    ["/financeiro/comprovantes", ConferenciaComprovantesPage, {}],
    ["/sangrias", SangriasPage, {}],
    ["/financeiro/sangrias", ConferenciaSangriasPage, {}],
  ])("%s diz qual período está mostrando", async (_, pagina, sp) => {
    await abrir(pagina, "admin", {}, { ...sp, de: "2026-12-10", ate: "2026-11-20" });
    expect(alertas()).toContain("A data inicial era depois da final");
    cleanup();
    await abrir(pagina, "admin", {}, { ...sp, de: "2026-11-20", ate: "2026-12-10" });
    expect(alertas()).toBe("");
  });

  it("/relatorios sem período (outros relatórios) não fala de datas", async () => {
    await abrir(RelatoriosPage, "admin", {}, { tipo: "funcionarios", de: "2026-12-10", ate: "2026-11-20" });
    expect(alertas()).toBe("");
  });
});
