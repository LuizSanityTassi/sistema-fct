import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rota = vi.hoisted(() => ({ foi: [] as string[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (href: string) => void rota.foi.push(href) }) }));

import { BuscaRapida } from "@/components/layout/busca-rapida";

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
const loja = { grupos: [{ tipo: "filial", rotulo: "Filiais", itens: [{ tipo: "filial", id: "1", titulo: "Loja de teste", detalhe: "", situacao: null, href: "/filiais/1" }] }], erro: null };
const atalho = () => fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
const campo = () => screen.findByRole("combobox");
const digitar = async (texto: string) => fireEvent.change(await campo(), { target: { value: texto } });

describe("busca do cabeçalho", () => {
  beforeEach(() => {
    rota.foi = [];
    vi.stubGlobal("fetch", vi.fn(async () => json(loja)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("só oferece perguntas prontas a quem abre a tela delas", async () => {
    const pergunta = /Quantos funcionários cada loja tem/;
    const tela = render(<BuscaRapida papel="rh" />);
    atalho();
    await digitar("quantos funcionários");
    expect(screen.getByText(pergunta)).toBeTruthy();
    tela.unmount();
    const bloqueada = render(<BuscaRapida papel="rh" bloqueios={["Diretoria Estratégica"]} />);
    atalho();
    await digitar("quantos funcionários");
    expect(screen.queryByText(pergunta)).toBeNull();
    bloqueada.unmount();
    const semPerguntas = render(<BuscaRapida papel="diretor_compras" extras={["/rh/funcionarios"]} />);
    atalho();
    await digitar("quantos funcionários");
    expect(screen.queryByText(pergunta)).toBeNull();
    semPerguntas.unmount();
    render(<BuscaRapida papel="diretor_compras" extras={["/rh/funcionarios", "/perguntas"]} />);
    atalho();
    await digitar("quantos funcionários");
    expect(screen.getByText(pergunta)).toBeTruthy();
  });

  it("fechar pelo atalho limpa o texto, os resultados e a consulta em andamento", async () => {
    let sinal: AbortSignal | null | undefined;
    vi.stubGlobal("fetch", vi.fn((_: string, op: RequestInit) => {
      sinal = op.signal;
      return new Promise<Response>(() => {});
    }));
    render(<BuscaRapida papel="admin" />);
    atalho();
    await digitar("loja");
    await waitFor(() => expect(sinal).toBeTruthy());
    atalho();
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    expect(sinal!.aborted).toBe(true);
    atalho();
    expect(((await campo()) as HTMLInputElement).value).toBe("");
  });

  it("reabrir pelo atalho não mostra o resultado antigo", async () => {
    render(<BuscaRapida papel="admin" />);
    atalho();
    await digitar("loja");
    await screen.findByText("Loja de teste");
    atalho();
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    atalho();
    await campo();
    expect(screen.queryByText("Loja de teste")).toBeNull();
  });

  it("com o login vencido, diz isso e dá o caminho para entrar de novo", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ erro: "Seu login venceu. Entre de novo." }, 401)));
    render(<BuscaRapida papel="admin" />);
    atalho();
    await digitar("zzzz");
    await act(async () => {});
    expect((await screen.findByRole("link", { name: /Entrar de novo/ })).getAttribute("href")).toMatch(/^\/login/);
    expect(screen.getByText(/Seu login venceu/)).toBeTruthy();
  });
});
