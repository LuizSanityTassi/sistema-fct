// Listas que abriam centenas de linhas de uma vez: agora vêm por página, com o total de verdade e sem perder o filtro.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import { linkChamados } from "@/lib/chamados/situacoes";
import { fontesDoPainel } from "@/lib/integracoes/frescor";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
const fct = { ...(await import("@/lib/data/conciliacao")), ...(await import("@/lib/data/fornecedores")) };
const gi = { ...(await import("@/lib/data/conciliacao-gi")), ...(await import("@/lib/data/fornecedores-gi")) };
const { carregarIndicadoresChamados } = await import("@/lib/data/chamados-indicadores");
const { carregarComparativos } = await import("@/lib/data/dashboard-comparativos");
const { lerFiltrosChamados, listarChamados } = await import("@/lib/data/chamados");
const usar = (o: Opcoes) => void (banco.atual = supabaseFalso(o));
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe.each([["FCT", fct, ""], ["GI", gi, "gi_"]] as const)("DDA × Trier (%s)", (_, m, pre) => {
  // 1.001 arquivos ativos com a mesma data (só o id desempata) e 3 arquivados
  const arquivos = Array.from({ length: 1004 }, (_, i) => ({ id: String(i).padStart(5, "0"), nome: i % 2 ? `titulos ${i}.ret` : `planilha_${i}.xlsx`, tipo: i % 2 ? "dda_ret" : "dda_planilha", filial: 1, enviado_em: "2026-12-01T10:00:00Z", arquivado_em: i > 1000 ? "2026-12-02T10:00:00Z" : null }));
  const listar = (sp: Record<string, string>) => m.listarArquivos(m.lerFiltrosArquivos(sp));

  it("arquivos: todas as páginas juntas trazem todos, sem repetir", async () => {
    usar({ tabelas: { [`${pre}conc_arquivos`]: arquivos } });
    const primeira = await listar({});
    expect([primeira.total, primeira.paginas, primeira.linhas.length]).toEqual([1001, 21, 50]);
    const ids = new Set<string>();
    for (let p = 1; p <= primeira.paginas; p++) for (const a of (await listar({ pagina: String(p) })).linhas) ids.add(a.id);
    expect(ids.size).toBe(1001);
  });
  it("arquivos: o filtro vale para o total, e página que não existe mostra a última", async () => {
    usar({ tabelas: { [`${pre}conc_arquivos`]: arquivos } });
    expect((await listar({ arquivados: "1" })).total).toBe(3);
    const r = await listar({ tipo: "dda_ret", q: "titulos", pagina: "99" });
    expect([r.total, r.pagina, r.paginas, r.linhas.length]).toEqual([500, 10, 10, 50]);
    expect((await listar({ pagina: "-1" })).pagina).toBe(1);
  });
  it("arquivos: consulta que falha não vira lista vazia", async () => {
    usar({ tabelas: { [`${pre}conc_arquivos`]: arquivos }, falhar: () => "tempo esgotado" });
    await expect(listar({})).rejects.toThrow("tempo esgotado");
  });
  it("fornecedores: 50 por página, com números de verdade e o total", async () => {
    const pedidos: Linha[] = [];
    const todos = Array.from({ length: 120 }, (_, i) => ({ raiz: String(i).padStart(8, "0"), nome: `F${i}`, qtd: "2", total: "10.50", cnpjs: "1", bancos: "1", exatos: "1", divergencias: "0", fora_padrao: "0" }));
    usar({ rpc: { [`${pre}conc_fornecedores_lista`]: (a) => (pedidos.push(a), todos) } });
    const r = await m.listarFornecedores("abc", 3);
    expect([r.total, r.paginas, r.linhas.length, r.linhas[0].raiz, r.linhas[0].total]).toEqual([120, 3, 20, "00000100", 10.5]);
    expect(pedidos[0]).toMatchObject({ p_q: "abc", p_limite: 1000 });
  });
});

describe("cartões de chamado do painel geral", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T12:00:00-03:00") }));
  afterEach(() => void vi.useRealTimers());
  const sessao = { id: "eu", papel: "admin", cargo: "admin", adminSistema: true, telasExtras: [], bloqueios: [] } as unknown as Sessao;
  const t = (id: string, aberto: string, respondido: string | null, extra: Linha = {}) => ({ id, numero: 1, titulo: "Fictício", categoria: "ti", subcategoria: "rede", prioridade: "alta", status: "aberto", responsavel: null, created_at: aberto, prazo_desde: aberto, updated_at: aberto, resolved_at: null, primeira_resposta_em: respondido, unidade: null, ...extra });
  const tickets = [
    t("no-prazo", "2026-12-05T12:00:00Z", "2026-12-05T13:00:00Z"),
    t("atrasado", "2026-12-06T12:00:00Z", "2026-12-06T18:00:00Z"),
    t("estourado", "2026-12-07T12:00:00Z", null),
    // dentro dos últimos 30 dias, mas de novembro: não pode entrar na conta do mês
    t("novembro", "2026-11-28T12:00:00Z", "2026-11-28T12:10:00Z"),
    t("novembro-estourado", "2026-11-29T12:00:00Z", null),
  ];
  it("'Chamados abertos' e '1ª resposta no prazo' abrem os indicadores do mesmo mês, com o mesmo número", async () => {
    usar({ tabelas: { tickets } });
    const { cartoes } = await carregarComparativos(sessao);
    const cartao = (id: string) => cartoes.find((c) => c.id === id)!;
    const mes = new URL(cartao("sla").href, "https://x").searchParams.get("mes")!;
    expect(cartao("chamados").href).toBe(cartao("sla").href);
    const { geral } = await carregarIndicadoresChamados(mes);
    expect(mes).toBe("2026-12");
    expect([geral.total, Math.round(geral.slaPct!)]).toEqual([cartao("chamados").atual, Math.round(cartao("sla").atual)]);
    expect([geral.total, Math.round(geral.slaPct!), geral.slaEstourados]).toEqual([3, 33, 1]);
  });
  it("'estourado(s) agora' abre os mesmos chamados", async () => {
    usar({ tabelas: { tickets } });
    for (const abertura of ["2026-12", "30"]) {
      const { geral } = await carregarIndicadoresChamados(abertura);
      const href = linkChamados({ situacao: "sla_estourado", abertura });
      const lista = await listarChamados(lerFiltrosChamados(Object.fromEntries(new URL(href, "https://x").searchParams)), "eu");
      expect(lista.total, abertura).toBe(geral.slaEstourados);
    }
  });
});

it("o painel geral só diz a data dos dados das telas que a pessoa abre", () => {
  expect(fontesDoPainel(() => false)).toEqual([]);
  expect(fontesDoPainel((h) => h === "/vendas")).toEqual(["vendas-hoje"]);
  expect(fontesDoPainel(() => true)).toEqual(["vendas-hoje", "caixa-trier", "conciliacao", "retorno"]);
});
