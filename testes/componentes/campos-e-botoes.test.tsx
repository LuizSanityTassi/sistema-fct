import * as React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BotaoAcao } from "@/components/form/botao-acao";
import { SelectNativo } from "@/components/form/campo";
import { MultiSelecao } from "@/components/form/multi-selecao";
import type { ResultadoAcao } from "@/components/form/usar-acao";
import { AvisosRapidos } from "@/components/layout/avisos-rapidos";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";

const opcoes = ["", "a", "b"].map((v) => (
  <option key={v} value={v}>
    {v || "Todas"}
  </option>
));

describe("listas de escolha acompanham o que a tela mostra", () => {
  it("SelectNativo: o filtro limpo por um link volta para o começo", async () => {
    const tela = render(<SelectNativo aria-label="Situação" defaultValue="a">{opcoes}</SelectNativo>);
    const lista = () => screen.getByLabelText<HTMLSelectElement>("Situação").value;
    expect(lista()).toBe("a");
    tela.rerender(<SelectNativo aria-label="Situação" defaultValue="">{opcoes}</SelectNativo>);
    expect(lista()).toBe("");
  });

  it("SelectNativo: redesenhar com o mesmo valor não desfaz a escolha da pessoa", async () => {
    const tela = render(<SelectNativo aria-label="Situação" defaultValue="a">{opcoes}</SelectNativo>);
    await userEvent.selectOptions(screen.getByLabelText("Situação"), "b");
    tela.rerender(<SelectNativo aria-label="Situação" defaultValue="a">{opcoes}</SelectNativo>);
    expect(screen.getByLabelText<HTMLSelectElement>("Situação").value).toBe("b");
  });

  it("MultiSelecao: as marcas seguem o filtro novo", async () => {
    const props = { name: "f", vazio: "Toda unidade", plural: "unidades", opcoes: [{ valor: "1", rotulo: "Um" }, { valor: "2", rotulo: "Dois" }] };
    const tela = render(<MultiSelecao {...props} defaultValue={["1", "2"]} />);
    expect(screen.getByText("2 unidades")).toBeTruthy();
    tela.rerender(<MultiSelecao {...props} defaultValue={[]} />);
    expect(screen.getByText("Toda unidade")).toBeTruthy();
    expect([...document.querySelectorAll<HTMLInputElement>("input[name=f]")].filter((i) => i.checked)).toHaveLength(0);
  });
});

describe("botões que gravam", () => {
  const tela = (acao: (fd: FormData) => Promise<ResultadoAcao>) =>
    render(
      <>
        <BotaoAcao action={acao} campos={{ id: "7" }} sucesso="Item removido">
          Remover
        </BotaoAcao>
        <AvisosRapidos />
      </>,
    );

  it("leva os campos, ignora o segundo clique e avisa que deu certo", async () => {
    let terminar = () => {};
    const acao = vi.fn<(fd: FormData) => Promise<void>>(() => new Promise((ok) => (terminar = ok)));
    tela(acao);
    const quem = userEvent.setup();
    await quem.click(screen.getByRole("button", { name: "Remover" }));
    await quem.click(screen.getByRole("button", { name: "Remover" }));
    expect(acao).toHaveBeenCalledTimes(1);
    expect(acao.mock.calls[0][0].get("id")).toBe("7");
    await act(async () => terminar());
    expect(await screen.findByText("Item removido")).toBeTruthy();
  });

  it.each([
    ["a ação recusa", async () => ({ erro: "Este item já foi conferido." }), /Este item já foi conferido\./],
    ["a conexão cai", async () => Promise.reject(new Error("fetch failed")), /Não deu para confirmar se terminou/],
  ])("quando %s, o motivo aparece", async (_, acao, texto) => {
    tela(acao);
    await userEvent.click(screen.getByRole("button", { name: "Remover" }));
    // o motivo aparece no aviso e é lido em voz alta por quem usa leitor de tela
    expect((await screen.findByRole("alert")).textContent).toMatch(texto);
    expect(screen.queryByText("Item removido")).toBeNull();
  });

  it("ConfirmarAcao: com erro, o diálogo fica aberto com a opção marcada; dando certo, fecha", async () => {
    const respostas: ResultadoAcao[] = [{ erro: "O mês está fechado." }, undefined];
    const acao = vi.fn<(fd: FormData) => Promise<ResultadoAcao>>(async () => respostas.shift());
    render(
      <ConfirmarAcao titulo="Excluir?" descricao="Não dá para desfazer." rotuloBotao="Excluir" rotuloConfirmar="Sim, excluir" action={acao}>
        <label>
          <input type="checkbox" name="tudo" /> Tudo
        </label>
      </ConfirmarAcao>,
    );
    const quem = userEvent.setup();
    await quem.click(screen.getByRole("button", { name: "Excluir" }));
    await quem.click(screen.getByLabelText("Tudo"));
    await quem.click(screen.getByRole("button", { name: "Sim, excluir" }));
    await screen.findByText("O mês está fechado.");
    expect(screen.getByLabelText<HTMLInputElement>("Tudo").checked).toBe(true);
    await quem.click(await screen.findByRole("button", { name: "Sim, excluir" })); // até a gravação terminar o botão diz "Aguarde…"
    await waitFor(() => expect(screen.queryByText("Excluir?")).toBeNull());
    expect(acao.mock.calls.map(([fd]) => fd.get("tudo"))).toEqual(["on", "on"]);
  });
});
