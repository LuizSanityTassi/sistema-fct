import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { itemDaRota, podeAcessar, TELAS_LIVRES } from "@/lib/nav";

const arquivos = readdirSync("src", { recursive: true, encoding: "utf8" }).map((a) => `src/${a.replaceAll("\\", "/")}`);
/** Desligada em 19/11/2026: o layout dela responde "página não encontrada". */
const desligada = (rota: string) => rota.startsWith("/conciliacao-gi");

describe("menu e acesso saem da mesma lista", () => {
  it("toda tela do portal tem item no menu (mesmo oculto) ou está na lista das livres", () => {
    const telas = arquivos.filter((a) => a.startsWith("src/app/(app)/") && a.endsWith("/page.tsx")).map((a) => a.slice("src/app/(app)".length, -"/page.tsx".length));
    expect(telas.length).toBeGreaterThan(150);
    expect(telas.filter((t) => !itemDaRota(t) && !TELAS_LIVRES.includes(t) && !desligada(t))).toEqual([]);
  });

  it("toda rota usada para conferir acesso existe no menu", () => {
    const usadas = arquivos
      .filter((a) => /\.tsx?$/.test(a))
      .flatMap((a) => [...readFileSync(a, "utf8").matchAll(/(?:exigirAcesso|sessaoPara|podeAbrir|podeAcessar|pode)\((?:[\w.]+, )?"(\/[^"]*)"/g)].map((m) => m[1]));
    expect(usadas.length).toBeGreaterThan(100);
    expect([...new Set(usadas)].filter((r) => !itemDaRota(r) && !desligada(r))).toEqual([]);
  }, 60_000); // lê o código inteiro: numa máquina ocupada passa dos 5 s de costume

  it("tela sem item no menu não abre para ninguém, só as livres", () => {
    expect(podeAcessar("admin", "/tela-nova")).toBe(false);
    expect(podeAcessar("usuario", "/portal")).toBe(true);
    expect(podeAcessar("relogio", "/portal")).toBe(false);
  });
});
