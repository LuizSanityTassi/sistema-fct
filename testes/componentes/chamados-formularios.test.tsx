import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ComentarioForm } from "@/app/(app)/chamados/acoes-chamado";
import type { EstadoChamado } from "@/app/(app)/chamados/actions";
import { ChamadoForm } from "@/app/(app)/chamados/chamado-form";

vi.mock("@/lib/arquivos/enviar", () => ({ enviarParaEntrada: async (a: File) => ({ caminho: `pessoa/x/${a.name}` }) }));

const REFERENCIA = JSON.stringify({ caminho: "pessoa/x/geladeira.jpg", nome: "geladeira.jpg" });

/** Escolhe um arquivo maior do que a Vercel aceita no formulário e espera ele chegar à entrada. */
async function anexarFotoGrande(campo: HTMLElement) {
  const dt = new DataTransfer();
  dt.items.add(new File([new Uint8Array(9 * 1024 * 1024)], "geladeira.jpg", { type: "image/jpeg" }));
  (campo as HTMLInputElement).files = dt.files;
  fireEvent.change(campo);
  await waitFor(() => expect(document.querySelector("[name=arquivo__entrada]")).not.toBeNull());
}
const guardar = () => {
  const enviados: [string, unknown][][] = [];
  return { enviados, acao: async (_: EstadoChamado, fd: FormData) => (enviados.push([...fd]), {}) };
};

describe("formulários do chamado", () => {
  it("abrir: a foto grande vai como referência, junto com o código do formulário", async () => {
    const { enviados, acao } = guardar();
    render(<ChamadoForm action={acao} unidades={[]} unidadePadrao={null} pedido="codigo-do-formulario" inicial={{ titulo: "Geladeira parada", tipo: "manutencoes" }} />);
    await anexarFotoGrande(screen.getByLabelText(/Anexo/));
    await userEvent.setup().click(screen.getByRole("button", { name: "Abrir chamado" }));
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(Object.fromEntries(enviados[0])).toEqual({ pedido: "codigo-do-formulario", titulo: "Geladeira parada", tipo: "manutencoes", branch_id: "", descricao: "", arquivo__entrada: REFERENCIA });
  });

  it("comentar: idem, e o campo tem nome para o leitor de tela", async () => {
    const { enviados, acao } = guardar();
    render(<ComentarioForm action={acao} />);
    await anexarFotoGrande(screen.getByLabelText("Anexo"));
    await userEvent.setup().click(screen.getByRole("button", { name: "Comentar" }));
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(Object.fromEntries(enviados[0])).toEqual({ comentario: "", arquivo__entrada: REFERENCIA });
  });
});
