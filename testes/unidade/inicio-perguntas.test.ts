import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import { perguntaPorId } from "@/lib/perguntas/catalogo";
import { hojeBrasil, somarDias } from "@/lib/validacao/datas";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));

const { responderPergunta } = await import("@/lib/data/perguntas");

const LOJA = "00000000-0000-4000-8000-0000000000a1";
const sessao: Sessao = {
  id: "00000000-0000-4000-8000-000000000001", email: "pessoa@teste.local", nome: "Pessoa Fictícia", papel: "admin", cargo: "admin", adminSistema: true, equipeManutencao: false, branchId: null, regional: null, telasExtras: [], bloqueios: [],
};
/** Banco que devolve as linhas empatadas em outra ordem a cada página, como o Postgres pode fazer. */
const usar = (tabelas: Record<string, Linha[]>, falhar: Opcoes["falhar"] = () => undefined) => {
  const todas = { branches: [{ id: LOJA, codigo: "T01", nome: "Loja de teste" }], ...tabelas };
  banco.atual = supabaseFalso({
    tabelas: todas,
    falhar: (c) => {
      (todas as Record<string, Linha[]>)[c.tabela]?.reverse();
      return falhar(c);
    },
  });
};
const responder = async (id: string, filtros = {}) => (await responderPergunta(sessao, id, filtros))!.relatorio;

const N = 2500;
const SOMA = (N * (N - 1)) / 2;
const linhas = (f: (i: number) => Linha, n = N) => Array.from({ length: n }, (_, i) => ({ id: `id-${String(i).padStart(6, "0")}`, chave: `ch-${String(i).padStart(6, "0")}`, branch_id: LOJA, ...f(i) }));
const hoje = hojeBrasil();
const quebra = (i: number): Linha => ({ classe: "quebra", andamento: "pendente", dia: "2026-11-10", diferenca: 1, valor_quebra: i, cod_operador: 1, nome_operador: "Operador fictício" });
const pendencia = (i: number): Linha => ({ status: "pendente", vencimento: hoje, valor: i, beneficiario: "Fornecedor fictício", problema: "so_dda" });
const mes = { mes: "2026-11" };

describe("perguntas com mais de 1.000 linhas", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it.each<[string, Record<string, Linha[]>, Record<string, unknown>]>([
    ["quebras-por-loja", { caixa_diferencas: linhas(quebra) }, { quebras: N, valor: SOMA }],
    ["quebras-por-operador", { caixa_diferencas: linhas(quebra) }, { quebras: N, valor: SOMA }],
    ["quebras-sem-justificativa", { caixa_diferencas: linhas(quebra) }, { valor: SOMA }],
    ["pendencias-por-fornecedor", { conc_pendencias: linhas(pendencia) }, { pendencias: N, valor: SOMA }],
    ["pendencias-vencendo", { conc_pendencias: linhas(pendencia) }, { valor: SOMA }],
    ["enviado-omie", { conc_enviados_omie: linhas((i) => ({ empresa: "varela", via: "api", valor: i, desfeito_em: null, enviado_em: "2026-11-10T12:00:00Z" })) }, { contas: N, valor: SOMA }],
    ["resultado-por-loja", { fin_resumo_mensal: linhas((i) => ({ competencia: "2026-11", tipo: i % 2 ? "receber" : "pagar", branch_id: `loja-${String(i >> 1).padStart(6, "0")}`, total: i })) }, { receitas: (N / 2) ** 2, despesas: SOMA - (N / 2) ** 2 }],
    ["maiores-despesas", { fin_categorias: [], fin_resumo_categoria: linhas((i) => ({ competencia: "2026-11", tipo: "pagar", categoria_id: `cat-${i % 5}`, branch_id: `loja-${String(Math.floor(i / 5)).padStart(6, "0")}`, qtd: 1, total: i })) }, { valor: SOMA }],
    ["funcionarios-por-loja", { employees: linhas((i) => ({ status: i < 700 ? "ativo" : i < 1800 ? "ferias" : "afastado" })) }, { ativos: 700, ferias: 1100, afastados: 700, total: N }],
    ["horas-extras-por-loja", { folha_eventos: [{ id: "e50", chave: "he50" }], folha_lancamentos: linhas((i) => ({ competencia: "2026-11-01", evento_id: "e50", valor: i })) }, { he50: SOMA, total: SOMA }],
    ["chamados-por-loja", { tickets: linhas((i) => ({ created_at: "2026-11-10T12:00:00Z", status: i < 700 ? "resolvido" : "aberto", prioridade: i < 900 ? "alta" : "normal" })) }, { chamados: N, resolvidos: 700, urgentes: 900 }],
  ])("%s soma cada linha uma vez", async (id, tabelas, totais) => {
    usar(tabelas);
    expect((await responder(id, mes)).totais).toMatchObject(totais);
  });

  it.each<[string, Record<string, Linha[]>]>([
    ["movimentacao-do-mes", { employees: linhas((i) => ({ nome: `Pessoa ${i}`, data_admissao: "2026-11-10", data_desligamento: null })) }],
    ["aso-pendente", { employee_aso: [], employees: linhas((i) => ({ nome: "Nome igual", cargo: `c${i}`, status: "ativo" })) }],
    ["equipamentos-atencao", { it_assets: linhas((i) => ({ ativo: true, status: "manutencao", tipo: "notebook", patrimonio: `P${i}`, garantia_ate: "2026-12-01" })) }],
  ])("%s lista cada um uma vez", async (id, tabelas) => {
    usar(tabelas);
    const r = await responder(id, mes);
    expect(r.linhas).toHaveLength(N);
    expect(new Set(r.linhas.map((l) => l._href)).size).toBe(N);
  });

  it("acima de 30 mil linhas nada é cortado em silêncio", async () => {
    usar({ caixa_diferencas: linhas(() => ({ ...quebra(1) }), 31_000) });
    expect((await responder("quebras-por-loja", mes)).totais).toMatchObject({ quebras: 31_000, valor: 31_000 });
  }, 30_000);
});

