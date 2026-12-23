// Leituras das telas do financeiro e da diferença de caixa: falha do banco aparece como falha, e página além do fim traz a última.
import { cleanup, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Opcoes } from "../apoio/supabase-falso";
import { entrar, LOJA, OUTRA_PESSOA } from "../unidade/operacoes-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => Promise.reject(new Error(`REDIRECT ${para}`)),
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => "/",
}));
// lê o banco por conta própria, e o teste de componente não espera componente de servidor
vi.mock("@/app/(app)/financeiro/trava-contabil", () => ({ TravaContabil: () => null }));

import ContaPage from "@/app/(app)/financeiro/carteira/[id]/page";
import CarteiraPage from "@/app/(app)/financeiro/carteira/page";
import ImportarDrePage from "@/app/(app)/financeiro/dre/importar/page";
import DrePage from "@/app/(app)/financeiro/dre/page";
import { lerFiltrosCaixa, listarCaixas } from "@/lib/data/diferenca-caixa";
import { listarLotes } from "@/lib/data/financeiro";
import { analisarImportacao } from "@/lib/financeiro/importacao-omie";

const DEMOROU = "canceling statement due to statement timeout";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const cai = (tabela: string): Opcoes["falhar"] => (c) => (c.tabela === tabela ? DEMOROU : undefined);
const tabelas = () => ({
  fin_contas_bancarias: [{ id: uuid(1), apelido: "Conta de teste", tipo: "corrente", grupo: "bancos", ativa: true, atualizado_em: "2026-11-10T12:00:00Z" }],
  branches: [{ id: LOJA, codigo: "F001", nome: "Loja 1", ativo: true }],
  dre_contabil_importacoes: [{ empresa: "VARELA", meses: ["2026-10"], arquivo: "dre.xlsx", criado_por_nome: "Pessoa", criado_em: "2026-11-05T12:00:00Z" }],
  dre_contabil: [{ id: 1, empresa: "VARELA", branch_id: LOJA, competencia: "2026-10-01", linha: "vendas", valor: 1000 }],
});
const banco = (falha?: string) => (t.banco = entrar({ papel: "financeiro", tabelas: tabelas(), falhar: falha ? cai(falha) : undefined }));
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("falha de leitura no financeiro", () => {
  type Pagina = (p: never) => Promise<React.ReactElement>;
  it.each<[string, Pagina, string, RegExp]>([
    ["Carteira", CarteiraPage, "fin_contas_bancarias", /Conta de teste/],
    ["Editar conta", ContaPage, "fin_contas_bancarias", /Conta de teste/],
    ["DRE", DrePage, "branches", /F001/],
    ["Importar novo mês da DRE", ImportarDrePage as Pagina, "sistema_config", /VARELA/],
  ])("%s: não abre como se não houvesse nada", async (_, pagina, tabela, mostra) => {
    const abrir = async () => void render(await pagina({ params: Promise.resolve({ id: uuid(1) }), searchParams: Promise.resolve({}) } as never));
    banco(tabela);
    await expect(abrir()).rejects.toThrow(DEMOROU);
    cleanup();
    banco();
    await abrir();
    expect(screen.queryAllByText(mostra).length).toBeGreaterThan(0);
  });

  it.each(["fin_categorias", "fin_meses_fechados", "contabil_meses_travados"])("importação do Omie: sem ler %s, não mostra a prévia como se nenhum mês estivesse fechado", async (tabela) => {
    const analisar = () => analisarImportacao(t.banco as never, [], false);
    banco(tabela);
    await expect(analisar()).rejects.toThrow(DEMOROU);
    banco();
    expect((await analisar()).mesesFechados).toEqual([]);
  });

  it("importações recentes: sem ler os nomes, não diz que ninguém importou", async () => {
    const fin_lotes = [{ lote_id: uuid(9), origem: "omie", criado_em: "2026-11-05T12:00:00Z", created_by: OUTRA_PESSOA, qtd: 1, total: 10, de: "2026-10-01", ate: "2026-10-31", unidades: 1 }];
    t.banco = entrar({ papel: "financeiro", tabelas: { fin_lotes }, falhar: cai("profiles") });
    await expect(listarLotes()).rejects.toThrow(DEMOROU);
    t.banco = entrar({ papel: "financeiro", tabelas: { fin_lotes } });
    expect(await listarLotes()).toHaveLength(1);
  });
});

describe("diferença de caixa: página além do fim", () => {
  const caixas = (quantos: number) => Array.from({ length: quantos }, (_, i) => ({ id: uuid(i + 1), dia: "2026-11-10", branch_id: LOJA, numero_caixa: 1, cod_operador: 1, nome_operador: "Operador", diferenca: -50, classe: "quebra", andamento: "pendente" }));
  const abrir = async (quantos: number, pagina: string) => {
    t.banco = entrar({ papel: "financeiro", tabelas: { caixa_diferencas: caixas(quantos) } });
    const r = await listarCaixas(lerFiltrosCaixa({ de: "2026-11-10", ate: "2026-11-10", situacao: "pendente", pagina }));
    return [r.itens.length, r.pagina, r.paginas, r.total];
  };

  it("traz a última página que existe, em vez de “nenhum caixa”", async () => {
    expect(await abrir(60, "2")).toEqual([10, 2, 2, 60]);
    // as 10 da segunda página saíram da lista, ou é um link antigo
    expect(await abrir(50, "2")).toEqual([50, 1, 1, 50]);
    expect(await abrir(60, "99")).toEqual([10, 2, 2, 60]);
    expect(await abrir(0, "3")).toEqual([0, 1, 1, 0]);
  });
});
