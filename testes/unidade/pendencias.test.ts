import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import { montarCentral, textoAreasComFalha, textoFalhas, type AreaPendencia, type Pendencia } from "@/lib/pendencias/central";
import { REGRAS } from "@/lib/conferencia/regras";
import { SITUACAO_ASO } from "@/lib/rh/aso";
import { diasAtras, hojeBrasil, somarDias } from "@/lib/validacao/datas";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
const { carregarPendencias, modulosMonitorados } = await import("@/lib/data/pendencias");
const { carregarAso, lerFiltrosAso } = await import("@/lib/data/aso");
const { lerFiltrosChamados, listarChamados } = await import("@/lib/data/chamados");

const item = (area: AreaPendencia, extra: Partial<Pendencia> = {}): Pendencia => ({ id: area, severidade: "alto", area, titulo: area, quantidade: 1, href: "/", ...extra });

describe("estado da central", () => {
  const modulos = [
    { area: "Caixa" as const, href: "/caixa" },
    { area: "RH" as const, href: "/rh/aso" },
  ];
  const estados = (c: ReturnType<typeof montarCentral>) => Object.fromEntries(c.modulos.map((m) => [m.area, m.estado]));

  it("tudo verificado e nada pendente: em dia", () => {
    const c = montarCentral({ itens: [], falhas: [], modulos, verificadas: 5 });
    expect(c.estado).toBe("sem_pendencias");
    expect(estados(c)).toEqual({ Caixa: "em_dia", RH: "em_dia" });
  });
  it("módulo com verificação que falhou nunca fica em dia", () => {
    const c = montarCentral({ itens: [], falhas: [{ area: "RH", verificacao: "situação dos ASOs" }], modulos, verificadas: 4 });
    expect(c.estado).toBe("parcial");
    expect(estados(c)).toEqual({ Caixa: "em_dia", RH: "nao_verificado" });
  });
  it("módulo com pendência e com falha continua com pendência, e a central avisa que está incompleta", () => {
    const c = montarCentral({ itens: [item("RH")], falhas: [{ area: "RH", verificacao: "documentos a assinar" }], modulos, verificadas: 4 });
    expect(c.estado).toBe("parcial");
    expect(c.modulos.find((m) => m.area === "RH")).toMatchObject({ estado: "com_pendencias", falhas: ["documentos a assinar"] });
  });
  it("nenhuma verificação deu certo: erro", () => {
    expect(montarCentral({ itens: [], falhas: [{ area: "Caixa", verificacao: "x" }], modulos, verificadas: 0 }).estado).toBe("erro");
  });
  it("ordena por gravidade, depois o que é da pessoa, depois quantidade", () => {
    const c = montarCentral({ itens: [item("Caixa", { id: "a", quantidade: 9 }), item("RH", { id: "b", severidade: "critico" }), item("Caixa", { id: "c", minha: true })], falhas: [], modulos, verificadas: 1 });
    expect(c.itens.map((p) => p.id)).toEqual(["b", "c", "a"]);
  });
  it("os textos juntam as falhas por módulo", () => {
    const falhas = [{ area: "Caixa" as const, verificacao: "quebras" }, { area: "Ponto" as const, verificacao: "ajustes" }, { area: "Caixa" as const, verificacao: "sangrias" }];
    expect(textoAreasComFalha(falhas)).toBe("Caixa e Ponto");
    expect(textoFalhas(falhas)).toBe("Caixa (quebras, sangrias) e Ponto (ajustes)");
  });
});

const sessao = (extra: Partial<Sessao> = {}): Sessao => ({
  id: "00000000-0000-4000-8000-000000000001", email: "pessoa@exemplo.test", nome: "Pessoa Fictícia", papel: "admin", cargo: "admin", adminSistema: true,
  equipeManutencao: false, branchId: null, regional: null, telasExtras: [], bloqueios: [], ...extra,
});
const hoje = hojeBrasil();
/** Banco em que nada está pendente: a coleta de ontem existe e o resto está vazio. */
const emDia = (): NonNullable<Opcoes["tabelas"]> => ({
  caixa_coletas: [{ dia: diasAtras(1), status: "ok" }],
  conferencia_dados: [{ conferida_em: new Date().toISOString(), itens: Object.keys(REGRAS).map((chave) => ({ chave, quantidade: 0, exemplos: [] })) }],
});
const usar = (o: Opcoes = {}) => {
  banco.atual = supabaseFalso({ rpc: { televendas_sangrias_abertas: () => 0, ponto_filiais_a_fechar: () => [] }, ...o, tabelas: { ...emDia(), ...o.tabelas } });
};

