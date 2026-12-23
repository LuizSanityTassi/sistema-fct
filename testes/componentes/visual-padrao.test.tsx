// Padrão visual do portal: abas, topo da tela, saudação e cor dos números.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Abas } from "@/components/layout/abas";
import { BoasVindas } from "@/components/layout/boas-vindas";
import { PageHeader } from "@/components/layout/page-header";
import { Indicador } from "@/components/layout/painel";

describe("abas", () => {
  it("só a aba aberta é anunciada como atual, e todas levam ao endereço delas", () => {
    render(<Abas rotulo="Telas do módulo" itens={[{ href: "/a", rotulo: "Uma", ativa: false }, { href: "/b?x=1", rotulo: "Outra", ativa: true }]} />);
    expect(screen.getByRole("navigation", { name: "Telas do módulo" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Outra" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Outra" }).getAttribute("href")).toBe("/b?x=1");
    expect(screen.getByRole("link", { name: "Uma" }).getAttribute("aria-current")).toBeNull();
  });
});

describe("topo da tela", () => {
  it("tem um título só e mostra a linha de cima apenas quando ela existe", () => {
    const { rerender, container } = render(<PageHeader titulo="Chamado de teste" eyebrow="Chamado #12" />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByText("Chamado #12")).toBeTruthy();
    rerender(<PageHeader titulo="Chamados" />);
    expect(container.textContent).toBe("Chamados");
  });
  it("a saudação do painel diz a data, o cargo e a situação", () => {
    render(<BoasVindas data="Quarta-feira" titulo="Boa noite, Teste" situacao={{ tom: "perigo", rotulo: "Exige ação", texto: "2 pendências vencidas" }}>Administrador</BoasVindas>);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Boa noite, Teste");
    expect(screen.getByText("Quarta-feira · Administrador")).toBeTruthy();
    expect(screen.getByText("Exige ação")).toBeTruthy();
    expect(screen.getByText("2 pendências vencidas")).toBeTruthy();
  });
});

describe("cor do número", () => {
  const classe = (valor: number | string, tom: "perigo" | "info" | "sucesso") => {
    const { unmount } = render(<Indicador rotulo="Teste" valor={valor} tomValor={tom} />);
    const c = screen.getByText(String(valor)).className;
    unmount();
    return c;
  };
  it("só colore o que é bom ou ruim, e nunca o zero", () => {
    expect(classe(3, "perigo")).toMatch(/text-red/);
    expect(classe(3, "sucesso")).toMatch(/text-emerald/);
    expect(classe(0, "perigo")).not.toMatch(/text-red/);
    expect(classe(3, "info")).not.toMatch(/text-sky/);
  });
});