describe("consulta que falha", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it.each<[string, string]>([
    ["branches", "quebras-por-loja"], // sairia "—" no lugar de cada loja
    ["fin_categorias", "maiores-despesas"], // sairia tudo como "Sem categoria"
    ["folha_eventos", "horas-extras-por-loja"], // sairia "nenhuma hora extra"
    ["fin_resumo_mensal", "resultado-por-loja"], // o mês escolhido seria inventado
  ])("%s fora do ar dá erro, não uma resposta errada", async (tabela, id) => {
    usar(
      {
        caixa_diferencas: linhas(quebra, 1),
        fin_resumo_categoria: linhas(() => ({ competencia: "2026-11", tipo: "pagar", categoria_id: "c", qtd: 1, total: 1 }), 1),
        fin_resumo_mensal: linhas(() => ({ competencia: "2026-11", tipo: "pagar", total: 1 }), 1),
        folha_lancamentos: linhas(() => ({ competencia: "2026-11-01", evento_id: "e50", valor: 1 }), 1),
      },
      (c) => (c.tabela === tabela ? "canceling statement due to statement timeout" : undefined),
    );
    await expect(responder(id, id === "resultado-por-loja" ? {} : mes)).rejects.toThrow("statement timeout");
  });
});

describe("textos que batem com a resposta", () => {
  it("pendências: a consulta parte de hoje, então a pergunta não promete as vencidas", async () => {
    usar({ conc_pendencias: linhas((i) => ({ ...pendencia(1), vencimento: somarDias(hoje, i - 1) }), 10) });
    const r = await responder("pendencias-vencendo");
    const p = perguntaPorId("pendencias-vencendo")!;
    expect(r.linhas.map((l) => l.situacao)).toEqual(["vence hoje", ...[1, 2, 3, 4, 5, 6, 7].map((d) => `vence em ${d} dia(s)`)]);
    expect(`${p.pergunta} ${p.descricao} ${r.titulo}`).not.toMatch(/vencid/i);
  });

  it("ASO: entra quem não foi desligado, inclusive exame sem validade", async () => {
    const pessoa = (id: string, status: string) => ({ id, nome: id, cargo: null, branch_id: LOJA, status });
    usar({
      employees: [pessoa("sem exame", "ativo"), pessoa("de férias", "ferias"), pessoa("sem validade", "afastado"), pessoa("em dia", "ativo"), pessoa("desligado", "desligado")],
      employee_aso: [
        { id: "1", employee_id: "de férias", ativo: true, data_validade: somarDias(hoje, -1), data_realizacao: null },
        { id: "2", employee_id: "sem validade", ativo: true, data_validade: null, data_realizacao: hoje },
        { id: "3", employee_id: "em dia", ativo: true, data_validade: somarDias(hoje, 90), data_realizacao: hoje },
      ],
    });
    const r = await responder("aso-pendente");
    expect(r.linhas.map((l) => l.nome).sort()).toEqual(["de férias", "sem exame", "sem validade"]);
    const { descricao } = perguntaPorId("aso-pendente")!;
    expect(descricao).toMatch(/afastad.*férias/i);
    expect(descricao).toMatch(/sem.*validade/i);
  });
});
