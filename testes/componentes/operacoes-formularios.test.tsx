import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ recebidos: [] as FormData[] }));
vi.mock("@/lib/arquivos/enviar", () => ({ enviarParaEntrada: async (a: File) => ({ caminho: `pessoa/x/${a.name}` }) }));
vi.mock("@/app/(app)/filiais/documentos-actions", () => ({ salvarDocumentoFilial: async (_: unknown, fd: FormData) => (t.recebidos.push(fd), { erro: "Outro campo errado" }) }));

import { DocumentoForm } from "@/app/(app)/filiais/[id]/documentos/[tipo]/documento-form";

describe("formulário do alvará", () => {
  it("arquivo de 6 MB sai do formulário como referência, e o que foi digitado continua na tela depois de um erro", async () => {
    render(<DocumentoForm branchId="b1" tipo="crf" valores={{ andamento: "emitido", numero: "1", emissao: null, vencimento: null, observacao: null }} anexo={null} voltarPara="/filiais/b1" />);
    const quem = userEvent.setup();
    const numero = screen.getByLabelText<HTMLInputElement>(/Número/);
    await quem.clear(numero);
    await quem.type(numero, "999");
    const campo = screen.getByLabelText<HTMLInputElement>(/Arquivo do documento/);
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(6 * 1024 * 1024)], "alvara.pdf", { type: "application/pdf" }));
    campo.files = dt.files;
    fireEvent.change(campo);
    await waitFor(() => expect(document.querySelector("[name=anexo__entrada]")).not.toBeNull());
    await quem.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText("Outro campo errado");
    const enviado = Object.fromEntries(t.recebidos[0]);
    expect(enviado).toMatchObject({ numero: "999", anexo__entrada: JSON.stringify({ caminho: "pessoa/x/alvara.pdf", nome: "alvara.pdf" }) });
    expect(Object.values(enviado).some((v) => v instanceof File && v.size > 0)).toBe(false);
    expect(numero.value).toBe("999");
  });
});
