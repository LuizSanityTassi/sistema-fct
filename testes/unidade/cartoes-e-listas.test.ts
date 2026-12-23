// Cartões, atalhos e perguntas prontas fora da Central: o endereço de cada número, lido pelo leitor de filtros da tela que ele
// abre, traz os mesmos registros que foram contados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import { linkCaixa } from "@/lib/caixa/situacoes";
import { ehAbertura, linkChamados } from "@/lib/chamados/situacoes";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

const EU = "00000000-0000-4000-8000-000000000001";
const LOJA = "00000000-0000-4000-8000-0000000000f1";
const OUTRA = "00000000-0000-4000-8000-0000000000f2";
const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
const { lerFiltrosPendencias, listarPendencias } = await import("@/lib/data/conciliacao");
const { lerFiltrosCaixa, listarCaixas } = await import("@/lib/data/diferenca-caixa");
const { lerFiltrosChamados, listarChamados } = await import("@/lib/data/chamados");
const { carregarIndicadoresChamados } = await import("@/lib/data/chamados-indicadores");
const { contarPorStatus, lerFiltrosFuncionarios, listarFuncionarios } = await import("@/lib/data/funcionarios");
const { carregarComparativos } = await import("@/lib/data/dashboard-comparativos");
const { responderPergunta } = await import("@/lib/data/perguntas");
const { paraDecidir } = await import("@/lib/data/ponto");

const sessao: Sessao = { id: EU, email: "pessoa@exemplo.test", nome: "Pessoa Fictícia", papel: "admin", cargo: "admin", adminSistema: true, equipeManutencao: false, branchId: null, regional: null, telasExtras: [], bloqueios: [] };
const usar = (tabelas: Record<string, Linha[]>, rpc: Record<string, (a: Linha) => unknown> = {}) => void (banco.atual = supabaseFalso({ tabelas, rpc }));
const parametros = (href: string) => Object.fromEntries(new URL(href, "https://x").searchParams);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T22:30:00-03:00") });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => void vi.useRealTimers());

describe("funcionários", () => {
  it("cada cartão de situação abre só aquela situação", async () => {
    const quantos = { ativo: 5, afastado: 2, ferias: 1, desligado: 3 };
    usar({ employees: Object.entries(quantos).flatMap(([status, n]) => Array.from({ length: n }, (_, i) => ({ id: `${status}${i}`, nome: `${status}${i}`, status, branch_id: LOJA }))) });
    const contagem = await contarPorStatus();
    expect(contagem).toEqual(quantos);
    for (const s of ["ativo", "afastado", "ferias"] as const) expect((await listarFuncionarios(lerFiltrosFuncionarios({ situacao: s }))).total).toBe(contagem[s]);
    expect((await listarFuncionarios(lerFiltrosFuncionarios({ situacao: "desligados" }))).total).toBe(3);
    // sem situação no endereço continua "em atividade": todos os que não foram desligados
    expect((await listarFuncionarios(lerFiltrosFuncionarios({}))).total).toBe(8);
  });
  it("conta além das 1.000 linhas que o banco devolve por vez", async () => {
    usar({ employees: Array.from({ length: 1001 }, (_, i) => ({ id: String(i).padStart(5, "0"), status: "ativo" })) });
    expect((await contarPorStatus()).ativo).toBe(1001);
  });
});

describe("painel geral", () => {
  const pend = (chave: string, criado_em: string, extra: Linha = {}) => ({ chave, criado_em, problema: "SO_DDA", filial: 1, beneficiario: "FORNECEDOR FICTÍCIO", valor: 10, vencimento: "2027-01-10", status: "pendente", responsavel: null, ...extra });
  it("'Pendências novas' abre as encontradas no mês, também as já resolvidas", async () => {
    const conc_pendencias = [
      pend("virada", "2026-12-01T02:59:00Z"), // 30/11 às 23h59 em São Paulo
      pend("primeira", "2026-12-01T03:00:00Z"), pend("resolvida", "2026-12-10T12:00:00Z", { status: "resolvido" }),
      pend("vencida", "2026-12-11T12:00:00Z", { vencimento: "2026-12-12" }), pend("antiga", "2026-11-10T12:00:00Z"),
    ];
    usar({ conc_pendencias, conc_conciliacoes: [] }, {
      conc_pendencias_novas: () => {
        const dias = new Map<string, number>();
        for (const p of conc_pendencias) { const d = new Date(Date.parse(p.criado_em) - 3 * 3_600_000).toISOString().slice(0, 10); dias.set(d, (dias.get(d) ?? 0) + 1); }
        return [...dias].map(([dia, qtd]) => ({ dia, qtd }));
      },
    });
    const cartao = (await carregarComparativos(sessao)).cartoes.find((c) => c.id === "conc-pend")!;
    const { lista } = await listarPendencias(lerFiltrosPendencias(parametros(cartao.href)), EU);
    expect(cartao.atual).toBe(3);
    expect(lista.map((p) => p.chave).sort()).toEqual(["primeira", "resolvida", "vencida"]);
  });
});

