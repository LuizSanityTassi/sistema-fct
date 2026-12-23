import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));

import { SuasTelas } from "@/app/(app)/portal/suas-telas";
import { BuscaRapida } from "@/components/layout/busca-rapida";
import { gravarAtalhos } from "@/components/layout/usar-atalhos";

const quem = { papel: "gerente" as const, telasExtras: [], bloqueios: [] };

describe("favoritos e últimos acessos na tela", () => {
  beforeEach(() => window.localStorage.clear());

  it("sem favorito, ensina a marcar; ao marcar em outra parte da tela, aparece na hora", () => {
    render(<SuasTelas usuario="ana" {...quem} />);
    expect(screen.getByText(/clique na estrela/)).toBeTruthy();
    act(() => gravarAtalhos("favoritos", "ana", () => ["/chamados"]));
    expect(screen.getByRole("link", { name: "Chamados" }).getAttribute("href")).toBe("/chamados");
    expect(screen.queryByText(/clique na estrela/)).toBeNull();
  });

  it("não mostra o favorito de outro login do mesmo computador nem tela sem permissão", () => {
    gravarAtalhos("favoritos", "bia", () => ["/chamados"]);
    gravarAtalhos("recentes", "ana", () => ["/configuracoes/recursos", "/caixa"]);
    render(<SuasTelas usuario="ana" {...quem} />);
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/caixa"]);
  });

  it("Ctrl+K sem nada digitado traz os favoritos antes de todas as telas", async () => {
    gravarAtalhos("favoritos", "ana", () => ["/chamados"]);
    render(<BuscaRapida usuario="ana" papel="gerente" />);
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    await screen.findByRole("combobox");
    const texto = document.body.textContent ?? "";
    expect(texto.indexOf("Favoritos")).toBeGreaterThan(-1);
    expect(texto.indexOf("Favoritos")).toBeLessThan(texto.indexOf("Todas as telas"));
  });
});
