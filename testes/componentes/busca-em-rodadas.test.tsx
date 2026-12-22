import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// a rodada seguinte é outra Server Action; aqui só interessa o que o formulário manda
vi.mock("@/app/(app)/vendas/robo/actions", () => ({}));

import { BuscarVendasForm } from "@/app/(app)/vendas/robo/buscar-form";

describe("busca de vendas em várias rodadas", () => {
  it("as rodadas que começam sozinhas continuam no período que a pessoa escolheu", async () => {
    const pedidos: { de: unknown; ate: unknown; relatorios: unknown[] }[] = [];
    const action = async (_: unknown, fd: FormData) => {
      pedidos.push({ de: fd.get("de"), ate: fd.get("ate"), relatorios: fd.getAll("relatorio") });
      const faltam = 3 - pedidos.length;
      return { ok: faltam ? `Faltam ${faltam}` : "Terminou", restantes: faltam, rodada: pedidos.length };
    };
    render(<BuscarVendasForm action={action} ontem="2026-12-21" inicioHistorico="2024-01-01" relatorios={[{ chave: "filial", rotulo: "Por filial" }, { chave: "hora", rotulo: "Por hora" }]} configurado />);
    fireEvent.change(screen.getByLabelText("De"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("Até"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByLabelText("Por hora"));
    fireEvent.click(screen.getByRole("button", { name: /Buscar do Trier agora/ }));
    await screen.findByText("Terminou");
    await waitFor(() => expect(pedidos).toHaveLength(3));
    const primeiro = { de: "2026-11-01", ate: "2026-11-30", relatorios: ["filial"] };
    expect(pedidos).toEqual([primeiro, primeiro, primeiro]);
  });
});
