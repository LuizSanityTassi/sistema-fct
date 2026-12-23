import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/conciliacao/1" }));

import { ChatAssistente } from "@/app/(app)/assistente/chat";
import { EnvioOmie } from "@/app/(app)/conciliacao/[id]/envio-omie";

type Props = ComponentProps<typeof EnvioOmie>;
const chamadas: string[] = [];
const conta = { chave: "1|a", grupo: "exato", categoria: "exato", filial: 1, nome: "Fornecedor de teste", fornecedor: null, cnpj: null, valor: 100, vencimento: "2099-01-10", alerta: null, empresa: "varela", barra: null, enviadoEm: null, pendencia: null, regras: null, anomalias: [] } as unknown as Props["contas"][number];
const empresa = { nome: "Empresa de teste", configurado: true, pronto: true, testado: true };
const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  chamadas.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (rota: string) => {
    chamadas.push(rota);
    return new Response(JSON.stringify({ erro: "Seu login venceu. Entre de novo." }), { status: 401, headers: { "Content-Type": "application/json" } });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("login que vence com a tela aberta", () => {
  it("envio ao Omie para na hora, sem repetir, e leva para entrar de novo", async () => {
    const validar: Props["validar"] = async () => ({ verbo: "api", chaves: [conta.chave], validacao: { validas: [conta.chave], grave: [], atencao: [], totalValidas: 100 } });
    render(<EnvioOmie conciliacaoId="1" contas={[conta]} grupo="exato" contagem={{ exato: 1 }} api={{ varela: empresa, nazario: empresa }} config={{ categoria: "Teste", conta: "Teste" }} podeEnviar validar={validar} enviarPlanilha={async () => ({})} />);
    fireEvent.click(screen.getByRole("button", { name: /Lançar pela API/ }));
    await passar(0);
    fireEvent.click(screen.getByRole("button", { name: /Lançar no Omie/ }));
    await passar(120_000);
    expect(chamadas.filter((c) => c === "/api/conciliacao/omie-existentes")).toHaveLength(1);
    expect(screen.getByText(/Seu login venceu/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Entrar de novo" }).getAttribute("href")).toMatch(/^\/login\?voltar=/);
  });

  it("assistente: diz que o login venceu, leva para entrar de novo e devolve a pergunta ao campo", async () => {
    render(<ChatAssistente conversaInicial={null} mensagensIniciais={[]} sugestoes={[]} gastoHoje={0} limiteDia={1} maxCaracteres={500} />);
    const campo = screen.getByRole("textbox", { name: "Sua pergunta" }) as HTMLTextAreaElement;
    fireEvent.change(campo, { target: { value: "Quanto vendeu ontem?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await passar(0);
    expect(screen.getByRole("alert").textContent).toMatch(/Seu login venceu/);
    expect(screen.getByRole("link", { name: "Entrar de novo" }).getAttribute("href")).toMatch(/^\/login\?voltar=/);
    expect(campo.value).toBe("Quanto vendeu ontem?");
  });
});
