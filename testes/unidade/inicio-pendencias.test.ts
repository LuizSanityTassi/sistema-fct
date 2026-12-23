import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import { REGRAS } from "@/lib/conferencia/regras";
import { DIAS_AVISO, situacaoDocumento } from "@/lib/filiais/documentos";
import { diasAtras, somarDias } from "@/lib/validacao/datas";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
const { carregarPendencias } = await import("@/lib/data/pendencias");
const { lerFiltrosChamados, listarChamados } = await import("@/lib/data/chamados");

const sessao = (extra: Partial<Sessao> = {}): Sessao => ({
  id: "00000000-0000-4000-8000-000000000001", email: "pessoa@teste.local", nome: "Pessoa Fictícia", papel: "admin", cargo: "admin", adminSistema: true, equipeManutencao: false, branchId: null, regional: null, telasExtras: [], bloqueios: [], ...extra,
});
/** `faltando`: funções que ainda não existem no banco (migração por aplicar). */
const usar = (o: Opcoes = {}, faltando: string[] = []) => {
  const falso = supabaseFalso({ ...o, rpc: { televendas_sangrias_abertas: () => 0, ponto_filiais_a_fechar: () => [], ...o.rpc }, tabelas: { caixa_coletas: [{ dia: diasAtras(1), status: "ok" }], conferencia_dados: [{ conferida_em: "2026-12-10T10:15:00Z", itens: Object.keys(REGRAS).map((chave) => ({ chave, quantidade: 0, exemplos: [] })) }], ...o.tabelas } });
  const rpc = falso.rpc.bind(falso);
  banco.atual = Object.assign(falso, { rpc: ((nome: string, args: Linha) => (faltando.includes(nome) ? Promise.resolve({ data: null, count: null, error: { code: "PGRST202", message: "function not found" } }) : rpc(nome, args))) as typeof falso.rpc });
};
const HOJE = "2026-12-10";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${HOJE}T12:00:00-03:00`) });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => void vi.useRealTimers());

describe("chamados: só avisa quem atende", () => {
  const ha = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const chamado = (numero: number, categoria: string, extra: Linha = {}): Linha => ({
    id: String(numero), numero, categoria, tipo: "outros", titulo: "x", branch_id: null, solicitante: "outra", responsavel: null, primeira_resposta_em: null, resolved_at: null, status: "aberto", prioridade: "critica", created_at: ha(200), prazo_desde: ha(200), ...extra,
  });
  const CATEGORIAS = ["ti", "rh", "financeiro", "manutencao", "compras", "marketing", "outros"];
  const doSetor = async (quem: Partial<Sessao>, tickets: Linha[]) => {
    usar({ tabelas: { tickets } });
    const s = sessao({ adminSistema: false, ...quem });
    const itens = (await carregarPendencias(s)).itens.filter((p) => p.id === "chamados-sla" || p.id === "chamados-sem-responsavel");
    for (const p of itens) {
      const lista = await listarChamados(lerFiltrosChamados(Object.fromEntries(new URL(p.href, "https://x").searchParams)), s.id);
      expect([p.id, lista.total]).toEqual([p.id, p.quantidade]);
    }
    return Object.fromEntries(itens.map((p) => [p.id, p.quantidade]));
  };

  it("chamado da TI estourado não cobra quem só atende manutenção", async () => {
    expect(await doSetor({ papel: "manutencao", cargo: "manutencao" }, [chamado(1, "ti")])).toEqual({});
    expect(await doSetor({ papel: "ti", cargo: "ti" }, [chamado(1, "ti")])).toEqual({ "chamados-sla": 1, "chamados-sem-responsavel": 1 });
  });

  it.each<[string, Partial<Sessao>, number]>([
    ["Manutenção: só os de Manutenção", { papel: "manutencao", cargo: "manutencao" }, 1],
    // os outros setores contam o que enxergam: quem corta é a regra de acesso do banco (aqui não há)
    ["TI: todos os que enxerga", { papel: "ti", cargo: "ti" }, 7],
    ["gerente da equipe de manutenção: só os de Manutenção", { papel: "gerente", cargo: "gerente", equipeManutencao: true }, 1],
    ["administrador: todos", { papel: "admin", cargo: "admin" }, 7],
  ])("%s, e o link abre a mesma quantidade", async (_, quem, n) => {
    expect(await doSetor(quem, CATEGORIAS.map((c, i) => chamado(i + 1, c)))).toEqual({ "chamados-sla": n, "chamados-sem-responsavel": n });
  });

  it("quem não atende setor nenhum não recebe esses avisos", async () => {
    expect(await doSetor({ papel: "gerente", cargo: "gerente" }, CATEGORIAS.map((c, i) => chamado(i + 1, c)))).toEqual({});
  });
});

describe("alvarás: o sino conta o que a tela mostra", () => {
  it("qualquer combinação de andamento e vencimento cai no aviso da situação que o quadro mostra", async () => {
    const vencimentos = [null, -400, -1, 0, 1, DIAS_AVISO, DIAS_AVISO + 1].map((d) => (d === null ? null : somarDias(HOJE, d)));
    const docs = ["emitido", "em_andamento", "protocolado", "desatualizado", "sem_documento"].flatMap((andamento) => vencimentos.map((vencimento) => ({ id: `${andamento} ${vencimento}`, andamento, vencimento, branches: { ativo: true } })));
    const noQuadro = (...situacoes: string[]) => docs.filter((d) => situacoes.includes(situacaoDocumento(d, HOJE))).length;
    usar({ tabelas: { filial_documentos: docs } });
    const itens = (await carregarPendencias(sessao())).itens.filter((p) => p.area === "Alvarás");
    expect(Object.fromEntries(itens.map((p) => [p.id, p.quantidade]))).toEqual({
      "alvaras-vencidos": noQuadro("vencido"),
      "alvaras-sem-documento": noQuadro("sem_documento", "desatualizado"),
      "alvaras-vencendo": noQuadro("vencendo"),
    });
  });

  it("'sem documento' que ainda guarda a data antiga entra no aviso", async () => {
    usar({ tabelas: { filial_documentos: [{ id: "1", andamento: "sem_documento", vencimento: somarDias(HOJE, -1), branches: { ativo: true } }] } });
    const c = await carregarPendencias(sessao());
    expect(c.itens.filter((p) => p.area === "Alvarás").map((p) => [p.id, p.quantidade])).toEqual([["alvaras-sem-documento", 1]]);
  });
});

describe("ponto: mês passado sem fechar", () => {
  const FALTANDO = ["ponto_filiais_a_fechar"];
  const aviso = async (quem: Partial<Sessao> = {}) => {
    const c = await carregarPendencias(sessao(quem));
    const p = c.itens.find((x) => x.id === "ponto-fechamento");
    return { aviso: p && [p.quantidade, p.titulo, p.detalhe], href: p?.href, falhas: c.falhas };
  };
  const filiais = (n: number) => Array.from({ length: n }, (_, i) => ({ branch_id: `b${i + 1}`, codigo: `T${String(i + 1).padStart(2, "0")}`, nome: `Loja ${i + 1}` }));

  it("uma filial fechada não apaga o aviso das outras: diz quantas faltam e quais", async () => {
    const pedidos: Linha[] = [];
    usar({ rpc: { ponto_filiais_a_fechar: (a) => (pedidos.push(a), filiais(2)) } });
    const r = await aviso();
    expect(pedidos).toEqual([{ p_competencia: "2026-11-01" }]);
    expect(r.aviso).toEqual([2, "Ponto de novembro de 2026 ainda não foi fechado em 2 filiais", "Falta fechar: T01, T02. Confira as inconsistências e feche para lançar o saldo no banco de horas."]);
    expect(r.href).toBe("/ponto/fechamento?mes=2026-11");
  });
  it("uma só, e muitas", async () => {
    usar({ rpc: { ponto_filiais_a_fechar: () => filiais(1) } });
    expect((await aviso()).aviso?.[1]).toBe("Ponto de novembro de 2026 ainda não foi fechado em 1 filial");
    usar({ rpc: { ponto_filiais_a_fechar: () => filiais(9) } });
    expect((await aviso()).aviso?.[2]).toContain("T01, T02, T03, T04, T05, T06 e mais 3.");
  });
  it("todas fechadas: nada a avisar", async () => {
    usar();
    expect(await aviso()).toEqual({ aviso: undefined, href: undefined, falhas: [] });
  });
  it("só para administrador e RH, e só a partir do dia 5", async () => {
    usar({ rpc: { ponto_filiais_a_fechar: () => filiais(2) } });
    expect((await aviso({ papel: "rh", cargo: "rh" })).aviso?.[0]).toBe(2);
    expect((await aviso({ papel: "gerente", cargo: "gerente" })).aviso).toBeUndefined();
    vi.setSystemTime(new Date("2026-12-04T12:00:00-03:00"));
    expect((await aviso()).aviso).toBeUndefined();
  });
  it("consulta que falha não vira 'tudo fechado'", async () => {
    usar({ falhar: (c) => (c.tabela === "rpc:ponto_filiais_a_fechar" ? "canceling statement due to statement timeout" : undefined) });
    expect((await aviso()).falhas).toEqual([{ area: "Ponto", verificacao: "fechamento do mês passado" }]);
  });

  describe("antes da migração 0241", () => {
    const marcou = (branch_id: string, extra: Linha = {}) => ({ id: crypto.randomUUID(), branch_id, momento: "2026-11-10T12:00:00Z", anulada: false, ...extra });
    const fechou = (branch_id: string, extra: Linha = {}) => ({ branch_id, competencia: "2026-11-01", status: "fechado", ...extra });

    it("ainda falta alguma filial: avisa, sem inventar quantas", async () => {
      usar({ tabelas: { ponto_marcacoes: [marcou("a"), marcou("b")], ponto_fechamentos: [fechou("a")] } }, FALTANDO);
      expect((await aviso()).aviso).toEqual([1, "Ponto de novembro de 2026 ainda não foi fechado em todas as filiais", "Confira as inconsistências e feche para lançar o saldo no banco de horas."]);
      usar({ tabelas: { ponto_marcacoes: [marcou("a")], ponto_fechamentos: [fechou("a", { status: "reaberto" })] } }, FALTANDO);
      expect((await aviso()).aviso?.[0]).toBe(1);
    });
    it("todas fechadas, só marcação anulada ou de outro mês: nada a avisar", async () => {
      usar({ tabelas: { ponto_marcacoes: [marcou("a"), marcou("b", { anulada: true }), marcou("c", { momento: "2026-12-01T03:00:00Z" })], ponto_fechamentos: [fechou("a")] } }, FALTANDO);
      expect(await aviso()).toEqual({ aviso: undefined, href: undefined, falhas: [] });
    });
    it.each(["ponto_marcacoes", "ponto_fechamentos"])("%s fora do ar: não verificado", async (tabela) => {
      usar({ tabelas: { ponto_marcacoes: [marcou("a")] }, falhar: (c) => (c.tabela === tabela ? "canceling statement due to statement timeout" : undefined) }, FALTANDO);
      expect(await aviso()).toEqual({ aviso: undefined, href: undefined, falhas: [{ area: "Ponto", verificacao: "fechamento do mês passado" }] });
    });
  });
});
