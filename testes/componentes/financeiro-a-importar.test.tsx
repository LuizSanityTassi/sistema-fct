import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ImportarDreForm } from "@/app/(app)/financeiro/dre/importar/importar-form";
import type { EstadoDre } from "@/app/(app)/financeiro/dre/importar/actions";
import { ImportarForm } from "@/app/(app)/financeiro/importar/importar-form";
import type { EstadoImportacao } from "@/app/(app)/financeiro/importar/actions";

vi.mock("@/lib/arquivos/enviar", () => ({ enviarParaEntrada: async (a: File) => ({ caminho: `pessoa/x/${a.name}` }) }));

const MB = 1024 * 1024;
const planilha = (nome: string, tamanho = 10) => new File([new Uint8Array(tamanho)], nome);
function escolher(campo: HTMLInputElement, ...arquivos: File[]) {
  const dt = new DataTransfer();
  for (const a of arquivos) dt.items.add(a);
  campo.files = dt.files;
  fireEvent.change(campo);
}
const botao = (nome: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name: nome });

describe("importar do Omie", () => {
  const analise: EstadoImportacao["analise"] = { total: 2, novos: 2, dupArquivo: 0, dupBanco: 0, mesFechado: 0, invalidos: 0, totalPagar: 10, totalReceber: 0, categoriasNovas: [], mesesFechados: [], amostra: [], porSituacao: { novo: 2 } };
  const abrir = () => {
    const enviados: FormData[] = [];
    render(<ImportarForm action={async (_, fd) => (enviados.push(fd), { analise })} anoPadrao={2026} hoje="2026-12-10" mesPadrao="2026-11" />);
    return enviados;
  };
  const arquivos = () => screen.getByLabelText<HTMLInputElement>(/Arquivos/);
  const chegou = (n: number) => waitFor(() => expect(document.querySelectorAll("[name=arquivos__entrada]")).toHaveLength(n));

  it("planilha de 10 MB vai direto e a prévia leva só a referência", async () => {
    const enviados = abrir();
    const quem = userEvent.setup();
    escolher(arquivos(), planilha("nov.xlsx", 10 * MB));
    await chegou(1);
    await quem.click(botao("Analisar (prévia)"));
    await screen.findByRole("button", { name: "Importar 2 novos" });
    expect(enviados[0].get("arquivos__entrada")).toBe(JSON.stringify({ caminho: "pessoa/x/nov.xlsx", nome: "nov.xlsx" }));
    expect([enviados[0].get("etapa"), enviados[0].getAll("arquivos")]).toEqual(["analisar", []]);
  });

  it("mudou o arquivo ou o mês depois da prévia: pede para analisar de novo antes de importar", async () => {
    abrir();
    const quem = userEvent.setup();
    escolher(arquivos(), planilha("nov.xlsx"));
    await chegou(1);
    await quem.click(botao("Analisar (prévia)"));
    await waitFor(() => expect(botao("Importar 2 novos").disabled).toBe(false));

    await quem.click(screen.getByLabelText(/importar também os duplicados/));
    expect(botao("Importar 2 novos").disabled).toBe(false);

    escolher(arquivos(), planilha("outra.xlsx"));
    await chegou(2);
    expect(botao("Importar 2 novos").disabled).toBe(true);
    expect(screen.getByText(/analise de novo antes de importar/)).toBeTruthy();
    await quem.click(botao("Analisar (prévia)"));
    await waitFor(() => expect(botao("Importar 2 novos").disabled).toBe(false));

    fireEvent.change(screen.getByLabelText(/Mês a importar/), { target: { value: "2026-10" } });
    expect(botao("Importar 2 novos").disabled).toBe(true);
  });
});

describe("importar a planilha da DRE", () => {
  const previa: EstadoDre["previa"] = {
    empresa: "EMPRESA", filiais: [], abasIgnoradas: [], meses: ["2026-11"], mesesSemVendas: [], porMes: [{ mes: "2026-11", vendas: 100, lucro: 10 }], diferencas: [], semCadastro: [], foraDaDre: [], valores: 2, substitui: [],
  };

  it("outra planilha com o mesmo nome precisa ser conferida de novo", async () => {
    render(<ImportarDreForm conferir={async () => ({ previa, nomeArquivo: "dre.xlsx" })} importar={async () => ({})} />);
    const quem = userEvent.setup();
    const campo = () => screen.getByLabelText<HTMLInputElement>(/Planilha “DRE POR FILIAIS”/);
    const chegou = () => waitFor(() => expect(document.querySelector("[name=arquivo__entrada]")).not.toBeNull());
    escolher(campo(), planilha("dre.xlsx"));
    await chegou();
    await quem.click(botao("Conferir"));
    await waitFor(() => expect(botao(/Importar nov/).disabled).toBe(false));
    escolher(campo(), planilha("dre.xlsx", 20));
    await chegou();
    expect(botao(/Importar nov/).disabled).toBe(true);
    await quem.click(botao("Conferir"));
    await waitFor(() => expect(botao(/Importar nov/).disabled).toBe(false));
  });
});
