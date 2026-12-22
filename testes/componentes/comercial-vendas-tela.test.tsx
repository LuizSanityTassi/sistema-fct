import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/auth/session", () => ({ exigirAcesso: async () => ({ id: "u1", papel: "admin", regional: null }), getSessao: async () => ({ id: "u1", papel: "admin", regional: null }) }));

import VendaFiliaisPage from "@/app/(app)/vendas/filiais/page";

const loja = (codigo: string, venda: number) => ({ branch_id: codigo, codigo, nome: `Loja ${codigo}`, regional: "Sul", venda, atendimentos: 10, itens: 10, unidades: 20, venda_grupos: venda, custo: 1, premium: 1, generico: 0, similares: 0, referencia: 0, fortvigor: 0, dias: 1 });
const abrir = async (ordem: string) => render(await VendaFiliaisPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ ver: "dia", de: "2026-12-10", ate: "2026-12-10", ordem }) }));

describe("Venda por filial", () => {
  beforeEach(() => void (t.banco = supabaseFalso({ rpc: { vendas_filiais: () => [loja("F001", 100), loja("F002", 900)], vendas_dias: () => ["2026-12-10"] } })));

  it.each(["constructor", "toString", "qualquer"])("ordem “%s” no endereço não derruba a tela: fica a ordem por venda", async (ordem) => {
    await abrir(ordem);
    expect(screen.getAllByText(/^F00\d/).map((e) => e.textContent?.slice(0, 4))).toEqual(["F002", "F001"]);
  });
});
