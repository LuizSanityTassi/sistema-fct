import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIORIDADE_LABEL, STATUS_CHAMADO_LABEL, type PrioridadeChamado, type StatusChamado } from "@/lib/chamados/rotulos";
import { ehFiltroSituacao, filtrarSituacao, linkChamados, naSituacao, PRIORIDADES_URGENTES, SITUACOES, type FiltroSituacao } from "@/lib/chamados/situacoes";
import { CARTOES_CHAMADOS, lerFiltrosChamados, listarChamados, resumoChamados } from "@/lib/data/chamados";
import { resumoFilaSetor } from "@/lib/data/fila-setor";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));

const AGORA = Date.parse("2026-12-22T15:00:00Z");
const FILIAL = "11111111-1111-4111-8111-111111111111";
const haHoras = (h: number) => new Date(AGORA - h * 3_600_000).toISOString();
const STATUS = Object.keys(STATUS_CHAMADO_LABEL) as StatusChamado[];
const PRIORIDADES = Object.keys(PRIORIDADE_LABEL) as PrioridadeChamado[];

type Ticket = Linha & { id: string; status: StatusChamado; prioridade: PrioridadeChamado; responsavel: string | null; created_at: string; resolved_at: string | null; primeira_resposta_em: string | null };

/** Todas as combinações que mudam a conta: situação × responsável × prioridade × idade × respondido × quando foi resolvido. */
function todosOsCasos(): Ticket[] {
  const out: Ticket[] = [];
  for (const status of STATUS)
    for (const responsavel of [null, "ana"])
      for (const prioridade of PRIORIDADES)
        for (const idade of [0.2, 3, 60 * 24])
          for (const respondido of [false, true])
            for (const resolvidoHa of status === "resolvido" ? [1, 29 * 24, 31 * 24] : [null])
              out.push({
                id: `t${String(out.length).padStart(5, "0")}`,
                numero: out.length + 1,
                titulo: `Chamado ${out.length + 1}`,
                categoria: out.length % 2 ? "ti" : "manutencao",
                subcategoria: out.length % 5 === 0 ? "acesso" : "informatica",
                status,
                responsavel,
                prioridade,
                solicitante: "beto",
                branch_id: FILIAL,
                unidade: { id: FILIAL, codigo: "F001", nome: "Centro" },
                created_at: haHoras(Math.max(idade, resolvidoHa ?? 0) + 1),
                updated_at: haHoras(1),
                resolved_at: resolvidoHa === null ? null : haHoras(resolvidoHa),
                primeira_resposta_em: respondido ? haHoras(0.5) : null,
              });
  return out;
}

const SITUACOES_TODAS = [...Object.keys(SITUACOES), ...STATUS, "todos"] as FiltroSituacao[];

beforeEach(() => {
  vi.useFakeTimers({ now: AGORA, toFake: ["Date"] });
  banco.atual = supabaseFalso({ tabelas: { tickets: todosOsCasos() } });
});

describe("situações de chamado", () => {
  it.each(SITUACOES_TODAS)("%s: o filtro da consulta e a conferência da linha escolhem os mesmos chamados", async (situacao) => {
    const casos = todosOsCasos();
    const consulta = (banco.atual as ReturnType<typeof supabaseFalso>).from("tickets").select("*");
    const { data } = await filtrarSituacao(consulta as never, situacao, AGORA);
    const doBanco = (data as Ticket[]).map((t) => t.id).sort();
    expect(doBanco).toEqual(casos.filter((t) => naSituacao(situacao, t, AGORA)).map((t) => t.id));
    expect(doBanco.length).toBeGreaterThan(0);
  });

  it("separa quem não tem responsável de quem já está em andamento", () => {
    const novo = todosOsCasos().find((t) => t.status === "aberto" && !t.responsavel)!;
    expect(naSituacao("sem_responsavel", novo, AGORA)).toBe(true);
    expect(naSituacao("em_andamento", novo, AGORA)).toBe(false);
    expect(naSituacao("em_andamento", { ...novo, responsavel: "ana" }, AGORA)).toBe(true);
  });

  it("não aceita situação inventada nem propriedade herdada de objeto", () => {
    for (const v of ["", "toString", "constructor", "aberto,resolvido", "qualquer"]) expect(ehFiltroSituacao(v)).toBe(false);
  });
});

