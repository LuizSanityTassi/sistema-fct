// A pagar do Omie no fluxo de caixa: o que foi lido, o que ficou de fora e de onde a próxima rodada continua. O Omie é de mentira:
// cada leitura gasta o tempo que o teste mandar.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmpresaOmie, TituloPagarAberto } from "@/lib/conciliacao/omie-api";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

type Pagina = { paginas: number; total: number; movimentos: TituloPagarAberto[] };
const t = vi.hoisted(() => ({
  banco: null as unknown,
  chaves: (() => ({})) as (e: EmpresaOmie) => unknown,
  omie: (() => ({ paginas: 0, total: 0, movimentos: [] })) as (e: EmpresaOmie, de: string, ate: string, pagina: number) => Pagina,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("@/lib/integracoes/segredos", () => ({ chavesOmieServico: async (_: unknown, e: EmpresaOmie) => t.chaves(e) }));
vi.mock("@/lib/conciliacao/omie-api", async (original) => ({
  ...(await original<typeof import("@/lib/conciliacao/omie-api")>()),
  categoriasComGrupoOmie: async () => new Map([["1", { categoria: "Aluguel", grupo: "Fixas" }]]),
  pagarPorPrevisaoOmie: async (_: unknown, e: EmpresaOmie, de: string, ate: string, pagina: number) => t.omie(e, de.split("/").reverse().join("-"), ate.split("/").reverse().join("-"), pagina),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));

import { sincronizarPagarAgora } from "@/app/(app)/financeiro/fluxo-caixa/actions";
import { OmieErro } from "@/lib/conciliacao/omie-api";
import { falhasLeituraOmie } from "@/lib/data/fluxo-caixa";
import { sincronizarPagarOmie } from "@/lib/fluxo-caixa/sincronizar-pagar";
import type { createAdminClient } from "@/lib/supabase/admin";

const EU = "00000000-0000-4000-8000-000000000001";
const MINUTO = 60_000;
/** Terça, 22/12/2026, 9h em São Paulo. Próximos 45 dias: até 05/02/2027. A rodada completa vai daí até 31/01/2029. */
const AGORA = new Date("2026-12-22T12:00:00Z");
const JANELAS_COMPLETAS = 24;

let gravadas: { empresa: string; de: string; ate: string; linhas: number }[];
let config: Linha[];
let rodadas: Linha[];
const titulo = (codigo: number | undefined, dia: string, valor = 10): TituloPagarAberto => ({ categorias: [{ cCodCateg: "1", nDistrPercentual: 100 }], detalhes: { cStatus: "A VENCER", dDtPrevisao: dia.split("-").reverse().join("/"), nCodTitulo: codigo }, resumo: { cLiquidado: "N", nValAberto: valor } });
const umTitulo = (_: EmpresaOmie, de: string): Pagina => ({ paginas: 1, total: 1, movimentos: [titulo(1, de)] });
const admin = () => t.banco as NonNullable<ReturnType<typeof createAdminClient>>;
const completa = (prazoMs = 270_000) => sincronizarPagarOmie(admin(), { modo: "completo", prazoMs });
const posicao = () => config.find((c) => c.chave === "fluxo_pagar_sync")?.valor;
const da = (empresa: string) => gravadas.filter((g) => g.empresa === empresa).map((g) => g.de);

function montar(o: Opcoes = {}, posicaoGuardada?: unknown) {
  gravadas = [];
  config = posicaoGuardada === undefined ? [] : [{ chave: "fluxo_pagar_sync", valor: posicaoGuardada }];
  rodadas = [];
  const falso = supabaseFalso({
    ...o,
    tabelas: {
      profiles: [{ id: EU, nome: "Pessoa de teste", papel: "financeiro", branch_id: null, employee_id: null, ativo: true, ultimo_acesso: AGORA.toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: [] }],
      acesso_telas: [],
      vendas_vendedor_vinculo: [],
      sistema_config: config,
      robo_execucoes: rodadas,
      ...o.tabelas,
    },
    rpc: {
      fin_fluxo_sincronizar_pagar: (a) => (gravadas.push({ empresa: String(a.p_empresa), de: String(a.p_de), ate: String(a.p_ate), linhas: (a.p_linhas as unknown[]).length }), 1),
      robo_execucao_abrir: (a) => (rodadas.push({ id: `r${rodadas.length + 1}`, rotina: a.p_rotina, situacao: "rodando", iniciada_em: new Date().toISOString() }), `r${rodadas.length}`),
      ...o.rpc,
    },
  });
  t.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => {} } };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: AGORA });
  for (const m of ["error", "log"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  t.chaves = () => ({ app_key: "teste", app_secret: "teste" });
  t.omie = umTitulo;
  montar();
});

describe("próximos 45 dias", () => {
  const proximos = (prazoMs = 240_000) => sincronizarPagarOmie(admin(), { modo: "proximos", prazoMs });

  it("lê tudo das duas empresas e não falta nada", async () => {
    const r = await proximos();
    expect(da("VARELA")).toEqual(["2026-12-22", "2027-01-01", "2027-02-01"]);
    expect(da("NAZÁRIO")).toEqual(da("VARELA"));
    expect(r).toMatchObject({ faltaram: [], erros: [] });
  });

  it("quando o tempo acaba, diz quais empresas e dias ficaram de fora", async () => {
    t.omie = (e, de) => (vi.setSystemTime(Date.now() + 1.5 * MINUTO), umTitulo(e, de));
    const r = await proximos();
    expect(gravadas.map((g) => [g.empresa, g.de, g.ate])).toEqual([["VARELA", "2026-12-22", "2026-12-31"], ["NAZÁRIO", "2026-12-22", "2026-12-31"], ["VARELA", "2027-01-01", "2027-01-31"]]);
    expect(r.faltaram).toEqual([
      { empresa: "VARELA", de: "2027-02-01", ate: "2027-02-05" },
      { empresa: "NAZÁRIO", de: "2027-01-01", ate: "2027-02-05" },
    ]);
  });

  it("o tempo que acaba no meio de um mês não grava o mês pela metade, e ele aparece no que faltou", async () => {
    t.omie = (_, de, __, pagina) => (vi.setSystemTime(Date.now() + 2 * MINUTO), { paginas: 3, total: 3, movimentos: [titulo(pagina, de)] });
    const r = await proximos();
    expect(gravadas).toEqual([]);
    expect(r.faltaram).toEqual([{ empresa: "VARELA", de: "2026-12-22", ate: "2027-02-05" }, { empresa: "NAZÁRIO", de: "2026-12-22", ate: "2027-02-05" }]);
  });

  it("título repetido entre as páginas recusa o período, mesmo com a quantidade certa", async () => {
    // o título 2 mudou de página durante a leitura: veio duas vezes, e o 3 não veio
    const paginas = [[1, 2], [2, 4]];
    t.omie = (_, de, __, pagina) => ({ paginas: 2, total: 4, movimentos: paginas[pagina - 1].map((c) => titulo(c, de)) });
    const r = await proximos();
    expect(gravadas).toEqual([]);
    expect(r.faltaram).toHaveLength(2);
    expect(r.erros[0]).toMatch(/VARELA.*22\/12\/2026.*mudou durante a leitura/);
  });

  it("título sem código no Omie não é tratado como repetido", async () => {
    t.omie = (_, de) => ({ paginas: 1, total: 2, movimentos: [titulo(undefined, de), titulo(undefined, de, 5)] });
    expect(await proximos()).toMatchObject({ faltaram: [], erros: [] });
  });

  it("falha do banco ao gravar não aparece crua para a pessoa", async () => {
    montar({ falhar: (c) => (c.tabela === "rpc:fin_fluxo_sincronizar_pagar" ? "deadlock detected" : undefined), rpc: { fin_fluxo_sincronizar_pagar: () => null } });
    const r = await proximos();
    expect(r.erros.join(" ")).not.toMatch(/deadlock/);
    expect(r.erros[0]).toMatch(/VARELA.*não foi possível gravar/i);
    expect(r.feitos).toEqual([]);
  });
});

describe("rodada completa", () => {
  it("uma empresa sem chave não segura a outra, que vai até o fim e guarda onde parou", async () => {
    t.chaves = (e) => (e === "varela" ? null : { app_key: "teste", app_secret: "teste" });
    const r = await completa();
    expect(da("VARELA")).toEqual([]);
    expect(da("NAZÁRIO")).toHaveLength(JANELAS_COMPLETAS);
    expect(posicao()).toMatchObject({ nazario: { proximo: null }, varela: { proximo: "2027-02-06" } });
    expect(r.faltaram).toEqual([{ empresa: "VARELA", de: "2027-02-06", ate: "2029-01-31" }]);
    expect(r.erros).toHaveLength(1);
  });

  it("cada empresa continua de onde parou; a posição antiga, de uma só para as duas, ainda vale", async () => {
    montar({}, { proximo: "2028-12-01" });
    await completa();
    expect([da("VARELA"), da("NAZÁRIO")]).toEqual([["2028-12-01", "2029-01-01"], ["2028-12-01", "2029-01-01"]]);

    montar({}, { varela: { proximo: "2029-01-01", refazer: [] }, nazario: { proximo: "2028-11-01", refazer: [] } });
    await completa();
    expect([da("VARELA"), da("NAZÁRIO")]).toEqual([["2029-01-01"], ["2028-11-01", "2028-12-01", "2029-01-01"]]);
  });

  it("mês com problema é anotado e não segura os seguintes; a rodada seguinte tenta de novo", async () => {
    let quebrado = true;
    t.omie = (e, de) => (quebrado && e === "varela" && de === "2028-11-01" ? { paginas: 1, total: 2, movimentos: [titulo(1, de)] } : (vi.setSystemTime(Date.now() + 0.7 * MINUTO), umTitulo(e, de)));
    montar({}, { varela: { proximo: "2028-10-01", refazer: [] }, nazario: { proximo: "2029-01-01", refazer: [] } });
    const r = await completa();
    expect(da("VARELA")).toEqual(["2028-10-01", "2028-12-01", "2029-01-01"]);
    expect(r.faltaram).toEqual([{ empresa: "VARELA", de: "2028-11-01", ate: "2028-11-30" }]);

    // a leitura parou antes do fim: o mês anotado volta depois dos que faltam
    quebrado = false;
    montar({}, { varela: { proximo: "2028-12-01", refazer: [["2028-11-01", "2028-11-30"]] }, nazario: { proximo: "2029-01-01", refazer: [] } });
    expect(await completa()).toMatchObject({ faltaram: [], erros: [] });
    expect(da("VARELA")).toEqual(["2028-12-01", "2029-01-01", "2028-11-01"]);
    expect(posicao()).toMatchObject({ varela: { proximo: null, refazer: [] } });
  });

  it("erro em cima de erro para a empresa nesta rodada, em vez de insistir com o Omie", async () => {
    const pedidos: string[] = [];
    t.omie = (e, de) => {
      pedidos.push(`${e} ${de}`);
      if (e === "nazario") throw new OmieErro("Broken response from Application Server");
      return umTitulo(e, de);
    };
    await completa();
    expect(da("VARELA")).toHaveLength(JANELAS_COMPLETAS);
    expect(pedidos.filter((p) => p.startsWith("nazario"))).toHaveLength(3);
    expect(posicao()).toMatchObject({ nazario: { proximo: "2027-05-01", refazer: [["2027-02-06", "2027-02-28"], ["2027-03-01", "2027-03-31"], ["2027-04-01", "2027-04-30"]] } });
  });

  it("sem conseguir ler onde parou, não começa do zero em silêncio", async () => {
    montar({ falhar: (c) => (c.tabela === "sistema_config" && c.operacao === "ler" ? "tempo esgotado" : undefined) });
    expect(await completa()).toMatchObject({ erros: ["Não foi possível consultar onde a última leitura parou."], faltaram: [{ empresa: "VARELA" }, { empresa: "NAZÁRIO" }] });
    expect(gravadas).toEqual([]);
  });

  it("sem conseguir guardar onde parou, avisa", async () => {
    montar({ falhar: (c) => (c.tabela === "sistema_config" && c.operacao === "gravar" ? "tempo esgotado" : undefined) });
    const r = await completa();
    expect(r.feitos).toHaveLength(2 * JANELAS_COMPLETAS);
    expect(r.erros).toHaveLength(1);
    expect(r.erros[0]).toMatch(/onde a leitura parou/);
  });
});

describe("botão Sincronizar agora", () => {
  it("só diz que atualizou quando leu tudo", async () => {
    expect(await sincronizarPagarAgora()).toEqual({ ok: true, mensagem: "A pagar do Omie atualizado para os próximos 45 dias: VARELA e NAZÁRIO." });
    expect(rodadas).toMatchObject([{ rotina: "pagar-omie", situacao: "ok" }]);
  });

  it("com uma empresa de fora, diz qual, por quê e o que já foi salvo", async () => {
    t.chaves = (e) => (e === "varela" ? null : { app_key: "teste", app_secret: "teste" });
    const r = await sincronizarPagarAgora();
    expect(r.ok).toBeUndefined();
    expect(r.erro).toMatch(/^Ficou de fora: VARELA de 22\/12\/2026 a 05\/02\/2027\..*chaves da Omie.*O resto foi atualizado\./);
    expect(rodadas).toMatchObject([{ situacao: "parcial" }]);
  });

  it("sem tempo para ler nada, não diz que atualizou nem mostra parênteses vazios", async () => {
    t.omie = (_, de, __, pagina) => (vi.setSystemTime(Date.now() + 2 * MINUTO), { paginas: 3, total: 3, movimentos: [titulo(pagina, de)] });
    const r = await sincronizarPagarAgora();
    expect(r.erro).toMatch(/^Nada foi atualizado: o tempo acabou/);
    expect(r.erro).not.toMatch(/\(\)/);
    expect(rodadas).toMatchObject([{ situacao: "erro" }]);
  });

  it("se outra leitura está em andamento, avisa e não lê o Omie de novo", async () => {
    montar({ tabelas: { robo_execucoes: [{ id: "x", rotina: "pagar-omie", situacao: "rodando", iniciada_em: "2026-12-22T11:58:00Z" }] } });
    expect((await sincronizarPagarAgora()).erro).toMatch(/desde 08:58.*clique de novo/);
    expect(gravadas).toEqual([]);
  });

  it("rodada que morreu no meio, terminada ou de outro robô não impede", async () => {
    const outras = [
      { id: "a", rotina: "pagar-omie", situacao: "rodando", iniciada_em: "2026-12-22T11:40:00Z" },
      { id: "b", rotina: "pagar-omie", situacao: "ok", iniciada_em: "2026-12-22T11:58:00Z" },
      { id: "c", rotina: "caixa-omie", situacao: "rodando", iniciada_em: "2026-12-22T11:58:00Z" },
    ];
    montar({ tabelas: { robo_execucoes: outras } });
    expect((await sincronizarPagarAgora()).ok).toBe(true);
  });

  it("sem o registro das rodadas (migração por aplicar), sincroniza do mesmo jeito", async () => {
    montar({ falhar: (c) => (c.tabela === "robo_execucoes" || c.tabela === "rpc:robo_execucao_abrir" ? "não existe" : undefined), rpc: { robo_execucao_abrir: () => null } });
    expect((await sincronizarPagarAgora()).ok).toBe(true);
    expect(gravadas).toHaveLength(6);
  });
});

describe("aviso de leitura do Omie com problema", () => {
  const rodada = (id: string, horas: number, situacao: string, detalhes: object = {}, resumo: string | null = `Resumo ${id}`) => ({ id, rotina: "pagar-omie", situacao, resumo, detalhes, iniciada_em: new Date(AGORA.getTime() - horas * 60 * MINUTO).toISOString() });
  const avisos = async (...linhas: Linha[]) => {
    montar({ tabelas: { robo_execucoes: linhas } });
    return (await falhasLeituraOmie()).map((f) => [f.id, f.texto]);
  };
  const certa = { modo: "proximos", erros: [] };

  it("tudo certo, ou nenhum registro: nada a avisar", async () => {
    expect(await avisos()).toEqual([]);
    expect(await avisos(rodada("a", 3, "ok", certa), rodada("b", 8, "ok", { modo: "completo" }))).toEqual([]);
  });

  it("a falha dos meses seguintes aparece mesmo com os próximos 45 dias em dia, e some quando uma leitura dá certo", async () => {
    const falha = rodada("noite", 9, "parcial", { modo: "completo", erros: ["VARELA: as chaves da Omie não estão configuradas."] });
    expect(await avisos(rodada("manha", 3, "ok", certa), falha)).toEqual([["noite", "Resumo noite"]]);
    expect(await avisos(rodada("depois", 7, "ok", { modo: "completo" }), falha)).toEqual([]);
  });

  it("acabar o tempo só é aviso nos próximos 45 dias: nos meses seguintes a rodada continua de onde parou", async () => {
    expect(await avisos(rodada("a", 3, "parcial", { modo: "completo", erros: [] }))).toEqual([]);
    expect(await avisos(rodada("b", 3, "parcial", { modo: "proximos", erros: [] }))).toEqual([["b", "Resumo b"]]);
  });

  it("leitura em andamento não é falha; a que parou no meio é", async () => {
    expect(await avisos(rodada("a", 0.05, "rodando", {}, null), rodada("b", 3, "ok", certa))).toEqual([]);
    expect(await avisos(rodada("a", 1, "rodando", {}, null), rodada("b", 3, "ok", certa))).toEqual([["a", "a leitura parou no meio."]]);
  });

  it("sem o registro das rodadas (migração por aplicar), a tela abre sem aviso", async () => {
    montar({ falhar: (c) => (c.tabela === "robo_execucoes" ? "não existe" : undefined) });
    expect(await falhasLeituraOmie()).toEqual([]);
  });
});
