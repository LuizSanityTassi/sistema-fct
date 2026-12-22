import { describe, expect, it, vi } from "vitest";
import { entrar, formulario, irPara } from "./admin-seguranca-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => irPara);
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => {} }));

import { pedirAcesso } from "@/app/(app)/sem-acesso/actions";
import { infoDaTela, jaAbreTela, moduloQueFecha } from "@/lib/acesso/pedidos";
import type { AppRole } from "@/lib/roles";

const quem = (papel: AppRole, bloqueios: string[] = []) => ({ papel, telasExtras: [], bloqueios });

describe("pedido de acesso com módulo bloqueado", () => {
  it("quem teve o módulo bloqueado não lê que já tem acesso, e fica sabendo qual módulo é", () => {
    const dre = infoDaTela("/financeiro/dre");
    expect([jaAbreTela(quem("financeiro"), dre), moduloQueFecha(quem("financeiro"), dre)]).toEqual([true, null]);
    expect([jaAbreTela(quem("financeiro", ["Financeiro"]), dre), moduloQueFecha(quem("financeiro", ["Financeiro"]), dre)]).toEqual([false, "Financeiro"]);
    // o papel também não abre: o motivo não é o bloqueio
    expect([jaAbreTela(quem("usuario", ["Financeiro"]), dre), moduloQueFecha(quem("usuario", ["Financeiro"]), dre)]).toEqual([false, null]);
  });

  it("o pedido dessa pessoa entra na fila do administrador", async () => {
    const banco = entrar({ papel: "financeiro", bloqueios: ["Financeiro"], tabelas: { acesso_solicitacoes: [] } });
    t.banco = banco;
    expect((await pedirAcesso({}, formulario({ rota: "/financeiro/dre", motivo: "preciso fechar o mês" }))).ok).toMatch(/^Pedido enviado/);
    expect(banco.tabelas.acesso_solicitacoes).toMatchObject([{ rota: "/financeiro/dre", motivo: "preciso fechar o mês" }]);
  });

  it("quem já abre a tela não cria pedido", async () => {
    const banco = entrar({ papel: "financeiro", tabelas: { acesso_solicitacoes: [] } });
    t.banco = banco;
    expect((await pedirAcesso({}, formulario({ rota: "/financeiro/dre" }))).ok).toBe("Você já tem acesso a esta tela.");
    expect(banco.gravou()).toEqual([]);
  });
});
