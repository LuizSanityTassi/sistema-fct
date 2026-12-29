import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AutomaticaPainel } from "@/app/(app)/conciliacao/robos/automatica-painel";

const V = "Dois (1–112)", I = "Três (201–205)";
const r = (faixas: string[], faltam: string[]) => ({ resultado: { quando: "2026-12-29T12:10:00Z", manual: true, dda: 3, ms: 1, faixas: faixas.map((faixa) => ({ faixa, id: faixa, pctBateu: 0.9 })), faltam } });
const clicar = async (rodar: Parameters<typeof AutomaticaPainel>[0]["rodar"]) => {
  render(<AutomaticaPainel rodar={rodar} ultima={null} podeRodar />);
  await userEvent.click(screen.getByRole("button", { name: "Rodar agora" }));
};

it("um clique segue sozinho até a última empresa", async () => {
  const rodar = vi.fn().mockResolvedValueOnce(r(["Um"], [V, I])).mockResolvedValueOnce(r(["Um", V], [I])).mockResolvedValueOnce(r(["Um", V, I], []));
  await clicar(rodar);
  expect(await screen.findByText("Rodada completa")).toBeTruthy();
  expect(rodar.mock.calls).toEqual([[], [true], [true]]);
});

it("para quando outra chamada já está cuidando do resto, e quando dá erro", async () => {
  const parado = vi.fn().mockResolvedValue(r(["Um"], [V, I]));
  await clicar(parado);
  expect(await screen.findByText(/Conciliou 1 de 3 faixas; faltam/)).toBeTruthy();
  expect(parado).toHaveBeenCalledTimes(2);
});

it("se a conexão cair no meio, mostra o que já foi feito e avisa", async () => {
  await clicar(vi.fn().mockResolvedValueOnce(r(["Um"], [V])).mockRejectedValueOnce(new Error("504")));
  expect(await screen.findByText(/As faixas já conciliadas estão guardadas/)).toBeTruthy();
  await waitFor(() => expect(screen.getByText(/Conciliou 1 de 2 faixas; falta Dois/)).toBeTruthy());
});
