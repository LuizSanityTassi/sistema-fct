import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown, papel: "admin" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/auth/session", () => ({
  SEM_PERMISSAO: "sem permissão",
  sessaoPara: async (_rota: string, papeis: string[]) => (papeis.includes(estado.papel) ? { id: "00000000-0000-4000-8000-000000000001", papel: estado.papel, bloqueios: [] } : null),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { mudarRecurso } from "@/app/(app)/configuracoes/recursos/actions";
import { recursoLigado } from "@/lib/data/recursos";

const usar = (o: Opcoes = {}) => {
  const falso = supabaseFalso({ tabelas: { sistema_config: [], audit_logs: [] }, ...o });
  estado.banco = falso;
  return falso;
};
const pedido = (recurso: string, ligar: "sim" | "nao") => {
  const fd = new FormData();
  fd.set("recurso", recurso);
  fd.set("ligar", ligar);
  return fd;
};

describe("recursos que esperam decisão", () => {
  beforeEach(() => {
    estado.papel = "admin";
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("ligar grava a chave e registra na auditoria", async () => {
    const t = usar();
    expect(await mudarRecurso(pedido("ponto_aprovar_leitor", "sim"))).toBeUndefined();
    expect(t.gravacoes.map((g) => g.tabela)).toEqual(["sistema_config", "audit_logs"]);
    expect(t.gravacoes[0].valores[0]).toMatchObject({ chave: "recurso_ponto_aprovar_leitor", valor: { ligado: true } });
  });

  it("quem não é administrador não muda nada, nem recurso que não existe", async () => {
    const t = usar();
    expect((await mudarRecurso(pedido("inventado", "sim")))?.erro).toBeTruthy();
    estado.papel = "financeiro";
    expect((await mudarRecurso(pedido("ponto_aprovar_leitor", "sim")))?.erro).toBe("sem permissão");
    expect(t.gravacoes).toEqual([]);
  });

  it("falha ao gravar aparece para a pessoa", async () => {
    usar({ falhar: (c) => (c.tabela === "sistema_config" ? "timeout" : undefined) });
    expect((await mudarRecurso(pedido("ponto_aprovar_leitor", "sim")))?.erro).toContain("Não foi possível salvar");
  });

  it("sem resposta do banco, o recurso conta como desligado", async () => {
    usar({ falhar: (c) => (c.tabela === "rpc:recursos_ligados" ? "timeout" : undefined) });
    expect(await recursoLigado("ponto_aprovar_leitor")).toBe(false);
  });
});
