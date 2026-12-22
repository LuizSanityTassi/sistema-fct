import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

// a sessão é a de verdade: o que muda de um teste para o outro é o cadastro da pessoa
const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { alterarStatusAtivo, registrarEventoAtivo, salvarAtivo } from "@/app/(app)/ti/ativos/actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { lerFiltrosAtivos, listarAtivos, resumoAtivos } from "@/lib/data/ti";
import { garantiaDoAtivo, responsavelDoAtivo } from "@/lib/ti/rotulos";
import { hojeBrasil, somarDias } from "@/lib/validacao/datas";

const EU = "00000000-0000-4000-8000-000000000001";
const LOJA = "00000000-0000-4000-8000-00000000000a";
const ATIVO = "00000000-0000-4000-8000-0000000000b1";
const ANA = "00000000-0000-4000-8000-0000000000f1";
const BIA = "00000000-0000-4000-8000-0000000000f2";

const equipamento = (p: Linha = {}): Linha => ({ id: ATIVO, branch_id: LOJA, tipo: "computador", descricao: "Desktop i5", patrimonio: "TI-F001-PC-001", numero_serie: null, status: "em_uso", responsavel_employee_id: ANA, ativo: true, ...p });
function entrar(eu: Linha = {}, o: Opcoes = {}) {
  const falso = supabaseFalso({
    ...o,
    unicos: { it_assets: [["patrimonio"]], ...o.unicos },
    tabelas: {
      profiles: [{ id: EU, nome: "Pessoa de teste", papel: "admin", branch_id: null, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: [], ...eu }],
      branches: [{ id: LOJA, codigo: "F001", nome: "Centro" }],
      it_assets: [equipamento()],
      ...o.tabelas,
    },
  });
  estado.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => ({}) } };
  return falso;
}
const campos = (c: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(c)) fd.set(k, v);
  return fd;
};
const rodar = async (acao: () => Promise<unknown>) => {
  try {
    return (await acao()) as { erro?: string; erros?: Record<string, string>; ok?: string } | undefined;
  } catch (e) {
    return { foi: (e as Error).message.replace("REDIRECT ", "") };
  }
};
const TELA = { branch_id: LOJA, tipo: "computador", descricao: "Desktop i5 com SSD", patrimonio: "TI-F001-PC-001", status: "em_uso" };
const NOVO = { ...TELA, patrimonio: "" };
const SALVO = { foi: `/ti/ativos/${ATIVO}?salvo=1` };
const noInventario = (b: ReturnType<typeof entrar>) => b.gravacoes.filter((g) => g.tabela === "it_assets");

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("quem mexe no inventário", () => {
  const acoes: Record<string, () => Promise<unknown>> = {
    cadastrar: () => salvarAtivo(null, {}, campos(NOVO)),
    editar: () => salvarAtivo(ATIVO, {}, campos(TELA)),
    "mudar a situação": () => alterarStatusAtivo(campos({ id: ATIVO, status: "manutencao" })),
    "registrar no histórico": () => registrarEventoAtivo(ATIVO, {}, campos({ tipo: "manutencao", descricao: "Troca de fonte" })),
  };
  it.each(Object.keys(acoes))("%s: administrador e TI gravam; módulo bloqueado e outro papel, não", async (nome) => {
    for (const papel of ["admin", "ti"]) {
      const banco = entrar({ papel });
      expect(await rodar(acoes[nome]), papel).not.toMatchObject({ erro: expect.anything() });
      expect(banco.gravacoes.length, papel).toBeGreaterThan(0);
    }
    for (const quem of [{ papel: "admin", modulos_bloqueados: ["TI"] }, { papel: "ti", modulos_bloqueados: ["TI"] }, { papel: "gerente" }, { papel: "rh" }, { papel: "manutencao" }]) {
      const banco = entrar(quem);
      expect(await rodar(acoes[nome]), JSON.stringify(quem)).toMatchObject({ erro: SEM_PERMISSAO });
      expect(banco.gravacoes).toEqual([]);
    }
  });
});

