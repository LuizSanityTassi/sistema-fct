import * as React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, Campo, ErroFormulario, SelectNativo } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";

type Estado = { erro?: string; erros?: Record<string, string>; ok?: string };
type Acao = (prev: Estado, fd: FormData) => Promise<Estado>;

/** Um formulário com campo livre, select e caixa controlados, como os do portal. */
function Tela({ acao, aoSalvar, nomeInicial = "" }: { acao: Acao; aoSalvar?: "renovar" | "manter"; nomeInicial?: string }) {
  const [estado, enviar] = React.useActionState(acao, {});
  const [tipo, setTipo] = React.useState("a");
  const [ligado, setLigado] = React.useState(false);
  return (
    <Formulario estado={estado} aoSalvar={aoSalvar} action={enviar} noValidate>
      <ErroFormulario mensagem={estado.erro} />
      <AvisoSucesso mensagem={estado.ok} />
      <Campo id="nome" label="Nome" erro={estado.erros?.nome}>
        <input id="nome" name="nome" defaultValue={nomeInicial} />
      </Campo>
      <Campo id="tipo" label="Tipo">
        <SelectNativo id="tipo" name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="x">Primeira opção</option>
          <option value="a">A</option>
          <option value="b">B</option>
        </SelectNativo>
      </Campo>
      <label>
        <input type="checkbox" name="ligado" checked={ligado} onChange={(e) => setLigado(e.target.checked)} /> Ligado
      </label>
      <BotaoSalvar />
    </Formulario>
  );
}
const nome = () => screen.getByLabelText<HTMLInputElement>("Nome");
const tipo = () => screen.getByLabelText<HTMLSelectElement>("Tipo");
const ligado = () => screen.getByLabelText<HTMLInputElement>("Ligado");
async function preencher() {
  const quem = userEvent.setup();
  await quem.type(nome(), "Texto digitado");
  await quem.selectOptions(tipo(), "b");
  await quem.click(ligado());
  return quem;
}

describe("Formulario", () => {
  it("com erro, mantém tudo o que a pessoa preencheu e leva ao campo errado", async () => {
    const recebidos: Record<string, unknown>[] = [];
    render(<Tela acao={async (_, fd) => (recebidos.push(Object.fromEntries(fd)), { erros: { nome: "Nome repetido" } })} />);
    const quem = await preencher();
    await quem.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText("Nome repetido");
    expect([nome().value, tipo().value, ligado().checked]).toEqual(["Texto digitado", "b", true]);
    await waitFor(() => expect(document.activeElement).toBe(nome()));
    await quem.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(recebidos).toHaveLength(2));
    expect(recebidos[1]).toEqual(recebidos[0]);
  });

  it("quando dá certo, os campos livres voltam ao início e os controlados continuam dizendo o que o componente sabe", async () => {
    render(<Tela acao={async () => ({ ok: "Salvo" })} />);
    const quem = await preencher();
    await quem.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText("Salvo");
    expect(nome().value).toBe("");
    expect([tipo().value, ligado().checked]).toEqual(["b", true]);
  });

  it("numa edição, mostra o valor que voltou do servidor depois de salvar", async () => {
    let atualizar: (nome: string) => void = () => {};
    function Pagina() {
      const [n, setN] = React.useState("Antigo");
      React.useEffect(() => {
        atualizar = setN;
      }, []);
      return <Tela nomeInicial={n} acao={async (_, fd) => (atualizar(String(fd.get("nome")).trim().toUpperCase()), { ok: "Salvo" })} />;
    }
    render(<Pagina />);
    const quem = userEvent.setup();
    await quem.clear(nome());
    await quem.type(nome(), " novo nome ");
    await quem.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(nome().value).toBe("NOVO NOME"));
  });

  it('"manter" não mexe em nada depois de salvar', async () => {
    render(<Tela aoSalvar="manter" acao={async () => ({ ok: "Salvo" })} />);
    const quem = await preencher();
    await quem.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText("Salvo");
    expect([nome().value, tipo().value, ligado().checked]).toEqual(["Texto digitado", "b", true]);
  });

  it("não envia duas vezes enquanto a primeira não termina", async () => {
    let terminar: (e: Estado) => void = () => {};
    const acao = vi.fn(() => new Promise<Estado>((r) => (terminar = r)));
    render(<Tela acao={acao} />);
    const quem = await preencher();
    const form = nome().form!;
    await quem.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(acao).toHaveBeenCalledTimes(1));
    // Enter num campo, ou um script, não passa pelo botão desabilitado
    act(() => form.requestSubmit());
    act(() => form.requestSubmit());
    await act(async () => terminar({ ok: "Salvo" }));
    await screen.findByText("Salvo");
    expect(acao).toHaveBeenCalledTimes(1);
    // terminou: pode enviar de novo
    await quem.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(acao).toHaveBeenCalledTimes(2));
    await act(async () => terminar({}));
  });
});
