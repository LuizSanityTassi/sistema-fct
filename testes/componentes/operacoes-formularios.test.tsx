import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const t = vi.hoisted(() => ({ recebidos: [] as FormData[] }));
vi.mock("@/lib/arquivos/enviar", () => ({ enviarParaEntrada: async (a: File) => ({ caminho: `pessoa/x/${a.name}` }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("@/app/(app)/sangrias/actions", () => ({}));
vi.mock("@/app/(app)/comprovantes/actions", () => ({}));
vi.mock("@/app/(app)/filiais/documentos-actions", () => ({ salvarDocumentoFilial: async (_: unknown, fd: FormData) => (t.recebidos.push(fd), { erro: "Outro campo errado" }) }));

import { ComprovanteForm } from "@/app/(app)/comprovantes/novo/comprovante-form";
import { DocumentoForm } from "@/app/(app)/filiais/[id]/documentos/[tipo]/documento-form";
import { SangriaForm } from "@/app/(app)/sangrias/nova/sangria-form";

const LOJAS = [{ id: "b1", codigo: "001", nome: "Loja 1", empresa: null, rede: null }];

describe.each([
  ["nova sangria", () => <SangriaForm lojas={LOJAS} contas={[]} hoje="2026-11-30" />, /^Valor/],
  ["novo comprovante", () => <ComprovanteForm lojas={LOJAS} hoje="2026-11-30" />, /^Total da venda/],
])("%s: o valor entendido aparece antes de gravar", (_, formulario, rotulo) => {
  it.each([
    ["48,21", "Vai ser gravado: R$ 48,21"],
    ["2.500", "Vai ser gravado: R$ 2.500,00"],
    ["48210", "Vai ser gravado: R$ 48.210,00"],
    ["48,210", "Confira o valor: os centavos vão depois da vírgula, como em 48,21 ou 1.250,00."],
    ["-5", "Confira o valor: os centavos vão depois da vírgula, como em 48,21 ou 1.250,00."],
    ["0", undefined],
    ["", undefined],
  ])("“%s” → %s", (digitado, esperado) => {
    render(formulario());
    const campo = screen.getByLabelText(rotulo);
    fireEvent.change(campo, { target: { value: digitado } });
    const recado = document.getElementById(campo.getAttribute("aria-describedby") ?? "");
    expect(recado?.textContent?.replace(/\s/g, " ")).toBe(esperado);
  });
});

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