describe("responsável do equipamento", () => {
  // o que a tela manda: a escolha e quem era o responsável quando ela abriu
  const editar = async (escolha: string, antes?: string, papel = "admin") => {
    const banco = entrar({ papel });
    expect(await rodar(() => salvarAtivo(ATIVO, {}, campos({ ...TELA, responsavel_employee_id: escolha, ...(antes === undefined ? {} : { responsavel_anterior: antes }) })))).toEqual(SALVO);
    return noInventario(banco)[0].valores[0];
  };

  it.each(["admin", "ti"])("%s edita outro campo: o responsável não muda", async (papel) => {
    const gravado = await editar(ANA, ANA, papel);
    expect(gravado).toMatchObject({ descricao: "Desktop i5 com SSD" });
    expect(gravado).not.toHaveProperty("responsavel_employee_id");
  });

  it("tela aberta antes desta versão, sem o nome na lista: vazio não apaga o responsável", async () => {
    expect(await editar("")).not.toHaveProperty("responsavel_employee_id");
  });

  it("trocar e tirar o responsável de propósito continuam valendo", async () => {
    expect(await editar(BIA, ANA)).toMatchObject({ responsavel_employee_id: BIA });
    expect(await editar("", ANA)).toMatchObject({ responsavel_employee_id: null });
    expect(await editar(BIA)).toMatchObject({ responsavel_employee_id: BIA });
  });

  it("na auditoria, só o que mudou", async () => {
    const banco = entrar();
    await rodar(() => salvarAtivo(ATIVO, {}, campos({ ...TELA, responsavel_employee_id: ANA, responsavel_anterior: ANA })));
    expect(banco.gravacoes.find((g) => g.tabela === "audit_logs")?.valores[0]).toMatchObject({ valor_novo: { descricao: "Desktop i5 com SSD" } });
  });
});

describe("código de patrimônio em branco", () => {
  const cadastrar = () => rodar(() => salvarAtivo(null, {}, campos(NOVO)));

  it("sai com a loja, o tipo e o próximo número", async () => {
    const banco = entrar();
    await cadastrar();
    expect(noInventario(banco)[0].valores[0]).toMatchObject({ patrimonio: "TI-F001-PC-002" });
  });

  it.each(["branches", "it_assets"])("sem conseguir ler %s, para e explica: nunca usa um código inventado", async (tabela) => {
    const banco = entrar({}, { falhar: (c) => (c.tabela === tabela && c.operacao === "ler" ? "timeout" : undefined) });
    const r = await cadastrar();
    expect(r).toMatchObject({ erro: expect.stringContaining("Não consegui gerar o código de patrimônio") });
    expect(JSON.stringify(r)).not.toContain("timeout");
    expect(banco.gravacoes).toEqual([]);
  });

  it("dois cadastros ao mesmo tempo: os dois gravam, com números seguidos", async () => {
    const banco = entrar();
    const respostas = await Promise.all([cadastrar(), cadastrar()]);
    expect(respostas).toEqual([{ foi: expect.stringContaining("salvo=1") }, { foi: expect.stringContaining("salvo=1") }]);
    expect(noInventario(banco).map((g) => g.valores[0].patrimonio)).toEqual(["TI-F001-PC-002", "TI-F001-PC-003"]);
  });

  it("se nenhum código servir, desiste com uma frase que se entende", async () => {
    const banco = entrar({}, { unicos: { it_assets: [["branch_id"]] } });
    expect(await cadastrar()).toMatchObject({ erro: expect.stringContaining("digite o código") });
    expect(banco.gravacoes).toEqual([]);
  });

  it("código digitado que já existe: diz no campo certo, sem inventar outro", async () => {
    const banco = entrar();
    expect(await rodar(() => salvarAtivo(null, {}, campos(TELA)))).toMatchObject({ erros: { patrimonio: expect.stringContaining("Já existe") } });
    expect(banco.gravacoes).toEqual([]);
  });
});

describe("mudar a situação do equipamento", () => {
  const mudar = (o: Opcoes = {}, status = "manutencao") => (entrar({}, o), rodar(() => alterarStatusAtivo(campos({ id: ATIVO, status }))));

  it("diz se deu certo e, se não deu, por quê", async () => {
    expect(await mudar()).toMatchObject({ ok: expect.stringContaining("Em manutenção") });
    expect(await mudar({ falhar: (c) => (c.tabela === "it_assets" && c.operacao === "alterar" ? "timeout" : undefined) })).toMatchObject({ erro: expect.stringContaining("Não foi possível") });
    expect(await mudar({ falhar: (c) => (c.tabela === "it_assets" && c.operacao === "ler" ? "timeout" : undefined) })).toMatchObject({ erro: expect.stringContaining("Não consegui") });
    expect(await mudar({ tabelas: { it_assets: [] } })).toMatchObject({ erro: expect.stringContaining("não encontrado") });
    expect(await mudar({ escondida: () => true })).toMatchObject({ erro: SEM_PERMISSAO });
    expect(await mudar({}, "constructor")).toMatchObject({ erro: expect.any(String) });
  });
});

