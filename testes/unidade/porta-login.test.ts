import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ logado: true }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getClaims: async () => ({ data: estado.logado ? { claims: { sub: "00000000-0000-4000-8000-000000000001" } } : null }) } }),
}));

const { updateSession } = await import("@/lib/supabase/middleware");
const BASE = "https://portal.teste.local";
const vaiPara = async (rota: string) => (await updateSession(new NextRequest(BASE + rota))).headers.get("location")?.replace(BASE, "") ?? null;

describe("entrada do portal", () => {
  beforeEach(() => {
    estado.logado = true;
  });

  it("quem já entrou e abre o login vai para o portal", async () => {
    expect(await vaiPara("/login")).toBe("/portal");
    expect(await vaiPara("/")).toBe("/portal");
  });

  it("conta desativada fica no login e lê o aviso, em vez de ir e voltar sem parar", async () => {
    expect(await vaiPara("/login?erro=inativo")).toBeNull();
  });

  it("quem não entrou vai para o login e volta para onde ia", async () => {
    estado.logado = false;
    expect(await vaiPara("/chamados?status=aberto")).toBe("/login?voltar=%2Fchamados%3Fstatus%3Daberto");
    expect(await vaiPara("/login?erro=inativo")).toBeNull();
  });
});
