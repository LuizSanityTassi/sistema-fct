import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Cookies = { setAll: (c: { name: string; value: string; options: object }[]) => void };
const estado = vi.hoisted(() => ({ logado: false, renovou: false }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _chave: string, o: { cookies: Cookies }) => ({
    auth: {
      getClaims: async () => {
        if (estado.renovou) o.cookies.setAll([{ name: "sessao", value: "nova", options: { path: "/", httpOnly: true } }]);
        return { data: estado.logado ? { claims: { sub: "1" } } : null };
      },
    },
  }),
}));

import { updateSession } from "@/lib/supabase/middleware";

const pedir = (caminho: string, modo = "navigate") => updateSession(new NextRequest(`https://portal.teste${caminho}`, { headers: { "sec-fetch-mode": modo } }));

describe("pedido sem sessão ou com a sessão renovada", () => {
  beforeEach(() => Object.assign(estado, { logado: false, renovou: false }));

  it("tela vai para o login e volta para onde ia; chamada da tela recebe 401 com o motivo", async () => {
    expect((await pedir("/ti/ativos?q=x")).headers.get("location")).toBe("https://portal.teste/login?voltar=%2Fti%2Fativos%3Fq%3Dx");
    const r = await pedir("/api/avisos", "cors");
    expect([r.status, await r.json()]).toEqual([401, { erro: "Seu login venceu. Entre de novo." }]);
    // link de arquivo aberto no navegador: página de login, não um texto de erro
    expect((await pedir("/api/arquivos/aso/1")).headers.get("location")).toBe("https://portal.teste/login");
  });

  it("rota pública e rota de robô passam", async () => {
    for (const r of ["/login", "/contratar/abc", "/api/cron/vendas-hoje"]) expect((await pedir(r)).headers.get("location")).toBeNull();
  });

  it("a sessão renovada no pedido que redireciona não se perde", async () => {
    Object.assign(estado, { logado: true, renovou: true });
    const r = await pedir("/login");
    expect(r.headers.get("location")).toBe("https://portal.teste/portal");
    expect(r.cookies.get("sessao")).toMatchObject({ value: "nova", httpOnly: true });
  });
});
