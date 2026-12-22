import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown, saidas: 0 }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`foi para ${para}`);
  },
}));

import { exigirAcesso, getSessao, sessaoPara } from "@/lib/auth/session";

const EU = "00000000-0000-4000-8000-000000000001";
const perfil = { id: EU, nome: "Pessoa de teste", papel: "admin", branch_id: null, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: ["Financeiro"] };
const usar = (o: Opcoes = {}) => {
  const falso = supabaseFalso({ ...o, tabelas: { profiles: [perfil], acesso_telas: [], branches: [], vendas_vendedor_vinculo: [], ...o.tabelas } });
  estado.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => void estado.saidas++ } };
};

describe("sessão", () => {
  beforeEach(() => {
    estado.saidas = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("lê o papel e os módulos bloqueados", async () => {
    usar();
    expect(await getSessao()).toMatchObject({ papel: "admin", bloqueios: ["Financeiro"], acessoIncompleto: false });
  });

  it.each(["profiles", "acesso_telas"])("se %s não responder, dá erro em vez de virar um usuário comum sem bloqueios", async (tabela) => {
    usar({ falhar: (c) => (c.tabela === tabela ? "canceling statement due to statement timeout" : undefined) });
    await expect(getSessao()).rejects.toThrow("statement timeout");
    expect(estado.saidas).toBe(0);
  });

  it.each([
    ["desativado", [{ ...perfil, ativo: false }]],
    ["excluído, com o login ainda aberto", []],
  ])("usuário %s sai do sistema", async (_, profiles) => {
    usar({ tabelas: { profiles } });
    await expect(getSessao()).rejects.toThrow("foi para /login?erro=inativo");
    expect(estado.saidas).toBe(1);
  });

  it("quando não dá para conferir o vínculo, a tela que depende dele dá erro e as outras negam normalmente", async () => {
    usar({ tabelas: { profiles: [{ ...perfil, papel: "usuario", modulos_bloqueados: [] }] }, falhar: (c) => (c.tabela === "vendas_vendedor_vinculo" ? "timeout" : undefined) });
    await expect(exigirAcesso("/vendas/minhas")).rejects.toThrow("Não consegui conferir o acesso");
    await expect(exigirAcesso("/financeiro")).rejects.toThrow("foi para /sem-acesso?rota=%2Ffinanceiro");
  });

  it("para agir valem o papel e o módulo bloqueado juntos, mesmo para administrador", async () => {
    usar();
    expect(await sessaoPara("/financeiro/dre")).toBeNull();
    expect((await sessaoPara("/rh/folha"))?.papel).toBe("admin");
    usar({ tabelas: { profiles: [{ ...perfil, papel: "contador", modulos_bloqueados: [] }] } });
    expect((await sessaoPara("/financeiro/dre"))?.papel).toBe("contador");
    expect(await sessaoPara("/financeiro/dre", ["admin", "financeiro"])).toBeNull();
  });
});