describe("carregarPendencias", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    usar();
  });

  it("banco respondendo e nada pendente: todos os módulos em dia", async () => {
    const c = await carregarPendencias(sessao());
    expect(c.falhas).toEqual([]);
    expect(c.itens).toEqual([]);
    expect(c.estado).toBe("sem_pendencias");
    expect(c.modulos.length).toBe(modulosMonitorados(sessao()).length);
    expect(c.modulos.every((m) => m.estado === "em_dia")).toBe(true);
  });

  it("banco fora do ar: erro, nenhum módulo em dia e nenhuma pendência inventada", async () => {
    usar({ falhar: () => "canceling statement due to statement timeout" });
    const c = await carregarPendencias(sessao());
    expect(c.estado).toBe("erro");
    expect(c.itens).toEqual([]);
    expect(c.modulos.map((m) => m.estado)).toEqual(c.modulos.map(() => "nao_verificado"));
  });

  it("contagem que volta sem número e sem erro também é falha", async () => {
    usar({ semNumero: () => true });
    const c = await carregarPendencias(sessao());
    expect(c.modulos.filter((m) => m.estado === "em_dia").map((m) => m.area)).toEqual(["DRE", "Integrações", "Conferência"]); // estes leem linhas, não contam
    expect(c.itens).toEqual([]);
  });

  // cada tabela que a central consulta, derrubada sozinha: o módulo dela não pode aparecer em dia, e os outros não são afetados
  it.each<[string, AreaPendencia]>([
    ["caixa_diferencas", "Caixa"], ["caixa_coletas", "Caixa"], ["caixa_sangrias", "Caixa"], ["venda_comprovantes", "Caixa"], ["rpc:televendas_sangrias_abertas", "Caixa"],
    ["conc_pendencias", "DDA x Trier"], ["folha_observacoes", "Folha"], ["employee_aso", "RH"], ["employees", "RH"], ["employee_documents", "RH"], ["tickets", "Chamados"],
    ["sistema_config", "DRE"], ["dre_contabil_importacoes", "DRE"], ["ponto_ajustes", "Ponto"], ["profiles", "Ponto"], ["ponto_justificativas", "Ponto"], ["rpc:ponto_filiais_a_fechar", "Ponto"],
    ["coord_checklists", "Coordenação"], ["acesso_solicitacoes", "Acessos"], ["filial_documentos", "Alvarás"], ["integracao_incidentes", "Integrações"], ["conferencia_dados", "Conferência"],
  ])("sem conseguir ler %s, %s fica 'não verificado'", async (tabela, area) => {
    usar({ falhar: (c) => (c.tabela === tabela ? "permission denied" : undefined) });
    const c = await carregarPendencias(sessao());
    expect(c.estado).toBe("parcial");
    expect(c.falhas.length).toBeGreaterThan(0);
    expect(new Set(c.falhas.map((f) => f.area))).toEqual(new Set([area]));
    expect(c.modulos.find((m) => m.area === area)?.estado).toBe("nao_verificado");
    expect(c.modulos.filter((m) => m.area !== area).every((m) => m.estado === "em_dia")).toBe(true);
  });

  it("conferência que nunca rodou ou ficou pela metade não aparece 'em dia'; o que é grave vira aviso", async () => {
    const retrato = (itens: object[]) => ({ tabelas: { conferencia_dados: [{ conferida_em: new Date().toISOString(), itens }] } });
    const zerado = Object.keys(REGRAS).map((chave) => ({ chave, quantidade: 0, exemplos: [] }));
    const estado = async () => (await carregarPendencias(sessao())).modulos.find((m) => m.area === "Conferência")?.estado;
    usar({ tabelas: { conferencia_dados: [] } });
    expect(await estado()).toBe("nao_verificado");
    usar(retrato(zerado.slice(1)));
    expect(await estado()).toBe("nao_verificado");
    usar(retrato(zerado.map((i) => (["login_de_desligado", "filial_sem_meta"].includes(i.chave) ? { ...i, quantidade: 2 } : i))));
    expect((await carregarPendencias(sessao())).itens.map((p) => [p.id, p.quantidade])).toEqual([["conferencia-login_de_desligado", 2]]);
  });

  it("não acusa 'caixas de ontem não buscados' quando a consulta da coleta falhou", async () => {
    usar({ falhar: (c) => (c.tabela === "caixa_coletas" ? "timeout" : undefined) });
    expect((await carregarPendencias(sessao())).itens.find((p) => p.id === "caixa-ontem")).toBeUndefined();
    usar({ tabelas: { caixa_coletas: [] } });
    expect((await carregarPendencias(sessao())).itens.find((p) => p.id === "caixa-ontem")).toBeDefined();
  });

  it("funcionário sem ASO tira o RH do 'em dia', e o número é o da lista que o link abre", async () => {
    const pessoas = Array.from({ length: 3 }, (_, i) => ({ id: String(i), nome: `Pessoa ${i}`, status: "ativo", branch_id: null, branches: null }));
    const exame = { id: "a", employee_id: "0", tipo: "periodico", data_realizacao: null, data_validade: somarDias(hoje, -1), created_at: "2026-01-01T00:00:00Z", ativo: true, employees: { status: "ativo" } };
    usar({ tabelas: { employees: pessoas, employee_aso: [exame] } });
    const c = await carregarPendencias(sessao());
    expect(c.modulos.find((m) => m.area === "RH")?.estado).toBe("com_pendencias");
    for (const [id, situacao] of [["aso-vencidos", "vencido"], ["aso-sem-registro", "sem_aso"]] as const) {
      const p = c.itens.find((x) => x.id === id)!;
      expect(p.href).toContain(SITUACAO_ASO[situacao].filtro);
      const lista = await carregarAso(lerFiltrosAso(Object.fromEntries(new URL(p.href, "https://x").searchParams)));
      expect(lista.total).toBe(p.quantidade);
    }
  });

  it("os itens de chamados abrem uma lista do mesmo tamanho", async () => {
    const s = sessao();
    const base = { categoria: "ti", tipo: "outros", titulo: "x", branch_id: null, solicitante: "outra", primeira_resposta_em: null, resolved_at: null, responsavel: null };
    const ha = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    usar({
      tabelas: {
        tickets: [
          { ...base, id: "1", numero: 1, status: "aberto", prioridade: "critica", created_at: ha(5) },
          { ...base, id: "2", numero: 2, status: "em_analise", prioridade: "normal", created_at: ha(1) },
          { ...base, id: "3", numero: 3, status: "aguardando_usuario", prioridade: "baixa", created_at: ha(1), solicitante: s.id, responsavel: "x" },
          { ...base, id: "4", numero: 4, status: "em_atendimento", prioridade: "alta", created_at: ha(1), responsavel: s.id },
          { ...base, id: "5", numero: 5, status: "resolvido", prioridade: "critica", created_at: ha(90), resolved_at: ha(1) },
          { ...base, id: "6", numero: 6, status: "cancelado", prioridade: "critica", created_at: ha(90) },
        ].map((t) => ({ ...t, prazo_desde: t.created_at })),
      },
    });
    const itens = (await carregarPendencias(s)).itens.filter((p) => p.area === "Chamados");
    expect(itens.length).toBeGreaterThanOrEqual(5);
    for (const p of itens) {
      const lista = await listarChamados(lerFiltrosChamados(Object.fromEntries(new URL(p.href, "https://x").searchParams)), s.id);
      expect(lista.total, p.id).toBe(p.quantidade);
    }
  });
});

