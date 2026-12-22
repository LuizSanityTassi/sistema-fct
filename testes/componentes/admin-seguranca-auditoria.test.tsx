import { cleanup, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Linha } from "../apoio/supabase-falso";
import { entrar, EU } from "../unidade/admin-seguranca-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), redirect: (para: string) => { throw new Error(para); } }));

import AuditoriaPage from "@/app/(app)/configuracoes/auditoria/page";

const SAIU = "00000000-0000-4000-8000-0000000000e1";
const linha = (id: string, l: Linha = {}): Linha => ({
  id, acao: "editar", entidade: "branches", registro_id: null, valor_anterior: null, valor_novo: { nome: `mudança ${id}` }, created_at: `2026-12-0${id}T12:00:00Z`, user_id: EU,
  usuario: { nome: "Administrador de teste" }, origem: null, autor_id: EU, autor_nome: "Administrador de teste", ...l,
});
const abrir = async (sp: Record<string, string> = {}, o: Parameters<typeof entrar>[0] = {}) => {
  cleanup();
  t.banco = entrar({
    tabelas: {
      audit_logs: [
        linha("1"),
        linha("2", { user_id: null, usuario: null, autor_id: SAIU, autor_nome: "Pessoa que saiu" }),
        linha("3", { acao: "excluir", entidade: "profiles", registro_id: SAIU, valor_anterior: { nome: "Pessoa que saiu" }, valor_novo: null }),
        linha("4", { entidade: "profiles", origem: "banco", user_id: null, usuario: null, autor_id: null, autor_nome: null }),
      ],
    },
    ...o,
  });
  render(await AuditoriaPage({ searchParams: Promise.resolve(sp), params: Promise.resolve({}) }));
  return within(screen.getByRole("table")).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[1].textContent);
};

describe("tela da auditoria", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it("mostra pelo nome quem já foi excluído, na lista e no filtro", async () => {
    expect(await abrir()).toEqual(["Administrador de teste", "Pessoa que saiu (excluído)", "Administrador de teste"]);
    expect(within(screen.getByLabelText("Usuário")).getByText("Pessoa que saiu (excluído)")).toBeTruthy();
    expect(await abrir({ usuario: SAIU })).toEqual(["Pessoa que saiu (excluído)"]);
  });
  it("o registro automático do banco aparece quando a pessoa escolhe", async () => {
    expect(await abrir({ origem: "banco" })).toEqual(["Servidor do portal"]);
    expect((screen.getByLabelText("Origem do registro") as HTMLSelectElement).value).toBe("banco");
  });
  it("sem a migração 0373, a tela abre como antes e não oferece o que o banco ainda não guarda", async () => {
    expect(await abrir({}, { semColunas: ["autor_nome"] })).toHaveLength(4);
    expect(screen.queryByLabelText("Origem do registro")).toBeNull();
  });
  it("se só a lista de pessoas falhar, a trilha continua na tela, com o aviso", async () => {
    expect(await abrir({}, { falhar: (c) => (c.tabela === "profiles" && c.colunas === "id, nome" ? "fora do ar" : undefined), tabelas: { audit_logs: [linha("1")] } })).toHaveLength(1);
    expect(screen.getByText(/Não consegui consultar agora: a lista de usuários do filtro/)).toBeTruthy();
  });
});
