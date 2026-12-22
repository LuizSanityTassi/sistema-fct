import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { UsuarioForm } from "@/app/(app)/configuracoes/usuarios/usuario-form";

const papel = () => screen.getByLabelText<HTMLSelectElement>(/^Papel/);

describe("convidar usuário", () => {
  it("depois de um erro, o papel e o e-mail continuam os que a pessoa escolheu", async () => {
    const enviados: Record<string, unknown>[] = [];
    const action = vi.fn(async (_: unknown, fd: FormData) => {
      enviados.push(Object.fromEntries(fd));
      return { erro: "Já existe um usuário com esse e-mail." };
    });
    render(<UsuarioForm action={action} unidades={[{ id: "u1", codigo: "T001", nome: "Loja de teste", ativo: true, grupo: "Lojas" }]} modo="convite" valores={{}} />);
    const quem = userEvent.setup();
    await quem.type(screen.getByLabelText(/^E-mail/), "pessoa@teste.local");
    await quem.type(screen.getByLabelText(/^Nome/), "Pessoa de Teste");
    await quem.selectOptions(papel(), "gerente");
    await quem.click(screen.getByRole("button", { name: /convite|convidar|enviar|salvar/i }));

    await screen.findByText("Já existe um usuário com esse e-mail.");
    expect(enviados[0]).toMatchObject({ papel: "gerente", email: "pessoa@teste.local" });
    expect(papel().value).toBe("gerente");
    expect(screen.getByLabelText<HTMLInputElement>(/^E-mail/).value).toBe("pessoa@teste.local");

    // corrige e manda de novo: vai o mesmo papel, nunca Administrador
    await quem.click(screen.getByRole("button", { name: /convite|convidar|enviar|salvar/i }));
    await waitFor(() => expect(enviados).toHaveLength(2));
    expect(enviados[1]).toMatchObject({ papel: "gerente", email: "pessoa@teste.local" });
  });
});
