import { describe, expect, it } from "vitest";
import { acoesDaPessoa } from "@/lib/acoes-rapidas";
import { indicadoresDoInicio } from "@/lib/inicio";
import { alternarFavorito, chaveAtalhos, comRecente, lerLista, MAXIMO, telaParaAtalho, telasDaLista } from "@/lib/minhas-telas";

describe("favoritos e últimos acessos", () => {
  it("conteúdo estragado no navegador não derruba a tela", () => {
    for (const ruim of [null, "", "{", "3", '{"a":1}']) expect(lerLista(ruim)).toEqual([]);
    expect(lerLista('["/chamados", 5, "https://fora", "/chamados"]')).toEqual(["/chamados"]);
  });
  it("o acesso mais novo vem primeiro, sem repetir e com limite", () => {
    expect(comRecente(["/a", "/b"], "/b")).toEqual(["/b", "/a"]);
    expect(comRecente(Array.from({ length: 20 }, (_, i) => `/${i}`), "/x")).toHaveLength(MAXIMO.recentes);
  });
  it("marcar de novo desmarca", () => {
    expect(alternarFavorito(alternarFavorito(["/a"], "/b"), "/a")).toEqual(["/b"]);
  });
  it("tela que a pessoa perdeu, ou que saiu do menu, não aparece", () => {
    const lista = ["/chamados", "/configuracoes/recursos", "/tela-que-nao-existe"];
    expect(telasDaLista(lista, { papel: "admin" }).map((t) => t.href)).toEqual(["/chamados", "/configuracoes/recursos"]);
    expect(telasDaLista(lista, { papel: "gerente" }).map((t) => t.href)).toEqual(["/chamados"]);
    expect(telasDaLista(lista, { papel: "admin", bloqueios: ["Administração"] }).map((t) => t.href)).toEqual(["/chamados"]);
  });
  it("registro aberto conta como a tela dele, e cada login tem a sua lista", () => {
    expect(telaParaAtalho("/chamados/123")).toBe("/chamados");
    expect(chaveAtalhos("favoritos", "a")).not.toBe(chaveAtalhos("favoritos", "b"));
  });
});

describe("página inicial de cada cargo", () => {
  it("o cargo manda mais que o papel de administrador", () => {
    expect(indicadoresDoInicio("ti", "admin")).toEqual(["chamados", "sla"]);
    expect(indicadoresDoInicio("coordenadora_financeira", "admin")[0]).toBe("conc-auto");
  });
  it("ação rápida só do que a pessoa abre, e o que tem pendência sobe", () => {
    const acoes = acoesDaPessoa({ papel: "gerente", telasExtras: [], bloqueios: [] }, [{ id: "caixa-justificar", quantidade: 3 }]);
    expect(acoes[0]).toMatchObject({ href: "/caixa", esperando: 3 });
    expect(acoes.some((a) => a.href.startsWith("/conciliacao"))).toBe(false);
  });
});
