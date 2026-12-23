// O número de cada aviso da Central é o tamanho da lista que ele abre: conta os registros do aviso, abre o endereço dele com o
// leitor de filtros da própria tela e compara.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import { comDatasGuardadas, cookieDasDatas } from "@/lib/conciliacao/datas-filtro";
import { janelaAVencer, linkPendencias } from "@/lib/conciliacao/pendencias-link";
import { diasAtras, somarDias } from "@/lib/validacao/datas";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const EU = "00000000-0000-4000-8000-000000000001";
const OUTRO = "00000000-0000-4000-8000-000000000002";
const MEU_CADASTRO = "00000000-0000-4000-8000-0000000000e1";
const banco = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => banco.atual }));
const { carregarPendencias } = await import("@/lib/data/pendencias");
const { lerFiltrosPendencias, listarPendencias } = await import("@/lib/data/conciliacao");
const { lerFiltrosCaixa, listarCaixas, minhasQuebras, quebrasVisiveis } = await import("@/lib/data/diferenca-caixa");
const { lerFiltrosSangrias, listarSangrias } = await import("@/lib/data/sangrias");
const { lerFiltrosComprovantes, listarComprovantes } = await import("@/lib/data/comprovantes");
const { lerFiltrosChecklist, listarChecklists } = await import("@/lib/data/coordenacao");
const { recusadoHaPouco } = await import("@/lib/data/ponto");

const sessao = (extra: Partial<Sessao> = {}): Sessao => ({
  id: EU, email: "pessoa@exemplo.test", nome: "Pessoa Fictícia", papel: "admin", cargo: "admin", adminSistema: true, equipeManutencao: false, branchId: null, regional: null, telasExtras: [], bloqueios: [], ...extra,
});
const usar = (o: Opcoes = {}) => {
  banco.atual = supabaseFalso({ ...o, rpc: { televendas_sangrias_abertas: () => 0, ponto_filiais_a_fechar: () => [], ...o.rpc }, tabelas: { caixa_coletas: [{ dia: diasAtras(1), status: "ok" }], ...o.tabelas } });
};
const parametros = (href: string) => Object.fromEntries(new URL(href, "https://x").searchParams);
const aviso = async (id: string, s = sessao()) => {
  const p = (await carregarPendencias(s)).itens.find((x) => x.id === id);
  if (!p) throw new Error(`a Central não trouxe o aviso ${id}`);
  return { n: p.quantidade, href: p.href, sp: parametros(p.href) };
};