describe("cartão × lista de chamados", () => {
  it("cada cartão mostra exatamente o total da lista que ele abre", async () => {
    const resumo = await resumoChamados();
    for (const situacao of CARTOES_CHAMADOS) {
      const url = new URL(linkChamados({ situacao }), "https://portal.test");
      const filtros = lerFiltrosChamados(Object.fromEntries(url.searchParams));
      const lista = await listarChamados(filtros, "beto");
      expect(lista.total, situacao).toBe(resumo[situacao]);
      expect(resumo[situacao], situacao).toBeGreaterThan(0);
    }
  });

  it("o painel do setor conta o mesmo que a lista, com mais de 1.000 chamados em aberto", async () => {
    const base = todosOsCasos();
    const muitos = Array.from({ length: 1_200 }, (_, i): Linha => ({ ...base[0], id: `m${String(i).padStart(5, "0")}`, numero: 50_000 + i, categoria: "ti", status: "aberto", responsavel: i % 3 ? "ana" : null, prioridade: i % 4 ? "normal" : "critica" }));
    banco.atual = supabaseFalso({ tabelas: { tickets: [...base, ...muitos] } });
    const painel = await resumoFilaSetor("ti");
    const totalDe = async (f: Parameters<typeof linkChamados>[0]) => {
      const url = new URL(linkChamados({ categoria: "ti", ...f }), "https://portal.test");
      return (await listarChamados(lerFiltrosChamados(Object.fromEntries(url.searchParams)), "beto")).total;
    };
    expect(painel.abertos).toBeGreaterThan(1_000);
    expect(painel.abertos).toBe(await totalDe({}));
    expect(painel.semResponsavel).toBe(await totalDe({ situacao: "sem_responsavel" }));
    expect(painel.aguardando).toBe(await totalDe({ situacao: "aguardando" }));
    expect(painel.resolvidos30).toBe(await totalDe({ situacao: "resolvidos_30" }));
    expect(painel.urgentes).toBe(await totalDe({ prioridade: PRIORIDADES_URGENTES }));
    expect(painel.acessosPendentes).toBe(await totalDe({ tipo: "acesso" }));
    expect(painel.porLoja[0].abertos).toBe(await totalDe({ filial: FILIAL }));
  });

  it("falha na contagem aparece como erro, nunca como zero", async () => {
    banco.atual = supabaseFalso({ tabelas: { tickets: todosOsCasos() }, falhar: (c) => (c.contagem ? "canceling statement due to statement timeout" : undefined) });
    await expect(resumoChamados()).rejects.toMatchObject({ message: expect.stringContaining("timeout") });
  });
});

describe("filtros da lista de chamados", () => {
  it("o endereço antigo do SLA continua valendo", () => {
    expect(lerFiltrosChamados({ sla: "estourado" }).status).toBe("sla_estourado");
  });

  it("ignora prioridade, situação e página que não existem", () => {
    const f = lerFiltrosChamados({ prioridade: "urgentissima,alta,toString", status: "toString", pagina: "-3" });
    expect(f).toMatchObject({ prioridade: ["alta"], status: "abertos", pagina: 1 });
  });

  it("acha pelo número com ou sem #", async () => {
    for (const q of ["12", "#12", " # 12 "]) {
      const r = await listarChamados(lerFiltrosChamados({ q, status: "todos" }), "beto");
      expect(r.itens.map((t) => t.numero)).toEqual([12]);
    }
  });
});
