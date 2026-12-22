// Ajustes do fluxo de caixa: o botão que lê o Omie na hora.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ atualizou: 0, ler: (async () => ({})) as () => Promise<{ ok?: boolean; erro?: string; mensagem?: string }> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => void t.atualizou++ }) }));
vi.mock("@/app/(app)/financeiro/fluxo-caixa/actions", () => ({ sincronizarPagarAgora: () => t.ler() }));

import { SincronizarPagar } from "@/app/(app)/financeiro/fluxo-caixa/sincronizar-pagar";

async function clicar(ler: typeof t.ler) {
  t.ler = ler;
  render(<SincronizarPagar podeEditar ultima={null} />);
  await userEvent.setup().click(screen.getByRole("button"));
  return (await screen.findByRole("status")).textContent;
}
beforeEach(() => void (t.atualizou = 0));

describe("sincronizar agora", () => {
  it("atualiza a tela quando tudo foi lido e também quando só uma parte foi", async () => {
    expect(await clicar(async () => ({ ok: true, mensagem: "Atualizado." }))).toBe("Atualizado.");
    expect(t.atualizou).toBe(1);
  });

  it("com uma empresa de fora, diz e atualiza com o que foi salvo", async () => {
    expect(await clicar(async () => ({ erro: "Ficou de fora: VARELA." }))).toBe("Ficou de fora: VARELA.");
    expect(t.atualizou).toBe(1);
  });

  it("se o servidor não responder, avisa e o botão volta a funcionar", async () => {
    expect(await clicar(() => Promise.reject(new Error("rede")))).toMatch(/não respondeu.*confira a hora/);
    expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(false);
  });
});
