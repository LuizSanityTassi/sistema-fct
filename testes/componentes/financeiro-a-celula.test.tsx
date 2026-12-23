import type * as Navegacao from "next/navigation";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CampoTexto } from "@/app/(app)/financeiro/caixa/campo-texto";
import type { RespostaCelula } from "@/app/(app)/financeiro/caixa-contabil/actions";
import { CelulaEditavel } from "@/app/(app)/financeiro/caixa-contabil/celula-editavel";
import { Demonstrativo } from "@/app/(app)/financeiro/dre/demonstrativo";
import { TabelaDiaria } from "@/app/(app)/financeiro/fluxo-caixa/tabela-diaria";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof Navegacao>()), useRouter: () => ({ refresh }) }));

type Acao = (fd: FormData) => Promise<RespostaCelula>;
const ALUGUEL = { rotulo: "Aluguel, outubro de 2026", campos: { linha: "aluguel", competencia: "2026-10" }, valorAtual: 1000, exibicao: "1.000", podeEditar: true };
const naTabela = (celulas: React.ReactNode) => (
  <table>
    <tbody>
      <tr>{celulas}</tr>
    </tbody>
  </table>
);
const enviado = (acao: ReturnType<typeof vi.fn<Acao>>, i = 0) => Object.fromEntries(acao.mock.calls[i][0]);

beforeEach(() => refresh.mockClear());

describe("célula editável do financeiro", () => {
  it("só com o teclado: chega com Tab, abre com Enter, salva com Enter e devolve o foco", async () => {
    const acao = vi.fn<Acao>(async () => ({ ok: true }));
    render(naTabela(<CelulaEditavel action={acao} {...ALUGUEL} />));
    const quem = userEvent.setup();
    await quem.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Aluguel, outubro de 2026: 1.000" }));
    await quem.keyboard("{Enter}");
    const campo = screen.getByRole("textbox", { name: "Aluguel, outubro de 2026" });
    expect(document.activeElement).toBe(campo);
    await quem.clear(campo);
    await quem.keyboard("1200{Enter}");
    expect(enviado(acao)).toEqual({ linha: "aluguel", competencia: "2026-10", valor: "1200" });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Aluguel/ }));
  });

  it("Tab salva e segue para a célula do lado; Esc desiste sem gravar", async () => {
    const acao = vi.fn<Acao>(async () => ({ ok: true }));
    render(
      naTabela(
        <>
          <CelulaEditavel action={acao} {...ALUGUEL} />
          <CelulaEditavel action={acao} {...ALUGUEL} rotulo="Aluguel, novembro de 2026" campos={{ linha: "aluguel", competencia: "2026-11" }} />
        </>,
      ),
    );
    const quem = userEvent.setup();
    await quem.click(screen.getByRole("button", { name: /outubro/ }));
    await quem.keyboard("5");
    await quem.tab();
    expect(enviado(acao).valor).toBe("10005");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /novembro/ }));
    await quem.keyboard("{Enter}999{Escape}");
    expect(acao).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /novembro/ }));
  });

  it("a recusa aparece escrita na célula, e reabrir traz o que foi digitado para corrigir", async () => {
    const respostas: RespostaCelula[] = [{ erro: "Valor inválido." }, { ok: true }];
    const acao = vi.fn<Acao>(async () => respostas.shift()!);
    render(naTabela(<CelulaEditavel action={acao} {...ALUGUEL} />));
    const quem = userEvent.setup();
    await quem.click(screen.getByRole("button", { name: /^Aluguel/ }));
    await quem.keyboard("x{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Valor inválido.");
    expect(refresh).not.toHaveBeenCalled();
    await quem.click(screen.getByRole("alert"));
    expect(screen.getByRole<HTMLInputElement>("textbox").value).toBe("1000x");
    await quem.keyboard("{Backspace}5{Enter}");
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(enviado(acao, 1).valor).toBe("10005");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("caiu a conexão: a célula volta ao normal e diz que não deu para confirmar", async () => {
    render(naTabela(<CelulaEditavel action={async () => Promise.reject(new Error("fetch failed"))} {...ALUGUEL} />));
    const quem = userEvent.setup();
    await quem.click(screen.getByRole("button", { name: /^Aluguel/ }));
    await quem.keyboard("5{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/Não deu para confirmar/);
    await quem.click(screen.getByRole("button", { name: /^Aluguel/ }));
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("o erro de um dia não fica na célula ao abrir outro dia", async () => {
    const acao: Acao = async () => ({ erro: "Valor inválido." });
    const tela = render(naTabela(<CelulaEditavel action={acao} {...ALUGUEL} campos={{ data: "2026-10-01" }} />));
    const quem = userEvent.setup();
    await quem.click(screen.getByRole("button", { name: /^Aluguel/ }));
    await quem.keyboard("x{Enter}");
    await screen.findByRole("alert");
    tela.rerender(naTabela(<CelulaEditavel action={acao} {...ALUGUEL} campos={{ data: "2026-10-02" }} />));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("quem só consulta não ganha botão, e a memória de cálculo é lida em voz alta", () => {
    render(naTabela(<CelulaEditavel action={async () => ({})} {...ALUGUEL} podeEditar={false} base={1000} conta="900+100" />));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByLabelText("memória de cálculo: 900+100")).toBeTruthy();
  });

  it("no demonstrativo, cada valor diz a conta e o mês", () => {
    const campos = { "2026-10|vendas": { valor: 500, conta: null, manual: false } };
    render(<Demonstrativo meses={["2026-10"]} porMes={new Map([["2026-10", { vendas: 500 }]])} editar={{ salvar: async () => ({}), empresa: "E", filial: "F", destacar: false, campos }} />);
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([expect.stringMatching(/^.+, outubro de 2026: R\$\s500/)]);
  });
});

describe("caixa e fluxo", () => {
  it("motivo da diferença: tem nome, e o erro aparece escrito", async () => {
    render(<CampoTexto action={async () => ({ erro: "Dia fechado." })} campos={{ campo: "conf_motivo" }} valorAtual="" rotulo="Motivo da diferença, VARELA" podeEditar />);
    const quem = userEvent.setup();
    await quem.type(screen.getByRole("textbox", { name: "Motivo da diferença, VARELA" }), "troco");
    await quem.tab();
    expect((await screen.findByRole("alert")).textContent).toBe("Dia fechado.");
  });

  it("as categorias do a pagar abrem com um toque", async () => {
    const linha = { data: "2026-10-01", rotulo: "01/10/2026", semana: "Quinta", especial: null, hoje: false, receber: 0, cartao: 0, pagar: 300, pagarCategorias: { "Despesas fixas": 100, Boletos: 200 }, motivo: null, motivoAuto: null };
    render(<TabelaDiaria linhas={[linha]} empresa="VARELA" podeEditar={false} tituloMes="Outubro" diaPesado={1000} />);
    const detalhe = screen.getByText("(300,00)").closest("details")!;
    expect(detalhe.open).toBe(false);
    await userEvent.click(screen.getByText("(300,00)"));
    expect(detalhe.open).toBe(true);
    expect([...detalhe.querySelectorAll("li")].map((l) => l.textContent)).toEqual(["Boletos: R$ 200,00", "Despesas fixas: R$ 100,00"]);
  });
});
