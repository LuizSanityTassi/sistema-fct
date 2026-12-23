// Guarda do padrão visual: o que já foi trocado por componente comum não volta escrito à mão.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chip } from "@/lib/estilos";

const arquivos = ["src/app/(app)", "src/components"].flatMap((raiz) =>
  readdirSync(raiz, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => join(raiz, f)),
);
const comO = (re: RegExp) => arquivos.filter((f) => re.test(readFileSync(f, "utf8")));

describe("padrão visual", () => {
  it("lê as telas de verdade", () => expect(arquivos.length).toBeGreaterThan(200));
  it("tabela para leitor de tela fica dentro de uma caixa escondida: solta, ela alarga a página no celular", () => {
    expect(comO(/<table className="sr-only"/)).toEqual([]);
  });
  it("o topo da tela não repete o nome do módulo, que já está no caminho", () => {
    expect(comO(/<PageHeader\b[^>]*\seyebrow="/)).toEqual([]);
  });
  it("as telas do portal não usam degradê", () => expect(comO(/bg-(linear|gradient)-to-/)).toEqual([]));
  it("filtro ativo não usa o preto da ação principal", () => {
    expect(chip(true)).not.toMatch(/bg-primary|text-white/);
    expect(chip(true)).not.toBe(chip(false));
  });
});
