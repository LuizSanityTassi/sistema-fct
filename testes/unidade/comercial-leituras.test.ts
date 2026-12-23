import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f }));

import { listarProdutosClick, type FiltroProdutos } from "@/lib/data/click-produtos";
import { metasIndicadoresDoMes } from "@/lib/data/metas-indicadores";
import { empresasDaLoja } from "@/lib/data/micromarketing";
import { metasDoMes, somarDias as somarDiasVendas } from "@/lib/data/vendas";
import { vendedoresEFuncionarios } from "@/lib/data/vendas-vendedores";
import { somarDias } from "@/lib/validacao/datas";
import { diasEspeciais } from "@/lib/vendas/projecao";

const usar = (tabelas: Record<string, Linha[]>, o: Omit<Opcoes, "tabelas"> = {}) => void (t.banco = supabaseFalso({ tabelas, ...o }));
const falha = (tabela: string, so?: string) => ({ falhar: (c: { tabela: string; filtros: string[] }) => (c.tabela === tabela && (!so || c.filtros.some((f) => f.startsWith(so))) ? "timeout" : undefined) });

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("metas do mês", () => {
  const MES = "2026-12-01";
  const centrais = {
    branches: [{ id: "c1", codigo: "TLV-SUL", cidade: "Central Sul", ativo: true }],
    vendas_televendas_vendedores: [{ vendedor_codigo: 1, equipe: "Central Sul" }, { vendedor_codigo: 1500, equipe: "Central Sul" }, { vendedor_codigo: 3, equipe: "Outra" }],
  };
  const metas = Array.from({ length: 1500 }, (_, i) => ({ mes: MES, chave: `vendedor:${i + 1}`, valor: 10 }));

  it("com mais de 1.000 metas, vêm todas, e a central soma os vendedores dela", async () => {
    usar({ ...centrais, vendas_metas: metas });
    const m = await metasDoMes(MES);
    expect(m.size).toBe(1501);
    expect(m.get("filial:c1")).toBe(20);
  });

  it.each(["vendas_metas", "vendas_televendas_vendedores", "branches"])("sem conseguir ler %s, dá erro em vez de meta faltando", async (tabela) => {
    usar({ ...centrais, vendas_metas: metas.slice(0, 5) }, falha(tabela));
    await expect(metasDoMes(MES)).rejects.toThrow("timeout");
  });

  it("dos indicadores: idem acima de 1.000", async () => {
    usar({ vendas_metas_indicadores: Array.from({ length: 1200 }, (_, i) => ({ mes: MES, escopo: `loja-${i}`, indicador: "crm", valor: 50 })) });
    expect((await metasIndicadoresDoMes(MES)).size).toBe(1200);
    usar({}, falha("vendas_metas_indicadores"));
    await expect(metasIndicadoresDoMes(MES)).rejects.toThrow("timeout");
  });
});

describe("vendedores e funcionários", () => {
  const tabelas = (n: number) => ({
    vendas_vendedor_vinculo: Array.from({ length: n }, (_, i) => ({ vendedor_codigo: i + 1, employee_id: `f${i + 1}`, profile_id: null, vendedor_nome: `VENDEDOR ${i + 1}` })),
    employees: Array.from({ length: n }, (_, i) => ({ id: `f${i + 1}`, nome: `Pessoa ${i + 1}`, branch_id: null, status: "desligado" })),
  });

  it("quem já saiu continua aparecendo como ligado, mesmo sendo muitos", async () => {
    usar(tabelas(400), { rpc: { vendas_vendedores_periodo: () => [] } });
    const { linhas } = await vendedoresEFuncionarios();
    expect(linhas).toHaveLength(400);
    expect(linhas.every((l) => l.vinculado?.status === "desligado")).toBe(true);
  });

  it("sem conseguir ler quem saiu, dá erro em vez de mostrar o código como solto", async () => {
    usar(tabelas(2), { rpc: { vendas_vendedores_periodo: () => [] }, ...falha("employees", "id.in") });
    await expect(vendedoresEFuncionarios()).rejects.toThrow("timeout");
  });
});

describe("busca nas listas", () => {
  const filtro = (busca: string): FiltroProdutos => ({ aba: "parados", filial: null, busca, ordem: "", mes: "2026-12-01", diasParado: 180, tipoMargem: "todos" });
  const produto = (cdprod: string, descricao: string, fabricante = "LAB") => ({ filial: 1, cdprod, ean: `789${cdprod}`, descricao, fabricante, qtd: 1, dias_parado: 200, estoque: 1 });
  const achar = async (busca: string) => (await listarProdutosClick(filtro(busca), 0, 49)).foto.map((p) => p.cdprod);

  it("produtos do Click: acha com ponto, vírgula e acento no meio, e pelo código", async () => {
    usar({ click_produtos: [produto("10", "LOSARTANA 2.5MG SOL. ORAL"), produto("20", "SABONETE 90G", "D'AGUA")] });
    expect(await achar("2,5")).toEqual(["10"]);
    expect(await achar("sol. oral")).toEqual(["10"]);
    expect(await achar("d'agua")).toEqual(["20"]);
    expect(await achar("20")).toEqual(["20"]);
    expect(await achar("cdprod.eq.10")).toEqual([]);
  });

  it("empresas do micromarketing: “Av. Centenário” acha o endereço como o Google escreve", async () => {
    const e = (id: string, endereco: string) => ({ id, branch_id: "l1", nome: id, segmento: "", contato_nome: "", endereco, distancia_m: 1, etapa: "prospectar" });
    usar({ mkt_empresas: [e("a", "Av. Centenário, 100 - Centro"), e("b", "R. das Flores, 5")] });
    expect((await empresasDaLoja("l1", { etapa: null, busca: "Av. Centenário" })).map((x) => x.id)).toEqual(["a"]);
  });
});

it("dias: a conta de vendas é a mesma do portal, e as datas móveis da projeção continuam certas em ano bissexto", () => {
  expect(somarDiasVendas).toBe(somarDias);
  const moveis = [...diasEspeciais(new Map(), "2028-02-01", "2028-06-30")].filter(([, d]) => /Carnaval|Santa|Corpus/.test(d.nome));
  expect(moveis.map(([dia]) => dia)).toEqual(["2028-02-28", "2028-02-29", "2028-04-14", "2028-06-15"]);
});
