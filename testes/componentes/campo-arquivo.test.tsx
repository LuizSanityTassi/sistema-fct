import * as React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { Campo, ErroFormulario } from "@/components/form/campo";
import { CampoArquivo } from "@/components/form/campo-arquivo";
import { Formulario } from "@/components/form/formulario";
import { DOCUMENTO } from "@/lib/arquivos/regras";
import type { ResultadoEnvio } from "@/lib/arquivos/enviar";

const envio = vi.hoisted((): { responder: (a: File) => Promise<unknown> } => ({ responder: async () => ({}) }));
vi.mock("@/lib/arquivos/enviar", () => ({ enviarParaEntrada: (a: File) => envio.responder(a) }));

type Estado = { erro?: string };
function Tela({ acao, multiple }: { acao: (fd: FormData) => Estado; multiple?: boolean }) {
  const [estado, enviar] = React.useActionState(async (_: Estado, fd: FormData) => acao(fd), {});
  return (
    <Formulario estado={estado} action={enviar} noValidate>
      <ErroFormulario mensagem={estado.erro} />
      <Campo id="anexo" label="Laudo" obrigatorio>
        <CampoArquivo id="anexo" name="anexo" regra={DOCUMENTO} multiple={multiple} />
      </Campo>
      <BotaoSalvar />
    </Formulario>
  );
}
const pdf = (nome = "laudo.pdf", tamanho = 10) => new File([new Uint8Array(tamanho)], nome, { type: "application/pdf" });
const campo = () => screen.getByLabelText<HTMLInputElement>(/Laudo/);
const salvar = () => screen.getByRole("button", { name: "Salvar" });
const responder = (f: (a: File) => Promise<ResultadoEnvio>) => void (envio.responder = f);
/** Escolhe como o navegador: põe os arquivos no campo e avisa. (O `upload` do user-event tranca o `files`, que a tela também usa.) */
function escolher(...arquivos: File[]) {
  const dt = new DataTransfer();
  for (const a of arquivos) dt.items.add(a);
  campo().files = dt.files;
  fireEvent.change(campo());
}

describe("CampoArquivo", () => {
  beforeEach(() => responder(async (a) => ({ caminho: `pessoa/x/${a.name}` })));

  it("manda o arquivo na hora e o formulário leva só a referência, sem o conteúdo", async () => {
    const recebidos: [string, unknown][][] = [];
    render(<Tela acao={(fd) => (recebidos.push([...fd]), { erro: "Outro campo errado" })} />);
    const quem = userEvent.setup();
    escolher(pdf());
    await waitFor(() => expect(document.querySelector("[name=anexo__entrada]")).not.toBeNull());
    await quem.click(salvar());
    await screen.findByText("Outro campo errado");
    expect(recebidos[0]).toEqual([["anexo__entrada", JSON.stringify({ caminho: "pessoa/x/laudo.pdf", nome: "laudo.pdf" })]]);
    // com erro em outro campo, a pessoa não precisa escolher o arquivo de novo
    await quem.click(salvar());
    await waitFor(() => expect(recebidos).toHaveLength(2));
    expect(recebidos[1]).toEqual(recebidos[0]);
  });

  it("enquanto o arquivo sobe, o formulário espera e diz por quê", async () => {
    let terminar = () => {};
    responder((a) => new Promise((ok) => (terminar = () => ok({ caminho: `pessoa/x/${a.name}` }))));
    const acao = vi.fn(() => ({}));
    render(<Tela acao={acao} />);
    const quem = userEvent.setup();
    escolher(pdf());
    await quem.click(salvar());
    expect(await screen.findByText("Espere o arquivo terminar de enviar.")).toBeTruthy();
    expect(acao).not.toHaveBeenCalled();
    terminar();
    await waitFor(() => expect(document.querySelector("[name=anexo__entrada]")).not.toBeNull());
    await quem.click(salvar());
    await waitFor(() => expect(acao).toHaveBeenCalledTimes(1));
  });

  it("formato errado e arquivo grande demais aparecem na hora, e o formulário não sai com eles", async () => {
    const acao = vi.fn(() => ({}));
    const enviados = vi.fn(async () => ({ caminho: "x" }));
    responder(enviados);
    render(<Tela acao={acao} multiple />);
    const quem = userEvent.setup();
    escolher(new File(["x"], "virus.exe", { type: "application/x-msdownload" }), pdf("grande.pdf", 21 * 1024 * 1024));
    expect(await screen.findByText(/Formato não aceito/)).toBeTruthy();
    expect(screen.getByText(/O arquivo tem 21 MB/)).toBeTruthy();
    expect(enviados).not.toHaveBeenCalled();
    await quem.click(salvar());
    expect(await screen.findByText("Tire o arquivo com problema ou escolha outro.")).toBeTruthy();
    expect(acao).not.toHaveBeenCalled();
    await quem.click(screen.getByRole("button", { name: "Tirar virus.exe" }));
    await quem.click(screen.getByRole("button", { name: "Tirar grande.pdf" }));
    await quem.click(salvar());
    await waitFor(() => expect(acao).toHaveBeenCalledTimes(1));
  });

  it("sem envio direto, o arquivo pequeno vai no formulário e o grande explica o limite", async () => {
    responder(async () => ({ indisponivel: true }));
    const recebidos: FormData[] = [];
    render(<Tela acao={(fd) => (recebidos.push(fd), {})} />);
    const quem = userEvent.setup();
    escolher(pdf());
    await waitFor(() => expect(campo().name).toBe("anexo"));
    await quem.click(salvar());
    await waitFor(() => expect(recebidos).toHaveLength(1));
    expect((recebidos[0].get("anexo") as File).name).toBe("laudo.pdf");
    await screen.findByText("Escolher arquivo"); // o formulário se renova quando o resultado chega; antes disso, a escolha nova sumiria
    escolher(pdf("foto.pdf", 5 * 1024 * 1024));
    expect(await screen.findByText(/só consigo enviar até 4 MB/)).toBeTruthy();
  });

  it("se a internet cair, dá para tentar de novo sem escolher outra vez", async () => {
    let vez = 0;
    responder(async (a) => (++vez === 1 ? { erro: "O envio não terminou. Confira a internet." } : { caminho: `pessoa/x/${a.name}` }));
    render(<Tela acao={() => ({})} />);
    const quem = userEvent.setup();
    escolher(pdf());
    await quem.click(await screen.findByRole("button", { name: "Enviar laudo.pdf de novo" }));
    await waitFor(() => expect(document.querySelector("[name=anexo__entrada]")).not.toBeNull());
  });
});
