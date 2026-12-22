import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ComentarioForm } from "@/app/(app)/chamados/acoes-chamado";
import type { EstadoChamado } from "@/app/(app)/chamados/actions";
import { ChamadoForm, type OpcaoEquipamento } from "@/app/(app)/chamados/chamado-form";

const FOTO = new File([new Uint8Array(200_000)], "geladeira.jpg", { type: "image/jpeg" });
const LAUDO = new File([new Uint8Array(100_000)], "laudo.pdf", { type: "application/pdf" });

function anexar(campo: HTMLElement, arquivos: File[]) {
  const dt = new DataTransfer();
  for (const a of arquivos) dt.items.add(a);
  (campo as HTMLInputElement).files = dt.files;
  fireEvent.change(campo);
}
const guardar = () => {
  const enviados: [string, unknown][][] = [];
  return { enviados, acao: async (_: EstadoChamado, fd: FormData) => (enviados.push([...fd]), {}) };
};
const nomes = (envio: [string, unknown][]) => envio.filter(([campo]) => campo === "arquivo").map(([, a]) => (a as File).name);

describe("formulários do chamado", () => {
  it("abrir: os anexos vão no envio, junto com o código do formulário", async () => {
    const { enviados, acao } = guardar();
    render(<ChamadoForm action={acao} unidades={[]} unidadePadrao={null} pedido="codigo-do-formulario" inicial={{ titulo: "Geladeira parada", tipo: "manutencoes" }} />);
    anexar(screen.getByLabelText(/Fotos e anexos/), [FOTO, LAUDO]);
    const botao = screen.getByRole<HTMLButtonElement>("button", { name: "Abrir chamado" });
    await waitFor(() => expect(botao.disabled).toBe(false)); // espera as fotos ficarem prontas
    await userEvent.setup().click(botao);
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(Object.fromEntries(enviados[0])).toMatchObject({ pedido: "codigo-do-formulario", titulo: "Geladeira parada", tipo: "manutencoes", branch_id: "", descricao: "" });
    expect(nomes(enviados[0])).toEqual(["geladeira.jpg", "laudo.pdf"]);
  });

  it("comentar: só com o anexo, e o campo tem nome para o leitor de tela", async () => {
    const { enviados, acao } = guardar();
    render(<ComentarioForm action={acao} />);
    anexar(screen.getByLabelText("Anexos"), [LAUDO]);
    const botao = screen.getByRole<HTMLButtonElement>("button", { name: "Comentar" });
    await waitFor(() => expect(botao.disabled).toBe(false));
    await userEvent.setup().click(botao);
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(nomes(enviados[0])).toEqual(["laudo.pdf"]);
  });

  it("anexos que passam do limite do envio são recusados na hora, com o motivo", async () => {
    const { acao } = guardar();
    render(<ComentarioForm action={acao} />);
    anexar(screen.getByLabelText("Anexos"), [new File([new Uint8Array(5 * 1024 * 1024)], "laudo.pdf", { type: "application/pdf" })]);
    expect((await screen.findByRole("alert")).textContent).toBe("Os arquivos somam 5 MB e o limite é 4 MB. Envie menos arquivos ou um PDF menor.");
  });
});

describe("equipamento no chamado", () => {
  const UNIDADES = [{ id: "centro", codigo: "F001", nome: "Centro", grupo: "Lojas" }, { id: "praia", codigo: "F002", nome: "Praia", grupo: "Lojas" }];
  const PC: OpcaoEquipamento = { id: "pc", tipo: "computador", descricao: "Desktop i5", patrimonio: "TI-F001-PC-001" };
  const DVR: OpcaoEquipamento = { id: "dvr", tipo: "dvr", descricao: "Gravador", patrimonio: null };
  const usuario = userEvent.setup();
  const abrir = (p: Partial<React.ComponentProps<typeof ChamadoForm>> = {}) => {
    const { enviados, acao } = guardar();
    const buscar = vi.fn(async (unidade: string) => (unidade === "praia" ? [DVR] : [PC]));
    render(<ChamadoForm action={acao} unidades={UNIDADES} unidadePadrao="centro" equipamentos={{ daUnidade: [PC], buscar }} {...p} />);
    return { enviados, buscar };
  };
  const campo = () => screen.queryByLabelText<HTMLSelectElement>(/^Equipamento/);
  const escolher = (rotulo: RegExp, valor: string) => usuario.selectOptions(screen.getByLabelText(rotulo), valor);

  it("aparece no assunto da TI, some no do RH e vai no envio", async () => {
    const { enviados } = abrir({ inicial: { titulo: "Tela piscando" } });
    expect(campo()).toBeNull();
    await escolher(/^Tipo/, "informatica");
    expect([...campo()!.options].map((o) => o.textContent)).toEqual(["Nenhum ou não sei", "Desktop i5 (TI-F001-PC-001)"]);
    await escolher(/^Equipamento/, "pc");
    await escolher(/^Tipo/, "ferias");
    expect(campo()).toBeNull();
    await escolher(/^Tipo/, "informatica");
    await usuario.click(screen.getByRole("button", { name: "Abrir chamado" }));
    await waitFor(() => expect(enviados).toHaveLength(1));
    expect(Object.fromEntries(enviados[0])).toMatchObject({ equipamento: "pc", branch_id: "centro" });
  });

  it("trocar de unidade troca a lista e desfaz a escolha", async () => {
    const { buscar } = abrir({ inicial: { tipo: "informatica", equipamento: "pc" } });
    expect(campo()!.value).toBe("pc");
    await escolher(/^Unidade/, "praia");
    await waitFor(() => expect([...campo()!.options].map((o) => o.value)).toEqual(["", "dvr"]));
    expect(campo()!.value).toBe("");
    expect(buscar).toHaveBeenCalledExactlyOnceWith("praia");
  });

  it("quem veio da ficha do equipamento continua com ele em outro assunto que não seja do RH", async () => {
    abrir({ inicial: { tipo: "informatica", equipamento: "pc" } });
    await escolher(/^Tipo/, "manutencoes");
    expect(campo()!.value).toBe("pc");
  });

  it("não deu para carregar: avisa e deixa abrir; unidade sem equipamento não mostra o campo", async () => {
    const { enviados } = abrir({ inicial: { titulo: "Tela piscando", tipo: "informatica" }, equipamentos: { daUnidade: null, buscar: async () => [] } });
    expect(screen.getByText(/Não consegui carregar os equipamentos/)).toBeTruthy();
    await escolher(/^Unidade/, "praia");
    await waitFor(() => expect(campo()).toBeNull());
    await usuario.click(screen.getByRole("button", { name: "Abrir chamado" }));
    await waitFor(() => expect(enviados).toHaveLength(1));
  });
});
