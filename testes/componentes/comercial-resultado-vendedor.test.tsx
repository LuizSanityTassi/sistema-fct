import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { itemDaRota, podeAcessar, telaDoMenu } from "@/lib/nav";
import { supabaseFalso } from "../apoio/supabase-falso";

const LOJA = "11111111-1111-4111-8111-111111111111";
const t = vi.hoisted(() => ({ banco: null as unknown, crm: [] as unknown[], sessao: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/auth/session", async () => {
  const { podeAcessar } = await import("@/lib/nav");
  return { exigirAcesso: async () => t.sessao, getSessao: async () => t.sessao, podeAbrir: (s: { papel: "gerente" }, rota: string) => podeAcessar(s.papel, rota) };
});

import VendedoresDaFilialPage from "@/app/(app)/vendas/filiais/vendedores/page";

const ROTA = "/vendas/filiais/vendedores";
const abrir = async (sp: Record<string, string>) => render(await VendedoresDaFilialPage({ params: Promise.resolve({}), searchParams: Promise.resolve(sp) }));
const dia = (codigo: number, nome: string, venda: number) => ({ branch_id: LOJA, vendedor_codigo: codigo, vendedor_nome: nome, data: "2026-11-10", venda, atendimentos: 10, custo: venda / 2, tele_venda: 0 });
const grupo = (codigo: number, grupo_codigo: number, venda: number) => ({ branch_id: LOJA, mes: "2026-11-01", vendedor_codigo: codigo, grupo_codigo, quantidade: 5, venda, lido_ate: "2026-11-30" });

describe("Resultado por vendedor", () => {
  beforeEach(() => {
    t.crm = [];
    t.sessao = { id: "u1", papel: "gerente", regional: null, branchId: LOJA };
    t.banco = supabaseFalso({
      tabelas: {
        vendas_vendedor_dia: [dia(1, "ANA", 1000), dia(2, "BIA", 500)],
        vendas_vendedor_grupo_mes: [grupo(1, 113, 200), grupo(1, 102, 300), grupo(1, 103, 100), grupo(1, 101, 400), grupo(2, 101, 500)],
        vendas_televendas_vendedores: [],
        vendas_metas: [],
        vendas_metas_indicadores: [],
      },
      rpc: {
        vendas_filiais: () => [{ branch_id: LOJA, codigo: "F001", nome: "Loja", regional: "Sul", venda: 1500, atendimentos: 20, itens: 1, unidades: 1, venda_grupos: 1500, custo: 1, premium: 0, generico: 0, similares: 0, referencia: 0, fortvigor: 0, dias: 1 }],
        vendas_dias: () => ["2026-11-10"],
        vendas_hoje_lido_em: () => null,
        crm_fidelizacao_resumo: () => t.crm,
      },
    });
  });

  it("abre para o gerente direto na loja dele, com alta rentabilidade e genérico + similar de cada um", async () => {
    await abrir({ ver: "mes", mes: "2026-11" });
    const ana = within(screen.getByText("ANA").closest("tr")!);
    expect(ana.getByText("20,0%")).toBeTruthy();
    expect(ana.getByText("40,0%")).toBeTruthy();
    expect(within(screen.getByText("BIA").closest("tr")!).getAllByText("0,0%")).toHaveLength(2);
    // a Venda por filial compara lojas: não abre para o gerente, nem o atalho aparece
    expect(screen.queryByRole("link", { name: /Venda por filial/ })).toBeNull();
  });

  it("nos dias escolhidos avisa que alta rentabilidade e gen + sim só existem no mês, sem mostrar zero", async () => {
    await abrir({ ver: "dia", de: "2026-11-10", ate: "2026-11-10" });
    expect(screen.getByText("ANA")).toBeTruthy();
    expect(screen.getAllByText("só na visão do mês").length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText("0,0%")).toBeNull();
  });

  it("CRM: põe o índice em cada um e avisa quando parte das vendas veio sem vendedor", async () => {
    const crm = (vendedor_codigo: string | null, qtd_vendas: number, qtd_fidelizadas: number) => ({ filial_codigo: "F001", branch_id: LOJA, vendedor_codigo, vendedor_nome: null, qtd_vendas, qtd_fidelizadas });
    t.crm = [crm("1", 90, 45), crm("2", 10, 9)];
    const { unmount } = await abrir({ ver: "mes", mes: "2026-11" });
    expect(within(screen.getByText("ANA").closest("tr")!).getByText("50,0%")).toBeTruthy();
    expect(screen.queryByText(/CRM por vendedor incompleto/)).toBeNull();
    unmount();
    t.crm = [crm("1", 90, 45), crm(null, 60, 10)];
    await abrir({ ver: "mes", mes: "2026-11" });
    expect(screen.getByText(/CRM por vendedor incompleto/).closest("div")!.textContent).toContain("40%");
  });

  it("quem abre: gerente sim, sem abrir a Venda por filial; quem a teve liberada à parte continua abrindo", () => {
    expect(podeAcessar("gerente", ROTA)).toBe(true);
    expect(podeAcessar("gerente", "/vendas/filiais")).toBe(false);
    expect(podeAcessar("compras", ROTA)).toBe(false);
    expect(podeAcessar("compras", ROTA, ["/vendas/filiais"])).toBe(true);
    expect(itemDaRota(ROTA)?.href).toBe(ROTA);
    expect(telaDoMenu(ROTA)).toBeUndefined();
    expect(telaDoMenu("/ponto/equipe")).toBe("/ponto");
  });
});
