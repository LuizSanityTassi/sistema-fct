import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown, sessao: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
vi.mock("@/lib/auth/session", () => ({ getSessao: async () => banco.sessao }));
const { GET } = await import("@/app/api/pendencias/route");

const pessoa: Partial<Sessao> = { id: "u1", papel: "gerente", cargo: "gerente", adminSistema: false, equipeManutencao: false, branchId: null, telasExtras: [], bloqueios: [] };
const aviso = { id: "a1", severidade: "atencao", titulo: "Envio terminou", detalhe: null, href: null, created_at: "2026-12-10T12:00:00Z", lida_em: null };
const pedir = async (falhar?: Opcoes["falhar"]) => {
  banco.atual = supabaseFalso({ tabelas: { avisos: [aviso] }, falhar });
  const r = await GET();
  return { status: r.status, corpo: (await r.json()) as { estado: string; avisos: unknown[] | null } };
};

describe("rota do sino", () => {
  beforeEach(() => {
    banco.sessao = pessoa;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("manda os avisos não lidos junto com as pendências", async () => {
    const r = await pedir();
    expect(r.status).toBe(200);
    expect(r.corpo.avisos).toMatchObject([{ id: "a1" }]);
  });

  it("falha ao ler os avisos não vira 'nenhum aviso': vai vazio de propósito (null) e as pendências seguem", async () => {
    const r = await pedir((c) => (c.tabela === "avisos" ? "canceling statement due to statement timeout" : undefined));
    expect(r.status).toBe(200);
    expect(r.corpo.avisos).toBeNull();
    expect(r.corpo.estado).not.toBe("erro");
  });
});
