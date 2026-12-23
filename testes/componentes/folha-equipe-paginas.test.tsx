import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { paginaDosGrupos, TabelaEquipe, type GrupoEquipe } from "@/app/(app)/folha-equipe/tabela";

const grupo = (codigo: string, qtd: number): GrupoEquipe => ({
  filial: { id: codigo, codigo, nome: `Loja ${codigo}` },
  total: qtd,
  funcionarios: Array.from({ length: qtd }, (_, i) => ({ id: `${codigo}-${i}`, nome: `Pessoa ${codigo}-${i}`, matricula: null, funcao: "", noMes: true, valores: {} })),
});
const nomes = (gs: GrupoEquipe[]) => gs.flatMap((g) => g.funcionarios.map((f) => f.id));

describe("folha da equipe por página", () => {
  const grupos = [grupo("A", 130), grupo("B", 5), grupo("C", 90)];
  it("todas as páginas juntas trazem todos uma vez, cada um na sua filial", () => {
    const paginas = [1, 2, 3].map((p) => paginaDosGrupos(grupos, p, 100));
    expect(paginas.map((p) => nomes(p).length)).toEqual([100, 100, 25]);
    expect(paginas.flatMap(nomes)).toEqual(nomes(grupos));
    expect(paginas[1].map((g) => [g.filial.codigo, g.funcionarios.length])).toEqual([["A", 30], ["B", 5], ["C", 65]]);
    expect(paginaDosGrupos([], 1, 100)).toEqual([]);
  });
  it("o total da filial conta quem está na outra página", () => {
    render(<TabelaEquipe eventos={[]} grupos={paginaDosGrupos(grupos, 2, 100)} />);
    expect(screen.getByText("130 colaboradores")).toBeTruthy();
    expect(screen.getByText("Pessoa A-100")).toBeTruthy();
    expect(screen.queryByText("Pessoa A-0")).toBeNull();
  });
});