// 22h30 de 22/12 em São Paulo já é 23/12 em UTC: a janela tem de seguir o dia daqui
const HOJE = "2026-12-22";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${HOJE}T22:30:00-03:00`) });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => void vi.useRealTimers());

describe("DDA x Trier", () => {
  const pend = (chave: string, venceEm: number, extra: Linha = {}) => ({ chave, problema: "SO_DDA", filial: 1, beneficiario: "FORNECEDOR FICTÍCIO", valor: 10, vencimento: somarDias(HOJE, venceEm), status: "pendente", responsavel: null, criado_em: "2026-12-01T12:00:00Z", ...extra });
  const tabelas = {
    conc_pendencias: [
      pend("ontem", -1), pend("hoje", 0), pend("amanha", 1, { status: "em_analise", responsavel: EU }), pend("tres", 3), pend("quatro", 4), pend("longe", 40, { responsavel: EU }),
      pend("resolvida", 1, { status: "resolvido" }), pend("ignorada", 2, { status: "ignorado" }),
    ],
  };
  const lista = (sp: Record<string, string>) => listarPendencias(lerFiltrosPendencias(sp), EU).then((r) => r.lista.map((p) => p.chave).sort());

  it("a janela vai de hoje até daqui a 3 dias, no dia de São Paulo", () => {
    expect(janelaAVencer()).toEqual({ de: "2026-12-22", ate: "2026-12-25" });
    expect(janelaAVencer(new Date("2026-12-30T12:00:00-03:00"))).toEqual({ de: "2026-12-30", ate: "2027-01-02" });
  });
  it("'vencem em até 3 dias' abre só essas, e não todas as abertas", async () => {
    usar({ tabelas });
    const a = await aviso("conc-a-vencer");
    expect(a.n).toBe(3);
    expect(await lista(a.sp)).toEqual(["amanha", "hoje", "tres"]);
    expect(await lista({})).toHaveLength(5);
  });
  it("as atribuídas a mim e o total em aberto também abrem o mesmo tanto", async () => {
    usar({ tabelas });
    const minhas = await aviso("conc-minhas");
    expect(await lista(minhas.sp)).toHaveLength(minhas.n);
    usar({ tabelas: { conc_pendencias: [pend("a", 10), pend("b", 20)] } });
    const total = await aviso("conc-abertas");
    expect([total.n, (await lista(total.sp)).length]).toEqual([2, 2]);
  });
  it("as datas guardadas no navegador não encolhem a lista aberta por um número", () => {
    const guardado = cookieDasDatas("2026-12-01", "2026-12-10").split("=")[1].split(";")[0];
    expect(comDatasGuardadas({}, guardado)).toEqual({ venc_de: "2026-12-01", venc_ate: "2026-12-10" });
    for (const href of [linkPendencias(), linkPendencias({ prioridade: 3 }), linkPendencias({ filial: 7, ordem: "vencimento" })]) {
      expect(lerFiltrosPendencias(comDatasGuardadas(parametros(href), guardado))).toMatchObject({ vencDe: undefined, vencAte: undefined });
    }
  });
});

describe("caixa", () => {
  const quebra = (id: string, extra: Linha = {}) => ({ id, dia: diasAtras(3), classe: "quebra", andamento: "pendente", employee_id: "f", gestor_id: "g", numero_caixa: 1, branch_id: "b", coletado_em: new Date(Date.now() - 2 * 86_400_000).toISOString(), valor_quebra: 5, ...extra });
  const velha = () => new Date(Date.now() - 6 * 86_400_000).toISOString();
  const abre = async (sp: Record<string, string>) => (await listarCaixas(lerFiltrosCaixa(sp))).total;

  it.each([
    ["caixa-decidir", 1], ["caixa-atrasadas", 2], ["caixa-sem-funcionario", 1], ["caixa-sem-gestor", 2],
  ])("%s: %i no aviso e na lista", async (id, esperado) => {
    usar({
      tabelas: {
        caixa_diferencas: [
          quebra("nova"), quebra("velha", { coletado_em: velha() }), quebra("primeiro-dia", { dia: "2026-11-05", coletado_em: velha(), gestor_id: null }), quebra("just", { andamento: "justificada", employee_id: null, gestor_id: null }),
          quebra("abonada", { andamento: "abonada", employee_id: null, gestor_id: null, coletado_em: velha() }), quebra("antes", { dia: "2026-11-04", coletado_em: velha(), gestor_id: null }), quebra("tol", { classe: "tolerancia" }),
        ],
      },
    });
    const a = await aviso(id);
    expect(a.n).toBe(esperado);
    expect(await abre(a.sp)).toBe(esperado);
  });
  it("sem nenhuma parada, o aviso é das que aguardam justificativa", async () => {
    usar({ tabelas: { caixa_diferencas: [quebra("a"), quebra("b", { andamento: "justificada" })] } });
    const a = await aviso("caixa-aguardando");
    expect([a.n, await abre(a.sp)]).toEqual([1, 1]);
  });
  it("gerente: só as que ele justifica (dele ou da loja sem gestor), sem as já justificadas", async () => {
    const s = sessao({ papel: "gerente", cargo: "gerente", adminSistema: false });
    usar({ tabelas: { caixa_diferencas: [quebra("minha", { gestor_id: EU }), quebra("sem", { gestor_id: null }), quebra("outro", { gestor_id: OUTRO }), quebra("just", { gestor_id: EU, andamento: "justificada" })] } });
    const a = await aviso("caixa-justificar", s);
    expect(a.sp).toEqual({ ver: "justificar" });
    expect((await minhasQuebras("justificar", s)).map((q) => q.id).sort()).toEqual(["minha", "sem"]);
    expect(a.n).toBe(2);
    expect(await minhasQuebras("abertas", s)).toHaveLength(4);
  });
  it("coordenador: as sem justificativa da regional", async () => {
    const s = sessao({ papel: "coordenador", cargo: "coordenador", adminSistema: false, regional: "R1" });
    usar({ tabelas: { caixa_diferencas: [quebra("a"), quebra("b", { andamento: "justificada" })] } });
    const a = await aviso("caixa-regional", s);
    expect(a.sp).toEqual({ ver: "sem_justificativa" });
    expect([a.n, (await quebrasVisiveis({ abertas: false, semJustificativa: true })).length]).toEqual([1, 1]);
  });
  it("sangria e comprovante parados há mais de 120 dias continuam na lista", async () => {
    usar({
      tabelas: {
        caixa_sangrias: [["n", 1], ["v", 200]].map(([id, d]) => ({ id, situacao: "pendente", data_deposito: diasAtras(Number(d)), valor: 1, criada_em: "2026-01-01T00:00:00Z" })),
        venda_comprovantes: [["n", 1], ["v", 200]].map(([id, d]) => ({ id, situacao: "ativo", conferencia: "pendente", data_compra: diasAtras(Number(d)), valor: 1, criada_em: "2026-01-01T00:00:00Z", filial: {} })),
      },
    });
    const s = await aviso("sangrias-conferir");
    expect([s.n, (await listarSangrias(lerFiltrosSangrias(s.sp))).total]).toEqual([2, 2]);
    const c = await aviso("comprovantes-conferir");
    expect([c.n, (await listarComprovantes(lerFiltrosComprovantes(c.sp))).total]).toEqual([2, 2]);
  });
});

describe("pedidos de ponto e checklists", () => {
  const ha = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

  it("pedido sobre o meu próprio ponto não conta para eu decidir, mesmo lançado por outra pessoa", async () => {
    const pedido = (id: string, solicitado_por: string, employee_id: string) => ({ id, status: "pendente", solicitado_por, employee_id });
    const linhas = [pedido("equipe", OUTRO, "e2"), pedido("meu", EU, "e2"), pedido("sobre-mim", OUTRO, MEU_CADASTRO)];
    usar({ tabelas: { profiles: [{ id: EU, employee_id: MEU_CADASTRO }], ponto_ajustes: linhas, ponto_justificativas: linhas } });
    expect([(await aviso("ponto-ajustes")).n, (await aviso("ponto-justificativas")).n]).toEqual([1, 1]);
  });
  it("recusados: só os que eu pedi e foram recusados há até 7 dias", async () => {
    const r = (id: string, extra: Linha = {}) => ({ id, status: "recusado", solicitado_por: EU, employee_id: "e2", decidido_em: ha(2), ...extra });
    const linhas = [r("a"), r("velho", { decidido_em: ha(8) }), r("outro", { solicitado_por: OUTRO }), r("ok", { status: "aprovado" })];
    usar({ tabelas: { ponto_ajustes: linhas } });
    const a = await aviso("ponto-recusados");
    expect(a.sp).toEqual({ aba: "meus", so: "recusados" });
    expect([a.n, linhas.filter((l) => recusadoHaPouco(l as never, EU)).length]).toEqual([1, 1]);
  });
  it("checklists: os que esperam a minha confirmação e os meus contestados há pouco", async () => {
    const c = (id: string, extra: Linha) => ({ id, branch_id: "b", data: HOJE, criado_em: ha(1), gerente_id: OUTRO, coordenador_id: OUTRO, situacao: "aguardando", respondido_em: null, ...extra });
    usar({
      tabelas: {
        coord_checklists: [
          c("1", { gerente_id: EU }), c("2", {}), c("3", { coordenador_id: EU, situacao: "contestado", respondido_em: ha(1) }), c("4", { coordenador_id: EU, situacao: "contestado", respondido_em: ha(20) }), c("5", { situacao: "contestado", respondido_em: ha(1) }),
        ],
      },
    });
    for (const id of ["checklist-confirmar", "checklist-contestados"]) {
      const a = await aviso(id);
      expect([a.n, (await listarChecklists(lerFiltrosChecklist(a.sp), EU)).total], id).toEqual([1, 1]);
    }
  });
});

describe("integrações com problema", () => {
  const abertos = [
    { integracao: "retorno:teste", nome: "Retorno de teste", area: "financeiro", estado: "dados_desatualizados", motivo: "parado", aberto_em: "2026-12-21T12:00:00Z", normalizado_em: null },
    { integracao: "whatsapp", nome: "WhatsApp", area: "ti", estado: "indisponivel", motivo: "mudo", aberto_em: "2026-12-22T12:00:00Z", normalizado_em: null },
    { integracao: "compras-trier", nome: "Notas", area: "compras", estado: "falha", motivo: "erro", aberto_em: "2026-12-20T12:00:00Z", normalizado_em: "2026-12-20T13:00:00Z" },
  ];
  it("a TI recebe um aviso só, com o número de problemas que a tela lista em aberto", async () => {
    usar({ tabelas: { integracao_incidentes: abertos } });
    const { listarIncidentes } = await import("@/lib/data/saude-integracoes");
    const lista = await listarIncidentes(banco.atual as Parameters<typeof listarIncidentes>[0]);
    const p = (await carregarPendencias(sessao({ papel: "ti", cargo: "ti", adminSistema: false }))).itens.filter((i) => i.area === "Integrações");
    expect(p).toMatchObject([{ quantidade: lista.abertos.length, severidade: "critico", href: "/configuracoes/saude#incidentes" }]);
    expect([lista.abertos.length, lista.encerrados.length]).toEqual([2, 1]);
  });
  it("o Financeiro, que não abre essa tela, vai direto para onde resolve", async () => {
    usar({ tabelas: { integracao_incidentes: abertos.slice(0, 1) } }); // o banco só entrega os da área dele
    const p = (await carregarPendencias(sessao({ papel: "financeiro", cargo: "financeiro", adminSistema: false }))).itens.filter((i) => i.area === "Integrações");
    expect(p).toMatchObject([{ quantidade: 1, href: "/conciliacao/arquivos", detalhe: "parado" }]);
  });
});
