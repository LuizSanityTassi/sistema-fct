import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DOCUMENTOS_CONTRATACAO } from "@/lib/rh/contratacao";

const convites = vi.hoisted((): (string | undefined)[] => []);
vi.mock("@/lib/arquivos/enviar", () => ({ enviarParaEntrada: async (a: File, convite?: string) => (convites.push(convite), { caminho: `pessoa/x/${a.name}` }) }));

import { DevolverForm } from "@/app/(app)/rh/assinaturas/devolver-form";
import { HoleriteForm } from "@/app/(app)/rh/folha/holerite-form";
import { AsoForm } from "@/app/(app)/rh/funcionarios/[id]/aso-form";
import { DocumentoForm } from "@/app/(app)/rh/funcionarios/[id]/documento-form";
import { CodigosContabilidadeForm } from "@/app/(app)/rh/lancamentos/configuracao/codigos-form";
import { ImportarRhForm } from "@/app/(app)/rh/lancamentos/importar/importar-form";
import { FormularioContratacao } from "@/app/contratar/[token]/formulario-contratacao";

const pdf = () => new File(["x"], "arquivo.pdf", { type: "application/pdf" });
const xlsx = () => new File(["x"], "planilha.xlsx");
/** Escolhe como o navegador: põe o arquivo no campo e avisa. */
function escolher(campo: HTMLInputElement, arquivo: File) {
  const dt = new DataTransfer();
  dt.items.add(arquivo);
  campo.files = dt.files;
  fireEvent.change(campo);
}
const campoDeArquivo = () => document.querySelector<HTMLInputElement>("input[type=file]")!;

/** Cada formulário recebe uma ação que só anota o que chegou. */
type Acao = (_: object, fd: FormData) => Promise<object>;
const TELAS: { nome: string; campo: string; arquivo: () => File; botao: RegExp; tela: (acao: Acao) => React.ReactNode }[] = [
  { nome: "laudo do ASO", campo: "arquivo", arquivo: pdf, botao: /Registrar$/, tela: (a) => <AsoForm action={a} /> },
  { nome: "documento da ficha", campo: "arquivo", arquivo: pdf, botao: /^Enviar$/, tela: (a) => <DocumentoForm action={a} /> },
  { nome: "documento assinado", campo: "arquivo", arquivo: pdf, botao: /Devolver assinado/, tela: (a) => <DevolverForm action={a} nome="Contrato" /> },
  { nome: "holerite", campo: "arquivo", arquivo: pdf, botao: /^Enviar$/, tela: (a) => <HoleriteForm action={a} temHolerite={false} /> },
  { nome: "planilha do RH", campo: "arquivo", arquivo: xlsx, botao: /Analisar/, tela: (a) => <ImportarRhForm action={a} competencia="2026-11" /> },
  { nome: "planilhas da contabilidade", campo: "planilhas", arquivo: xlsx, botao: /Atualizar códigos/, tela: (a) => <CodigosContabilidadeForm action={a} /> },
  { nome: "documentos da contratação", campo: "doc_rg_cpf", arquivo: pdf, botao: /^Enviar$/, tela: (a) => <FormularioContratacao action={a} token="token-do-link" nomePrevisto={null} /> },
];

describe("formulários com arquivo em Recursos Humanos", () => {
  it.each(TELAS)("$nome: o arquivo vai direto e o formulário leva só a referência", async ({ campo, arquivo, botao, tela }) => {
    const recebidos: [string, unknown][][] = [];
    render(tela(async (_, fd) => (recebidos.push([...fd]), { erro: "Confira os campos destacados." })));
    const quem = userEvent.setup();
    document.querySelectorAll("details").forEach((d) => (d.open = true));
    escolher(campoDeArquivo(), arquivo());
    await waitFor(() => expect(document.querySelector(`[name=${campo}__entrada]`)).not.toBeNull());
    await quem.click(screen.getByRole("button", { name: botao }));
    await waitFor(() => expect(recebidos).toHaveLength(1));
    expect(recebidos[0].filter(([, v]) => v instanceof File && v.size > 0)).toEqual([]);
    expect(recebidos[0].filter(([c]) => c === `${campo}__entrada`)).toHaveLength(1);
    // a ação voltou com erro: o arquivo continua escolhido
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: botao }).disabled).toBe(false));
    expect(document.querySelector(`[name=${campo}__entrada]`)).not.toBeNull();
  });

  it("no link de contratação, o envio usa o token e aceita foto da galeria ou PDF", () => {
    convites.length = 0;
    render(<FormularioContratacao action={async () => ({})} token="token-do-link" nomePrevisto={null} />);
    const campos = document.querySelectorAll<HTMLInputElement>("input[type=file]");
    expect(campos).toHaveLength(DOCUMENTOS_CONTRATACAO.length);
    for (const c of campos) expect(c.getAttribute("capture")).toBeNull();
    escolher(campos[0], pdf());
    return waitFor(() => expect(convites).toEqual(["token-do-link"]));
  });

  it("depois de gravar a planilha do RH, o campo volta vazio para o próximo arquivo", async () => {
    const analise = { competencia: "2026-11", arquivo: "planilha.xlsx", abas: [], abasIgnoradas: [], encontrados: 1, naoEncontrados: [], ambiguos: [], novos: 1, alterados: 0, iguais: 0, porEvento: [], avisos: [], alteracoes: [], foraDaPlanilha: [], quebraFarmaceuticos: [], duplicados: [], parecidos: [], observacoes: 0 };
    render(<ImportarRhForm competencia="2026-11" action={async (_, fd) => (fd.get("etapa") === "gravar" ? { analise, gravado: { valores: 1, observacoes: 0 } } : { analise })} />);
    const quem = userEvent.setup();
    escolher(campoDeArquivo(), xlsx());
    await waitFor(() => expect(document.querySelector("[name=arquivo__entrada]")).not.toBeNull());
    await quem.click(screen.getByRole("button", { name: /Analisar/ }));
    await quem.click(await screen.findByRole("button", { name: /Gravar 1/ }));
    await screen.findByText(/Importado: 1 valor/);
    expect(document.querySelector("[name=arquivo__entrada]")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Analisar/ }).disabled).toBe(true);
  });
});