describe("computadores com leitor de digital", () => {
  const leitor = (extra: Record<string, unknown>) => ({ id: crypto.randomUUID(), branch_id: "b", nome: null, ativo: true, ativado_em: "2026-12-01T12:00:00Z", codigo_expira: null, ultimo_uso: null, ...extra });
  const itens = async (leitores: unknown[], quem: Partial<Sessao> = {}) => {
    usar({ rpc: { televendas_sangrias_abertas: () => 0, ponto_filiais_a_fechar: () => [], ponto_leitores_lista: () => leitores } });
    return (await carregarPendencias(sessao(quem))).itens.filter((i) => i.id === "ponto-leitores").map((i) => [i.quantidade, i.href]);
  };

  it("o administrador vê os ativos que ninguém conferiu", async () => {
    expect(await itens([leitor({ conferido_em: null }), leitor({ conferido_em: null, ativo: false }), leitor({ conferido_em: "2026-12-02T12:00:00Z" })])).toEqual([[1, "/ponto/relogio#leitores"]]);
  });
  it("sem a coluna no banco (antes da migração) nada aparece", async () => {
    expect(await itens([leitor({})])).toEqual([]);
  });
  it("outros papéis não recebem essa pendência", async () => {
    expect(await itens([leitor({ conferido_em: null })], { papel: "rh", cargo: "rh" })).toEqual([]);
  });
});
