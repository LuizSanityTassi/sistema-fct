// A faixa "de quando são os dados": falha na consulta é dita, e o que está velho vira aviso.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/data/atualizacao", () => ({ atualizacaoDasFontes: vi.fn() }));
const { DataDosDados } = await import("@/components/layout/dados-atualizados");

describe("data dos dados", () => {
  it("consulta que falhou não some da tela", () => {
    render(<DataDosDados lista={null} />);
    expect(screen.getByText("Não foi possível consultar de quando são estes dados.")).toBeTruthy();
  });
  it("tudo em dia: uma linha discreta, sem alerta", () => {
    render(<DataDosDados lista={[{ nome: "Vendas fechadas do Trier", texto: "atualizado hoje às 06h00", velho: false }]} />);
    expect(screen.getByText("Vendas fechadas do Trier: atualizado hoje às 06h00")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("uma fonte velha: alerta só dela, e as outras seguem com a data", () => {
    render(<DataDosDados lista={[{ nome: "Retorno do banco: Um", texto: "sem arquivo novo", velho: true }, { nome: "Conciliação", texto: "atualizado hoje às 09h10", velho: false }]} />);
    const alerta = screen.getByRole("alert").textContent;
    expect(alerta).toContain("Retorno do banco: Um: sem arquivo novo.");
    expect(alerta).not.toContain("Conciliação");
    expect(screen.getByText("Conciliação: atualizado hoje às 09h10")).toBeTruthy();
  });
});
