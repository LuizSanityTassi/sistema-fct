// Tela Retiradas de caixa: o formulário de conferência e as duas tabelas da loja.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ConferenciaRetiradaForm } from "@/app/(app)/financeiro/retiradas/conferencia-form";
import { TabelaDeclarados, TabelaRetiradas } from "@/app/(app)/financeiro/retiradas/tabelas";
import type { Declarado, Retirada } from "@/lib/data/retiradas";

const comentario = () => screen.getByLabelText<HTMLInputElement>("Comentário");
const conferido = () => screen.getByLabelText<HTMLInputElement>("Conferido");
const salvar = () => screen.getByRole("button", { name: "Salvar" });

describe("formulário da conferência", () => {
  it("se a gravação falhar, o comentário e a marca continuam na tela", async () => {
    render(<ConferenciaRetiradaForm filtros={{ filial: "loja" }} conferido={false} action={async () => ({ erro: "Não foi possível salvar. Tente de novo." })} />);
    const quem = userEvent.setup();
    await quem.type(comentario(), "Texto longo");
    await quem.click(conferido());
    await quem.click(salvar());
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Não foi possível salvar. Tente de novo.");
    expect([comentario().value, conferido().checked]).toEqual(["Texto longo", true]);
  });

  it("numa loja conferida a caixa já vem marcada: comentar não desfaz, desmarcar desfaz", async () => {
    const enviados: Record<string, unknown>[] = [];
    render(<ConferenciaRetiradaForm filtros={{ filial: "loja", conta: undefined }} conferido action={async (_, fd) => (enviados.push(Object.fromEntries(fd)), { ok: "Salvo." })} />);
    const quem = userEvent.setup();
    await quem.type(comentario(), "Tudo certo");
    await quem.click(salvar());
    await screen.findByText("Salvo.");
    expect(comentario().value).toBe("");
    await quem.click(conferido());
    await quem.click(salvar());
    await screen.findByText("Salvo.");
    expect(enviados).toEqual([{ filial: "loja", comentario: "Tudo certo", conferido: "on" }, { filial: "loja", comentario: "" }]);
  });
});

const retirada = (l: Partial<Retirada> = {}): Retirada => ({ id: "r1", branchId: "loja", caixa: null, data: "2026-12-07", hora: "10:00:00", operador: "OPERADOR", valor: 10, ...l });
const declarado: Declarado = { id: "d1", branchId: "loja", deposito: "2026-12-08", retirada: "2026-12-07", contaId: null, banco: "Banco", numero: null, valor: 10, situacao: "pendente", observacao: null };

/** Quantas colunas cada linha ocupa, no computador e no celular (onde as células `hidden sm:table-cell` somem). */
function colunas() {
  const linhas = within(screen.getByRole("table")).getAllByRole("row");
  const contar = (l: HTMLElement, celular: boolean) =>
    [...l.children].filter((c) => !celular || !c.classList.contains("hidden")).reduce((n, c) => n + (c as HTMLTableCellElement).colSpan, 0);
  return { computador: linhas.map((l) => contar(l, false)), celular: linhas.map((l) => contar(l, true)) };
}

describe("tabelas da loja", () => {
  it.each([
    ["retiradas sem o número do caixa", <TabelaRetiradas key="1" retiradas={[retirada()]} total={10} />, 4, 2],
    ["retiradas com o número do caixa", <TabelaRetiradas key="2" retiradas={[retirada({ caixa: 3 }), retirada({ id: "r2" })]} total={20} />, 5, 3],
    ["depósitos", <TabelaDeclarados key="3" declarados={[declarado]} total={10} />, 4, 3],
  ])("%s: o total fica embaixo dos valores, no computador e no celular", (_, tabela, computador, celular) => {
    render(tabela);
    const c = colunas();
    expect(new Set(c.computador)).toEqual(new Set([computador]));
    expect(new Set(c.celular)).toEqual(new Set([celular]));
  });

  it("a coluna Caixa só aparece quando o Trier manda o número", () => {
    const { rerender } = render(<TabelaRetiradas retiradas={[retirada()]} total={10} />);
    expect(screen.queryByRole("columnheader", { name: "Caixa" })).toBeNull();
    rerender(<TabelaRetiradas retiradas={[retirada({ caixa: 3 })]} total={10} />);
    expect(screen.getByRole("columnheader", { name: "Caixa" })).toBeTruthy();
  });
});
