import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const liberarAviso = vi.hoisted(() => vi.fn<(fd: FormData) => Promise<{ ok?: string; erro?: string }>>());
vi.mock("@/app/(app)/conciliacao/actions", () => ({ liberarAviso }));

import { AvisosBoleto } from "@/app/(app)/conciliacao/avisos-boleto";
import type { AvisoDoBoleto } from "@/lib/conciliacao/anomalias";

const BANCO = "Boleto emitido por banco diferente do habitual (antes: 341; agora: 237)";
const VALOR = "Valor muito acima do histórico deste fornecedor (normal até R$ 100,00, maior já visto R$ 150,00)";
const avisos: AvisoDoBoleto[] = [
  { texto: BANCO, tipo: "banco", liberacao: null },
  { texto: VALOR, tipo: null, liberacao: null },
];
const tela = (p: Partial<Parameters<typeof AvisosBoleto>[0]> = {}) => render(<AvisosBoleto avisos={avisos} conciliacao="c1" chave="DDA1|301" fornecedor="FORNECEDOR UM" podeLiberar {...p} />);

beforeEach(() => void liberarAviso.mockReset());

describe("avisos do boleto na tela", () => {
  it("só banco, CNPJ e fornecedor novo têm o botão de liberar; pede confirmação e manda o que a pessoa escreveu", async () => {
    liberarAviso.mockResolvedValue({ ok: "Banco liberado para este fornecedor." });
    tela();
    const quem = userEvent.setup();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await quem.click(screen.getByRole("button", { name: /Conferi, liberar: FORNECEDOR UM/ }));
    expect(liberarAviso).not.toHaveBeenCalled();
    await quem.type(screen.getByLabelText("Como você conferiu"), "por telefone");
    await quem.click(screen.getByRole("button", { name: "Liberar" }));
    await waitFor(() => expect(liberarAviso).toHaveBeenCalledTimes(1));
    expect(Object.fromEntries(liberarAviso.mock.calls[0][0])).toEqual({ conciliacao: "c1", chave: "DDA1|301", tipo: "banco", observacao: "por telefone" });
  });

  it("quando não dá certo, a mensagem aparece e o texto digitado continua lá", async () => {
    liberarAviso.mockResolvedValue({ erro: "Não foi possível liberar. Tente de novo." });
    tela();
    const quem = userEvent.setup();
    await quem.click(screen.getByRole("button", { name: /Conferi, liberar/ }));
    await quem.type(screen.getByLabelText("Como você conferiu"), "por telefone");
    await quem.click(screen.getByRole("button", { name: "Liberar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Não foi possível liberar");
    expect(screen.getByLabelText<HTMLInputElement>("Como você conferiu").value).toBe("por telefone");
  });

  it("quem não concilia vê o aviso, sem botão", () => {
    tela({ podeLiberar: false });
    expect(screen.getByText(BANCO)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("aviso já liberado diz quem conferiu, quando e como", () => {
    tela({ avisos: [{ texto: BANCO, tipo: "banco", liberacao: { id: "l1", raiz: "10000001", tipo: "banco", valor: "237", observacao: "por telefone", liberado_em: "2026-12-23T01:30:00Z", quem: "Ana" } }] });
    expect(screen.getByRole("listitem").textContent).toMatch(/Conferido e liberado por Ana em 22\/12\/2026.*22:30: por telefone/);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
