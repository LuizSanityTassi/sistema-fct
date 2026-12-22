import "../apoio/componentes";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Identificado, PessoaNoRelogio } from "@/app/(app)/ponto/registrar/actions";

vi.mock("@/lib/ponto/leitor-digital", () => ({ VERSAO_SO_DEDO: 2, verLeitor: async () => ({}), esperarDedo: async () => false, identificarDigital: async () => null, parearLeitor: async () => {} }));

import { Quiosque } from "@/app/(app)/ponto/relogio/quiosque";

const pessoa = (id: string, nome: string, o: Partial<PessoaNoRelogio> = {}): PessoaNoRelogio => ({ id, nome, temPin: true, temDigital: false, sugestao: "entrada", tiposExtra: [], ultima: null, ...o });
const recusa = { ok: false as const, erro: "não usado neste teste" };

function abrir(resposta: Identificado) {
  const registrar = vi.fn(async (employeeId: string) => ({ ok: true as const, texto: `Registrado para ${employeeId}`, nsr: 1, nome: "Pessoa", tipo: "entrada" as const }));
  render(
    <Quiosque
      filial={{ id: "f", codigo: "T01", nome: "Loja de teste" }}
      identificar={async () => resposta}
      registrar={registrar}
      iniciarLeitura={async () => recusa}
      identificarDigital={async () => recusa}
      registrarDigital={async () => recusa}
      garantirLeitor={async () => recusa}
    />,
  );
  return registrar;
}
const digitar = async (texto: string) => {
  await waitFor(() => expect((screen.getByRole("button", { name: "Confirmar" }) as HTMLButtonElement).disabled).toBe(false));
  for (const t of texto) fireEvent.click(screen.getByRole("button", { name: t }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
};

describe("relógio da filial", () => {
  it("matrícula de duas pessoas: pergunta quem é e segue com quem a pessoa escolheu", async () => {
    const [ana, bia] = [pessoa("a", "Ana de Teste"), pessoa("b", "Bia de Teste")];
    const registrar = abrir({ ok: true, ...ana, repetidas: [ana, bia] });
    await digitar("10");
    expect(await screen.findByText(/Quem é você\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bia de Teste" }));
    expect(await screen.findByText("Bia, digite seu PIN")).toBeTruthy();
    await digitar("4826");
    fireEvent.click(await screen.findByRole("button", { name: "1ª entrada" }));
    expect(await screen.findByText("Registrado para b")).toBeTruthy();
    expect(registrar).toHaveBeenCalledWith("b", "4826", "entrada", "f");
  });

  it("entre as duas, quem não tem PIN fica sabendo o que fazer", async () => {
    const [ana, bia] = [pessoa("a", "Ana de Teste"), pessoa("b", "Bia de Teste", { temPin: false })];
    abrir({ ok: true, ...ana, repetidas: [ana, bia] });
    await digitar("10");
    fireEvent.click(await screen.findByRole("button", { name: "Bia de Teste" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Bia de Teste, você ainda não tem PIN");
    expect(screen.getByText("Digite sua matrícula")).toBeTruthy();
  });

  it("com uma pessoa só vai direto para o PIN, e a última marcação não é chamada de hoje", async () => {
    abrir({ ok: true, ...pessoa("a", "Ana de Teste", { sugestao: "intervalo_inicio", ultima: "1ª entrada registrada às 22:00 de ontem" }) });
    await digitar("10");
    await screen.findByText("Ana, digite seu PIN");
    await digitar("4826");
    expect(await screen.findByText("Última marcação: 1ª entrada registrada às 22:00 de ontem")).toBeTruthy();
  });
});