describe("lista do inventário", () => {
  const hoje = hojeBrasil();
  const linhas = [
    equipamento({ id: "a", patrimonio: "TI-F001-PC-001", garantia_ate: somarDias(hoje, 30) }),
    equipamento({ id: "b", patrimonio: "TI-F001-PC-002", garantia_ate: somarDias(hoje, 90), status: "estoque" }),
    equipamento({ id: "c", patrimonio: "TI-F001-PC-003", garantia_ate: somarDias(hoje, -1) }),
    equipamento({ id: "d", patrimonio: "TI-F001-PC-004", garantia_ate: hoje, status: "manutencao" }),
    equipamento({ id: "e", patrimonio: "TI-F001-PC-005", garantia_ate: somarDias(hoje, 60) }),
    equipamento({ id: "f", patrimonio: "TI-F001-PC-006", garantia_ate: somarDias(hoje, 10), status: "baixado" }),
    equipamento({ id: "g", patrimonio: "TI-F001-IMP-001", tipo: "impressora", garantia_ate: null, descricao: "Impressora 100% nova" }),
  ];
  const abrir = async (endereco: string) => {
    entrar({}, { tabelas: { it_assets: linhas.map((l) => ({ ...l })) } });
    return listarAtivos(lerFiltrosAtivos(Object.fromEntries(new URL(endereco, "http://x").searchParams)));
  };
  const ids = async (endereco: string) => (await abrir(endereco)).itens.map((i) => i.id);

  it("garantia vencendo: de hoje até 60 dias, na ordem de vencimento, sem os baixados", async () => {
    expect(await ids("/ti/ativos?garantia=vencendo")).toEqual(["d", "a", "e"]);
    expect(await ids("/ti/ativos?garantia=constructor")).toHaveLength(6);
  });

  it("os números do painel são o tamanho da lista que cada um abre", async () => {
    entrar({}, { tabelas: { it_assets: linhas.map((l) => ({ ...l })) } });
    const r = await resumoAtivos();
    expect({ emUso: r.porStatus.em_uso, garantia: r.garantiaVencendo, computadores: Object.fromEntries(r.porTipo).computador }).toEqual({
      emUso: (await abrir("/ti/ativos?status=em_uso")).total,
      garantia: (await abrir("/ti/ativos?garantia=vencendo")).total,
      computadores: (await abrir("/ti/ativos?tipo=computador")).total,
    });
  });

  it("com mais de 1.000 equipamentos o painel conta todos", async () => {
    entrar({}, { tabelas: { it_assets: Array.from({ length: 1001 }, (_, i) => equipamento({ id: `i${String(i).padStart(5, "0")}`, patrimonio: null, valor: 10 })) } });
    expect(await resumoAtivos()).toMatchObject({ total: 1001, valorTotal: 10010 });
  });

  it("a busca aceita qualquer texto, inclusive o que o banco leria como comando", async () => {
    const buscar = (q: string) => ids(`/ti/ativos?q=${encodeURIComponent(q)}`);
    expect(await buscar("ti-f001-imp")).toEqual(["g"]);
    expect(await buscar('desktop,"i5"')).toHaveLength(5);
    expect(await buscar("impressora%")).toEqual(["g"]);
    expect(await buscar("x),status.neq.baixado,and(tipo.eq.computador")).toEqual([]);
    expect(await buscar("%_*")).toHaveLength(6); // só sinais: é o mesmo que não buscar
  });

  it("garantia e responsável dizem o que se sabe", () => {
    expect(garantiaDoAtivo(null, "2026-12-22")).toBeNull();
    expect(garantiaDoAtivo("2026-12-21", "2026-12-22")).toEqual({ situacao: "vencida", texto: "vencida em 21/12/2026" });
    expect(garantiaDoAtivo("2027-02-20", "2026-12-22")).toEqual({ situacao: "vencendo", texto: "até 20/02/2027 (faltam 60 dias)" });
    expect(garantiaDoAtivo("2026-12-22", "2026-12-22")).toEqual({ situacao: "vencendo", texto: "até 22/12/2026 (acaba hoje)" });
    expect(garantiaDoAtivo("2027-02-21", "2026-12-22")).toEqual({ situacao: "em_dia", texto: "até 21/02/2027" });
    expect(responsavelDoAtivo({ responsavel_employee_id: ANA, responsavel: { nome: "Ana", cargo: "Gerente" } })).toBe("Ana · Gerente");
    expect(responsavelDoAtivo({ responsavel_employee_id: ANA, responsavel: null })).toContain("só o administrador vê o nome");
    expect(responsavelDoAtivo({ responsavel_employee_id: null, responsavel: null })).toBeNull();
  });
});
