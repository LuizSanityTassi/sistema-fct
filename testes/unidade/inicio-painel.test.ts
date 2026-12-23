import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import { diasAtras, instanteBrasil, mesBrasil } from "@/lib/validacao/datas";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
const { carregarFiliaisOperacao } = await import("@/lib/data/dashboard-filiais");
const { carregarComparativos } = await import("@/lib/data/dashboard-comparativos");
const { ferramentasDe } = await import("@/lib/ia/ferramentas");

const sessao = (extra: Partial<Sessao> = {}): Sessao => ({
  id: "00000000-0000-4000-8000-000000000001", email: "pessoa@teste.local", nome: "Pessoa Fictícia", papel: "admin", cargo: "admin", adminSistema: true, equipeManutencao: false, branchId: null, regional: null, telasExtras: [], bloqueios: [], ...extra,
});
const usar = (o: Opcoes) => void (banco.atual = supabaseFalso(o));
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("situação de cada filial", () => {
  const filial = (codigo: string, extra: Linha = {}): Linha => ({
    branch_id: codigo, codigo, nome: codigo, regional: null, caixas_recentes: 0, quebras_total: 0, quebras_abertas: 0, quebras_paradas: 0, quebras_valor: 0, conc_abertas: 0, conc_vencidas: 0, conc_pct: null, conc_em: null, chamados_abertos: 0, aso_vencidos: 0, ...extra,
  });
  const situacao = async (...filiais: Linha[]) => {
    usar({ rpc: { dashboard_filiais: () => filiais } });
    return (await carregarFiliaisOperacao(sessao())).linhas;
  };

  it("conciliação vencida não pesa nem é cobrada: saiu das telas em 24/11/2026", async () => {
    const [l] = await situacao(filial("T01", { conc_abertas: 6, conc_vencidas: 6 }));
    expect(l).toMatchObject({ status: "em_dia", concAbertas: 0, pendencias: [] });
  });

  it("com ou sem a migração 0240 aparecem só as que vencem de hoje em diante", async () => {
    const [antes] = await situacao(filial("T01", { conc_abertas: 10, conc_vencidas: 6 }));
    const [depois] = await situacao(filial("T01", { conc_abertas: 4, conc_vencidas: 0 }));
    expect(antes).toEqual(depois);
    expect(depois).toMatchObject({ status: "em_dia", concAbertas: 4, pendencias: ["4 pendências de conciliação"] });
  });

  it("quebra, ASO e a ordem da lista continuam iguais", async () => {
    const linhas = await situacao(filial("aso", { aso_vencidos: 1 }), filial("em dia", { quebras_abertas: 2, quebras_valor: 50 }), filial("valor", { quebras_valor: 1000 }), filial("paradas", { quebras_paradas: 20, quebras_valor: 10 }), filial("uma parada", { quebras_paradas: 1 }));
    expect(linhas.map((l) => [l.codigo, l.status])).toEqual([["paradas", "critica"], ["valor", "critica"], ["uma parada", "atencao"], ["aso", "atencao"], ["em dia", "em_dia"]]);
  });

  it("o assistente conta a mesma regra da tela", async () => {
    usar({ rpc: { dashboard_filiais: () => [filial("T01", { conc_abertas: 10, conc_vencidas: 6 })] } });
    const f = ferramentasDe(sessao()).find((x) => x.nome === "situacao_filiais")!;
    expect(f.descricao).not.toMatch(/vencid/i);
    const texto = await f.rodar({});
    expect(texto).not.toMatch(/vencid/i);
    expect(JSON.parse(texto)[0]).toMatchObject({ situacao: "Em dia", pendencias_conciliacao: 4 });
  });
});

describe("chamados resolvidos no mês", () => {
  const chamado = (id: string, aberto: string, resolvido: string | null, extra: Linha = {}): Linha => ({
    id, created_at: aberto, resolved_at: resolvido, status: resolvido ? "resolvido" : "aberto", prioridade: "normal", responsavel: null, primeira_resposta_em: null, ...extra,
  });
  const agora = new Date().toISOString();
  const antes = (dias: number) => instanteBrasil(diasAtras(dias));
  const nota = async (tickets: Linha[], falhar?: Opcoes["falhar"]) => {
    usar({ tabelas: { tickets }, falhar });
    const r = await carregarComparativos(sessao({ papel: "ti", cargo: "ti" }));
    return { nota: r.cartoes.find((c) => c.id === "chamados")?.nota, falhas: r.falhas };
  };

  it("conta pela data em que foi resolvido, não pela data em que foi aberto", async () => {
    const primeiroDia = instanteBrasil(`${mesBrasil()}-01`);
    const vespera = new Date(Date.parse(primeiroDia) - 1000).toISOString();
    expect((await nota([chamado("velho", antes(120), agora), chamado("dia 1", antes(120), primeiroDia), chamado("mês passado", antes(120), vespera), chamado("aberto", antes(0), null)])).nota).toBe("2 resolvido(s) no mês");
  });

  it("passa de mil resolvidos", async () => {
    expect((await nota(Array.from({ length: 1200 }, (_, i) => chamado(`c${i}`, antes(120), agora)))).nota).toBe("1200 resolvido(s) no mês");
  });

  it("se a contagem falhar, o cartão sai e o painel diz qual faltou", async () => {
    const r = await nota([chamado("a", agora, agora)], (c) => (c.tabela === "tickets" && c.contagem ? "canceling statement due to statement timeout" : undefined));
    expect(r).toEqual({ nota: undefined, falhas: ["chamados"] });
  });
});
