import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessao } from "@/lib/auth/session";
import type { AppRole } from "@/lib/roles";
import { supabaseFalso, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`foi para ${para}`);
  },
}));

const { GET } = await import("@/app/api/perguntas/[id]/route");
const { buscarTudo } = await import("@/lib/data/busca-global");
const { ferramentasDe } = await import("@/lib/ia/ferramentas");
const { perguntasDaPessoa } = await import("@/lib/perguntas/catalogo");

const EU = "00000000-0000-4000-8000-000000000001";
type Pessoa = { papel: AppRole; bloqueios?: string[]; extras?: string[] };
/** Banco com a pessoa logada, uma loja e dois funcionários. */
const entrar = ({ papel, bloqueios = [], extras = [] }: Pessoa, o: Opcoes = {}) => {
  const falso = supabaseFalso({
    ...o,
    tabelas: {
      profiles: [{ id: EU, nome: "Pessoa de teste", papel, branch_id: null, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: bloqueios }],
      acesso_telas: extras.map((rota) => ({ user_id: EU, rota })),
      branches: [{ id: "loja-1", codigo: "T01", nome: "Loja de teste", ativo: true }],
      vendas_vendedor_vinculo: [],
      employees: [
        { id: "f1", branch_id: "loja-1", status: "ativo" },
        { id: "f2", branch_id: "loja-1", status: "ferias" },
      ],
      ...o.tabelas,
    },
  });
  estado.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => {} } };
};
const sessao = (p: Pessoa): Sessao => ({
  id: EU, email: "pessoa@teste.local", nome: "Pessoa de teste", papel: p.papel, cargo: p.papel, adminSistema: false, equipeManutencao: false, branchId: null, regional: null,
  telasExtras: p.extras ?? [], bloqueios: p.bloqueios ?? [],
});
const baixar = (id: string) => GET(new Request(`https://teste.local/api/perguntas/${id}`), { params: Promise.resolve({ id }) });
const ids = (p: Pessoa) => perguntasDaPessoa(sessao(p)).map((x) => x.id);

describe("planilha das perguntas prontas", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it("quem abre a tela baixa a resposta", async () => {
    entrar({ papel: "rh" });
    const r = await baixar("funcionarios-por-loja");
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("T01");
  });

  it.each<[string, Pessoa]>([
    ["administrador com a Diretoria bloqueada", { papel: "admin", bloqueios: ["Diretoria Estratégica"] }],
    ["RH com a Diretoria bloqueada", { papel: "rh", bloqueios: ["Diretoria Estratégica"] }],
    ["diretor de compras sem a tela de Perguntas", { papel: "diretor_compras", extras: ["/rh/funcionarios"] }],
  ])("%s não baixa", async (_, pessoa) => {
    entrar(pessoa);
    const r = await baixar("funcionarios-por-loja");
    expect(r.status).toBe(403);
    expect(await r.text()).not.toContain("T01");
  });

  it.each<[string, Pessoa]>([
    ["papel que não abre a tela da área", { papel: "contador" }],
    ["área bloqueada", { papel: "admin", bloqueios: ["RH"] }],
  ])("%s: a pergunta não existe para a pessoa", async (_, pessoa) => {
    entrar(pessoa);
    expect((await baixar("funcionarios-por-loja")).status).toBe(404);
  });
});

it("se o banco não responder, a planilha não sai pela metade", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  entrar({ papel: "rh" }, { falhar: (c) => (c.tabela === "employees" ? "canceling statement due to statement timeout" : undefined) });
  const r = await baixar("funcionarios-por-loja");
  expect(r.status).toBe(500);
  expect(await r.text()).toBe("Não consegui montar a planilha agora. Volte e tente de novo.");
});

describe("tela liberada para a pessoa", () => {
  const comprador = (...extras: string[]): Pessoa => ({ papel: "diretor_compras", extras });

  it("conta nas perguntas da área", () => {
    expect(ids(comprador("/rh/funcionarios"))).toEqual(["funcionarios-por-loja", "movimentacao-do-mes"]);
    expect(ids(comprador())).toEqual([]);
    // as que são só de alguns papéis continuam só deles
    expect(ids(comprador("/caixa"))).toEqual(["quebras-sem-justificativa"]);
    expect(ids({ papel: "contador", extras: ["/ti/ativos"] })).toContain("equipamentos-atencao");
  });

  it("não vence o módulo bloqueado", () => {
    expect(ids({ ...comprador("/rh/funcionarios"), bloqueios: ["RH"] })).toEqual([]);
  });

  it("vale na planilha", async () => {
    entrar(comprador("/perguntas", "/rh/funcionarios"));
    expect((await baixar("funcionarios-por-loja")).status).toBe(200);
  });

  it("vale nos relatórios prontos do assistente", () => {
    const relatorio = ferramentasDe(sessao(comprador("/assistente", "/rh/funcionarios"))).find((f) => f.nome === "relatorio_pronto");
    expect(relatorio?.descricao).toContain("funcionarios-por-loja");
    expect(relatorio?.descricao).not.toContain("aso-pendente");
  });

  it("leva ao caixa certo na busca", async () => {
    const caixa = { tipo: "caixa", id: "c1", titulo: "Caixa 123", detalhe: "T01", extra: "quebra", situacao: "pendente", valor: 10, data: "2026-12-01" };
    const links = async (p: Pessoa) => {
      entrar(p, { rpc: { busca_global: () => [caixa] } });
      return (await buscarTudo(sessao(p), "123")).grupos.flatMap((g) => g.itens.map((i) => i.href));
    };
    expect(await links(comprador("/financeiro/diferenca-caixa"))).toEqual(["/financeiro/diferenca-caixa/c1"]);
    expect(await links(comprador("/caixa"))).toEqual(["/caixa"]);
    // administrador com o Financeiro bloqueado cai na tela que ele abre
    expect(await links({ papel: "admin", bloqueios: ["Financeiro"] })).toEqual(["/caixa"]);
    expect(await links({ papel: "financeiro" })).toEqual(["/financeiro/diferenca-caixa/c1"]);
    expect(await links(comprador("/rh/funcionarios"))).toEqual([]);
  });
});
