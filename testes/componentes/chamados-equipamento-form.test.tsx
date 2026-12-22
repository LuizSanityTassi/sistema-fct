import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { EstadoAtivo } from "@/app/(app)/ti/ativos/actions";
import { AtivoForm } from "@/app/(app)/ti/ativos/ativo-form";

const UNIDADES = [{ id: "loja", codigo: "F001", nome: "Centro", ativo: true, grupo: "Lojas" }];
const ANA = { id: "ana", nome: "Ana Teste", cargo: "Gerente", unidade: "F001" };
const VALORES = { branch_id: "loja", tipo: "computador", descricao: "Desktop", status: "em_uso", responsavel_employee_id: "bia" };

function abrir(p: Partial<React.ComponentProps<typeof AtivoForm>> = {}) {
  const enviados: Record<string, unknown>[] = [];
  const action = async (_: EstadoAtivo, fd: FormData) => (enviados.push(Object.fromEntries(fd)), {});
  render(<AtivoForm action={action} unidades={UNIDADES} funcionarios={[ANA]} valores={VALORES} voltarPara="/ti/ativos" {...p} />);
  return enviados;
}
const campo = () => screen.getByLabelText<HTMLSelectElement>(/^Responsável/);
const salvar = () => userEvent.setup().click(screen.getByRole("button", { name: "Salvar" }));

describe("responsável no formulário do equipamento", () => {
  it("quem está de férias continua selecionado, com a situação ao lado, e segue no envio", async () => {
    const enviados = abrir({ responsavelAtual: { nome: "Bia Teste", status: "ferias" } });
    expect(campo().selectedOptions[0].textContent).toBe("Bia Teste (férias)");
    await salvar();
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({ responsavel_employee_id: "bia", responsavel_anterior: "bia" });
  });

  it("para a TI, que não vê funcionários, o atual aparece como mantido e a tela explica a lista vazia", async () => {
    const enviados = abrir({ funcionarios: [], responsavelAtual: null });
    expect(campo().selectedOptions[0].textContent).toBe("Responsável atual (mantido)");
    expect(screen.getByText(/Só o administrador vê a lista de funcionários/)).toBeTruthy();
    await salvar();
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({ responsavel_employee_id: "bia", responsavel_anterior: "bia" });
  });

  it.each([
    ["trocar", "ana"],
    ["tirar", ""],
  ])("dá para %s de propósito", async (_, escolha) => {
    const enviados = abrir({ responsavelAtual: { nome: "Bia Teste", status: "desligado" } });
    await userEvent.setup().selectOptions(campo(), escolha);
    await salvar();
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(enviados[0]).toMatchObject({ responsavel_employee_id: escolha, responsavel_anterior: "bia" });
  });
});
