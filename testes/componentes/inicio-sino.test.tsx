import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/portal" }));

const recados = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/avisar", () => ({ avisar: (titulo: string) => void recados.push(titulo) }));

import { SinoPendencias } from "@/components/layout/sino-pendencias";

type Resposta = { corpo: unknown; status?: number } | "sem rede";
const rotas: Record<string, Resposta> = {};
const chamadas: string[] = [];
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
const vezes = (rota: string) => chamadas.filter((c) => c === rota).length;
const aviso = (id: string, titulo = `Aviso ${id}`) => ({ id, severidade: "atencao", titulo, detalhe: null, href: null, created_at: "2026-12-10T12:00:00Z" });
const item = (i: number) => ({ id: `p${i}`, severidade: "alto", area: "Caixa", titulo: `Pendência ${i}`, href: "/caixa" });
const pendencias = (n: number, avisos: unknown = []) => ({ corpo: { estado: n ? "com_pendencias" : "sem_pendencias", falhas: [], total: n, criticas: 0, itens: Array.from({ length: n }, (_, i) => item(i + 1)), avisos } });
const SEM_LOGIN: Resposta = { corpo: { erro: "Seu login venceu. Entre de novo." }, status: 401 };

const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const montar = async () => {
  render(<SinoPendencias />);
  await passar(0);
};
const sino = () => screen.getByRole("button", { name: /pendência|login venceu|aviso/i });
const abrir = async () => {
  fireEvent.click(sino());
  await passar(50);
};
const aba = (estado: "visible" | "hidden") => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(estado);
  return act(async () => void document.dispatchEvent(new Event("visibilitychange")));
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  chamadas.length = 0;
  recados.length = 0;
  Object.assign(rotas, { "/api/pendencias": pendencias(0), "/api/avisos": { corpo: { avisos: [] } } });
  vi.stubGlobal("fetch", vi.fn(async (rota: string, op?: RequestInit) => {
    chamadas.push(op?.method === "POST" ? `POST ${rota}` : rota);
    const r = rotas[rota];
    if (r === "sem rede") throw new TypeError("Failed to fetch");
    return json(r.corpo, r.status);
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("sino do cabeçalho", () => {
  it("navegador que bloqueia o armazenamento não derruba o cabeçalho", async () => {
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", { configurable: true, get: () => { throw new DOMException("Access is denied for this document.", "SecurityError"); } });
    try {
      await montar();
      await abrir();
      fireEvent.click(screen.getByRole("button", { name: "Desligar o som dos avisos" }));
      expect(screen.getByRole("button", { name: "Ligar o som dos avisos" })).toBeTruthy();
    } finally {
      if (original) Object.defineProperty(window, "localStorage", original);
      else delete (window as { localStorage?: Storage }).localStorage;
    }
  });

  it("aba escondida não consulta as pendências, só os avisos de 5 em 5 minutos (o som continua); quando volta, consulta", async () => {
    await montar();
    expect(vezes("/api/pendencias")).toBe(1);
    await passar(5 * 60_000 + 1000);
    expect(vezes("/api/pendencias")).toBe(2);
    await aba("hidden");
    const antes = vezes("/api/avisos");
    await passar(30 * 60_000);
    expect(vezes("/api/pendencias")).toBe(2);
    expect(vezes("/api/avisos") - antes).toBe(6);
    await aba("visible");
    expect(vezes("/api/pendencias")).toBe(3);
  });

  it("as pendências falharam na primeira vez: os avisos aparecem assim mesmo", async () => {
    rotas["/api/pendencias"] = "sem rede";
    rotas["/api/avisos"] = { corpo: { avisos: [aviso("1", "Envio terminou")] } };
    await montar();
    await passar(30_000);
    await abrir();
    expect(screen.getByText("Envio terminou")).toBeTruthy();
    expect(screen.getByText(/Não consegui consultar as pendências/)).toBeTruthy();
    expect(screen.queryByText(/Nenhuma pendência/)).toBeNull();
  });

  it("não deu para ler os avisos: ficam os que já estavam, e a tela diz", async () => {
    rotas["/api/pendencias"] = pendencias(1, [aviso("1", "Envio terminou")]);
    rotas["/api/avisos"] = { corpo: { erro: "Não consegui ler os avisos." }, status: 500 };
    await montar();
    rotas["/api/pendencias"] = pendencias(1, null);
    await passar(5 * 60_000 + 1000);
    await abrir();
    expect(screen.getByText("Envio terminou")).toBeTruthy();
    expect(screen.getByText(/Não consegui ler os avisos/)).toBeTruthy();
    rotas["/api/avisos"] = { corpo: { avisos: [] } };
    await passar(30_000);
    expect(screen.queryByText("Envio terminou")).toBeNull();
    expect(screen.queryByText(/Não consegui ler os avisos/)).toBeNull();
  });

  it("login vencido: diz isso e leva para entrar de novo, sem fingir que está tudo em dia", async () => {
    Object.assign(rotas, { "/api/pendencias": SEM_LOGIN, "/api/avisos": SEM_LOGIN });
    await montar();
    expect(sino().getAttribute("aria-label")).toMatch(/login venceu/i);
    await abrir();
    expect(screen.getByText(/Seu login venceu/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Entrar de novo" }).getAttribute("href")).toMatch(/^\/login\?voltar=/);
    expect(screen.queryByText(/Tentar de novo|Nenhuma pendência/)).toBeNull();
    // entrou de novo em outra aba: volta ao normal sozinho
    Object.assign(rotas, { "/api/pendencias": pendencias(2), "/api/avisos": { corpo: { avisos: [] } } });
    await passar(30_000);
    expect(screen.queryByText(/login venceu/i)).toBeNull();
    expect(screen.getByText("Pendência 2")).toBeTruthy();
  });

  it("login que vence com números na tela mantém os últimos números", async () => {
    rotas["/api/pendencias"] = pendencias(2);
    await montar();
    Object.assign(rotas, { "/api/pendencias": SEM_LOGIN, "/api/avisos": SEM_LOGIN });
    await passar(5 * 60_000 + 1000);
    await abrir();
    expect(screen.getByText("Pendência 1")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Entrar de novo" })).toBeTruthy();
  });

  it("aviso que não foi marcado como lido volta para a lista e a tela diz", async () => {
    rotas["/api/pendencias"] = pendencias(0, [aviso("1", "Envio terminou"), aviso("2", "Chamado novo")]);
    await montar();
    await abrir();
    rotas["/api/avisos"] = { corpo: { erro: "Não consegui marcar como lido." }, status: 500 };
    fireEvent.click(screen.getAllByRole("button", { name: "marcar como lido" })[0]);
    expect(screen.queryByText("Envio terminou")).toBeNull();
    await passar(0);
    expect(screen.getByText("Envio terminou")).toBeTruthy();
    expect(recados).toEqual(["Não consegui marcar como lido"]);
  });

  it("avisos e pendências juntos: uma rolagem só, e o caminho para a central fica fora dela", async () => {
    rotas["/api/pendencias"] = pendencias(6, [1, 2, 3, 4].map((i) => aviso(String(i))));
    await montar();
    await abrir();
    const central = screen.getByRole("link", { name: /Abrir a central/ });
    const painel = central.parentElement!;
    const rolagens = [...painel.querySelectorAll<HTMLElement>("*")].filter((e) => /overflow-y-auto/.test(e.className));
    expect(rolagens).toHaveLength(1);
    expect(rolagens[0].contains(central)).toBe(false);
    for (const texto of ["Aviso 4", "Pendência 6"]) expect(rolagens[0].contains(screen.getByText(texto))).toBe(true);
    expect(painel.className).toContain("--available-height");
  });
});
