import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AcoesConferencia } from "@/app/(app)/financeiro/comprovantes/[id]/acoes-conferencia";
import { ConferenciaLista, type LinhaConferencia } from "@/app/(app)/financeiro/comprovantes/conferencia-lista";

const irPara = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: irPara, refresh: () => {} }) }));
vi.mock("@/app/(app)/comprovantes/actions", () => ({}));
beforeEach(() => irPara.mockClear());

const FILTROS = "filial=loja-1&de=2026-11-01&ate=2026-11-30&conferencia=pendente&pagina=2";
const linha: LinhaConferencia = {
  id: "c1", loja: "001", lojaNome: "Loja 1", tipo: "Convênio", empresa: "Empresa", cliente: "Cliente", valor: "R$ 10,00", parcelas: 1, compra: "10/11/2026",
  anexos: [{ id: "a1", nome: "cupom.pdf", imagem: false }], conferencia: "pendente", obs: null, cancelado: false, cadastro: "Loja",
};

describe("conferência de comprovantes seguindo a lista", () => {
  it("cada comprovante abre com os filtros da lista", () => {
    render(<ConferenciaLista linhas={[linha]} filtros={FILTROS} action={async () => ({})} podeConferir />);
    const paraConferir = screen.getAllByRole("link").map((l) => l.getAttribute("href")).filter((h) => h?.startsWith("/financeiro/"));
    expect(paraConferir).toEqual(Array(3).fill(`/financeiro/comprovantes/c1?${FILTROS}`));
  });

  it.each([
    [{ ok: "Conferido." }, true, [`/financeiro/comprovantes/c2?${FILTROS}`]],
    [{ ok: "Conferido." }, false, []],
    [{ erro: "Não consegui gravar a conferência agora." }, true, []],
  ])("depois de gravar %j (seguir: %s), vai para %j", async (resposta, seguir, destino) => {
    render(<AcoesConferencia action={async () => resposta} conferencia="pendente" temAnexo proximo={`/financeiro/comprovantes/c2?${FILTROS}`} />);
    if (!seguir) fireEvent.click(screen.getByLabelText("Depois de gravar, abrir o próximo a conferir"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Conferido" })));
    expect(irPara.mock.calls.flat()).toEqual(destino);
  });
});
