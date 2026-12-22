import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { t, anotar } = vi.hoisted(() => {
  const t = { recebidos: [] as [string, unknown][][], resposta: {} as object, envio: null as null | object };
  return { t, anotar: async (fd: FormData) => (t.recebidos.push([...fd]), t.resposta) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/arquivos/enviar", () => ({ enviarParaEntrada: async (a: File) => t.envio ?? { caminho: `pessoa/x/${a.name}` } }));
vi.mock("@/app/(app)/micromarketing/actions", () => ({ registrarVisita: (_: object, fd: FormData) => anotar(fd) }));
vi.mock("@/app/(app)/vendas/crm/actions", () => ({ importarCrm: (_: object, fd: FormData) => anotar(fd) }));
vi.mock("@/app/cartazes/actions", () => ({
  lerPlanilhaCartazes: anotar,
  listarLaboratoriosCartaz: async () => ({ laboratorios: [] }),
  buscarProdutoCartaz: async () => ({ itens: [] }),
  produtosDoLaboratorioCartaz: async () => ({ itens: [] }),
}));

import { VisitaForm } from "@/app/(app)/micromarketing/formularios";
import { ImportarCrm } from "@/app/(app)/vendas/crm/importar-form";
import { EditorCartazes } from "@/app/cartazes/editor";

const MB = 1024 * 1024;
const arquivo = (nome: string, tamanho: number, type = "") => new File([new Uint8Array(tamanho)], nome, { type });
/** Escolhe como o navegador: põe o arquivo no campo e avisa. */
function escolher(a: File) {
  const campo = document.querySelector<HTMLInputElement>("input[type=file]")!;
  const dt = new DataTransfer();
  dt.items.add(a);
  campo.files = dt.files;
  fireEvent.change(campo);
}
const arquivosDe = (fd: [string, unknown][]) => fd.filter(([, v]) => v instanceof File && v.size > 0);

beforeEach(() => {
  t.recebidos = [];
  t.resposta = {};
  t.envio = null;
  localStorage.clear();
});

describe("arquivos do Comercial: vão direto, e o formulário leva só a referência", () => {
  it("foto da visita: com erro continua escolhida; lançada a visita, o campo volta vazio", async () => {
    t.resposta = { erro: "Confira os campos marcados." };
    render(<VisitaForm empresaId="e1" hoje="2026-12-22" />);
    const quem = userEvent.setup();
    escolher(arquivo("fachada.jpg", 6 * MB, "image/jpeg"));
    await waitFor(() => expect(document.querySelector("[name=foto__entrada]")).not.toBeNull());
    await quem.click(screen.getByRole("button", { name: /Lançar visita/ }));
    await waitFor(() => expect(t.recebidos).toHaveLength(1));
    expect(arquivosDe(t.recebidos[0])).toEqual([]);
    expect(t.recebidos[0].filter(([c]) => c === "foto__entrada")).toHaveLength(1);
    await screen.findByText("Confira os campos marcados.");
    expect(document.querySelector("[name=foto__entrada]")).not.toBeNull();

    t.resposta = { ok: "Visita lançada." };
    await quem.click(screen.getByRole("button", { name: /Lançar visita/ }));
    await screen.findByText("Visita lançada.");
    expect(document.querySelector("[name=foto__entrada]")).toBeNull();
  });

  it("CSV do CRM: vai pela referência, e o que passa de 4 MB é avisado antes de enviar", async () => {
    render(<ImportarCrm ontem="2026-12-21" hoje="2026-12-22" />);
    const quem = userEvent.setup();
    escolher(arquivo("crm.csv", 5 * MB));
    await screen.findByText(/o limite é 4 MB/);
    await quem.click(screen.getByRole("button", { name: "Enviar" }));
    expect(t.recebidos).toEqual([]);
    escolher(arquivo("crm.csv", MB));
    await waitFor(() => expect(document.querySelector("[name=arquivo__entrada]")).not.toBeNull());
    await quem.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(t.recebidos).toHaveLength(1));
    expect(arquivosDe(t.recebidos[0])).toEqual([]);
  });

  it("planilha dos cartazes: 6 MB passam; sem o envio direto, vai junto só até 4 MB", async () => {
    t.resposta = { itens: [], erro: "Não achei a coluna do preço." };
    render(<EditorCartazes base={{ produtos: 1, atualizadoEm: null }} podeTrier={false} />);
    escolher(arquivo("precos.xlsx", 6 * MB));
    await screen.findByText("Não achei a coluna do preço.");
    expect(t.recebidos[0]).toEqual([["planilha__entrada", JSON.stringify({ caminho: "pessoa/x/precos.xlsx", nome: "precos.xlsx" })]]);

    t.envio = { indisponivel: true };
    escolher(arquivo("precos.xlsx", 6 * MB));
    await screen.findByText(/só consigo ler planilha de até 4 MB/);
    expect(t.recebidos).toHaveLength(1);
    escolher(arquivo("precos.xlsx", MB));
    await waitFor(() => expect(t.recebidos).toHaveLength(2));
    expect(arquivosDe(t.recebidos[1])).toHaveLength(1);

    escolher(arquivo("precos.pdf", 10));
    await screen.findByText(/Formato não aceito/);
    expect(t.recebidos).toHaveLength(2);
  });
});