describe("caixa", () => {
  const q = (id: string, dia: string, andamento: string, extra: Linha = {}) => ({ id, dia, andamento, classe: "quebra", valor_quebra: 10, diferenca: 10, branch_id: LOJA, coletado_em: `${dia}T12:00:00Z`, employee_id: null, gestor_id: null, ...extra });
  const caixa_diferencas = [
    q("a", "2026-11-18", "pendente"), q("b", "2026-11-30", "justificada"), q("c", "2026-11-15", "mantida"), q("d", "2026-12-01", "pendente"),
    q("e", "2026-11-20", "pendente", { branch_id: OUTRA }), q("f", "2026-11-21", "pendente", { classe: "tolerancia" }),
  ];
  const abrir = async (href: string) => (await listarCaixas(lerFiltrosCaixa(parametros(href)))).itens.map((x) => x.id).sort();
  it("'Quebras em aberto' abre as que ninguém decidiu, de qualquer mês", async () => {
    usar({ caixa_diferencas });
    expect(await abrir(linkCaixa("em_aberto"))).toEqual(["a", "b", "d", "e"]);
  });
  it("a pergunta das quebras por loja abre as quebras daquela loja naquele mês", async () => {
    usar({ caixa_diferencas, branches: [{ id: LOJA, codigo: "F001", nome: "Loja Fictícia" }, { id: OUTRA, codigo: "F002", nome: "Outra" }] });
    const r = await responderPergunta(sessao, "quebras-por-loja", { mes: "2026-11" });
    const linha = r!.relatorio.linhas.find((l) => l.loja === "F001")!;
    expect(linha.quebras).toBe(3);
    expect(await abrir(String(linha._href))).toEqual(["a", "b", "c"]);
  });
});

describe("chamados", () => {
  const t = (id: string, created_at: string, extra: Linha = {}) => ({ id, numero: 1, titulo: "Fictício", categoria: "ti", subcategoria: "rede", prioridade: "media", status: "resolvido", created_at, updated_at: created_at, prazo_desde: created_at, resolved_at: null, primeira_resposta_em: null, responsavel: null, solicitante: EU, branch_id: LOJA, unidade: { id: LOJA, codigo: "F001", nome: "Loja Fictícia" }, ...extra });
  const tickets = [t("novo", "2026-12-20T12:00:00Z"), t("medio", "2026-11-28T12:00:00Z", { status: "aberto" }), t("velho", "2026-09-01T12:00:00Z")];
  const abrir = async (href: string) => (await listarChamados(lerFiltrosChamados(parametros(href)), EU)).itens.map((x) => x.id).sort();
  it("'Por loja' dos indicadores abre os chamados do mesmo período", async () => {
    usar({ tickets });
    const { porLoja } = await carregarIndicadoresChamados("30");
    expect(porLoja[0].total).toBe(2);
    expect(await abrir(linkChamados({ situacao: "todos", filial: LOJA, abertura: "30" }))).toEqual(["medio", "novo"]);
  });
  it("por mês, vai do dia 1 ao último no horário de São Paulo", async () => {
    usar({ tickets: [...tickets, t("virada", "2026-12-01T02:30:00Z"), t("dia1", "2026-12-01T03:30:00Z")] });
    expect(await abrir(linkChamados({ situacao: "todos", abertura: "2026-12" }))).toEqual(["dia1", "novo"]);
    expect(await abrir(linkChamados({ situacao: "todos", abertura: "2026-11" }))).toEqual(["medio", "virada"]);
  });
  it("período inventado não filtra nem quebra a lista", () => {
    for (const v of ["2026-13", "abc", "0", "-3", "99999"]) expect(ehAbertura(v)).toBe(false);
    expect(lerFiltrosChamados({ abertura: "2026-13" }).abertura).toBeUndefined();
  });
});

describe("ponto", () => {
  it("o painel e a lista tiram o pedido que a própria pessoa não pode decidir", () => {
    const pedidos = [{ solicitado_por: EU, employee_id: "x" }, { solicitado_por: "outro", employee_id: "meu" }, { solicitado_por: "outro", employee_id: "x" }, { solicitado_por: null, employee_id: "x" }];
    expect(paraDecidir(pedidos, EU, "meu")).toHaveLength(2);
    expect(paraDecidir(pedidos, EU, undefined)).toHaveLength(3);
  });
});
