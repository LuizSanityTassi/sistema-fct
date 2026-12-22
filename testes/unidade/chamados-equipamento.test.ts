import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Linha } from "../apoio/supabase-falso";
import { bancoDe, campos, LOJA, OUTRA_LOJA, rodar, type Banco, type Pessoa } from "./chamados-apoio";

const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { abrirChamado, equipamentosDaUnidade } from "@/app/(app)/chamados/actions";
import { chamadosDoAtivo, equipamentoDoChamado, equipamentosDaFilial, equipamentosDoFuncionario } from "@/lib/data/ti";

const PC = "00000000-0000-4000-8000-0000000000b1";
const DA_OUTRA = "00000000-0000-4000-8000-0000000000b2";
const BAIXADO = "00000000-0000-4000-8000-0000000000b3";
const ANA = "00000000-0000-4000-8000-0000000000f1";
const PEDIDO = "00000000-0000-4000-8000-0000000000e1";

const equipamento = (p: Linha = {}): Linha => ({ id: PC, branch_id: LOJA, unidade_codigo: "F001", unidade_nome: "Centro", tipo: "computador", descricao: "Desktop i5", patrimonio: "TI-F001-PC-001", numero_serie: "S1", status: "em_uso", garantia_ate: null, responsavel_employee_id: ANA, ...p });
const INVENTARIO = [equipamento(), equipamento({ id: DA_OUTRA, branch_id: OUTRA_LOJA, unidade_codigo: "F002" }), equipamento({ id: BAIXADO, status: "baixado" })];
/** A função do banco (0290), que só devolve o que a pessoa pode ver. */
const resumo = (visiveis = INVENTARIO) => (a: Linha) => visiveis.filter((e) => (!a.p_filial || e.branch_id === a.p_filial) && (!a.p_id || e.id === a.p_id) && (!a.p_funcionario || e.responsavel_employee_id === a.p_funcionario)).map((e) => ({ ...e }));

function entrar(eu: Pessoa = {}, o: Banco = {}) {
  const banco = bancoDe({ papel: "gerente", ...eu }, { ...o, rpc: { equipamentos_resumo: resumo(), ...o.rpc } });
  estado.banco = banco;
  return banco;
}
/** O banco antes da 0290: sem a função e sem a coluna; a loja lê a tabela. */
function entrarAntesDaMigracao(o: Banco = {}) {
  estado.banco = bancoDe({ papel: "gerente" }, { semColunas: ["asset_id"], ...o, tabelas: { it_assets: INVENTARIO.map(({ unidade_codigo, unidade_nome, ...a }) => ({ ...a, ativo: true, unidade: { codigo: unidade_codigo, nome: unidade_nome } })), ...o.tabelas } });
}
const ABERTURA = { titulo: "Tela piscando", tipo: "informatica", branch_id: LOJA, pedido: PEDIDO };
const abrir = (c: Record<string, string>) => rodar(() => abrirChamado({}, campos({ ...ABERTURA, ...c })));

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("equipamento na abertura do chamado", () => {
  it("o chamado grava o equipamento escolhido", async () => {
    const banco = entrar();
    expect(await abrir({ equipamento: PC })).toEqual({ foi: `/chamados/${PEDIDO}?aberto=1` });
    expect(banco.gravacoes.find((g) => g.tabela === "tickets")?.valores[0]).toMatchObject({ asset_id: PC, branch_id: LOJA });
  });

  it("sem equipamento, o chamado abre como sempre, mesmo no banco que ainda não tem a coluna", async () => {
    const banco = entrar();
    expect(await abrir({ equipamento: "" })).toEqual({ foi: `/chamados/${PEDIDO}?aberto=1` });
    expect(banco.gravacoes.find((g) => g.tabela === "tickets")?.valores[0]).not.toHaveProperty("asset_id");
  });

  it.each([
    ["de outra unidade", { equipamento: DA_OUTRA }],
    ["que a pessoa não vê ou que não existe", { equipamento: "00000000-0000-4000-8000-0000000000bf" }],
  ])("equipamento %s: o campo explica e nada é gravado", async (_, c) => {
    const banco = entrar();
    expect(await abrir(c)).toMatchObject({ erros: { equipamento: expect.stringContaining("não é da unidade escolhida") } });
    expect(banco.gravacoes).toEqual([]);
  });

  it("não deu para conferir o equipamento: diz o que fazer e não abre sem ele em silêncio", async () => {
    const banco = entrar({}, { falhar: (c) => (c.tabela === "rpc:equipamentos_resumo" ? "timeout" : undefined) });
    expect((await abrir({ equipamento: PC }))).toMatchObject({ erro: expect.stringContaining("deixe o campo em branco") });
    expect(banco.gravacoes).toEqual([]);
  });

  it("chamado do RH não leva equipamento", async () => {
    const banco = entrar();
    await abrir({ tipo: "ferias", equipamento: PC });
    expect(banco.gravacoes.find((g) => g.tabela === "tickets")?.valores[0]).not.toHaveProperty("asset_id");
  });

  it("a lista do formulário traz os equipamentos da unidade, sem os baixados e só com o que a tela mostra", async () => {
    entrar();
    expect(await equipamentosDaUnidade(LOJA)).toEqual([{ id: PC, branch_id: LOJA, tipo: "computador", descricao: "Desktop i5", patrimonio: "TI-F001-PC-001" }]);
    // antes da migração não há o que escolher, e falha é diferente de lista vazia
    entrarAntesDaMigracao();
    expect(await equipamentosDaUnidade(LOJA)).toEqual([]);
    entrar({}, { falhar: (c) => (c.tabela === "rpc:equipamentos_resumo" ? "timeout" : undefined) });
    expect(await equipamentosDaUnidade(LOJA)).toBeNull();
    entrar({ modulos_bloqueados: ["Operações"] });
    expect(await equipamentosDaUnidade(LOJA)).toBeNull();
  });
});

describe("equipamento e chamado nas fichas", () => {
  it("a ficha do chamado diz qual é o equipamento; sem a migração, não diz nada", async () => {
    entrar({}, { rpc: { chamado_equipamento: () => [{ id: PC, tipo: "computador", descricao: "Desktop i5", patrimonio: null, status: "em_uso", garantia_ate: null }] } });
    expect(await equipamentoDoChamado(PEDIDO)).toMatchObject({ id: PC });
    entrar({}, { rpc: { chamado_equipamento: () => [] } });
    expect(await equipamentoDoChamado(PEDIDO)).toBeNull();
    entrarAntesDaMigracao();
    expect(await equipamentoDoChamado(PEDIDO)).toBeNull();
    entrar({}, { rpc: { chamado_equipamento: () => [] }, falhar: (c) => (c.tabela === "rpc:chamado_equipamento" ? "timeout" : undefined) });
    await expect(equipamentoDoChamado(PEDIDO)).rejects.toThrow("timeout");
  });

  it("a ficha do equipamento lista os chamados dele, do mais novo para o mais antigo", async () => {
    const chamado = (id: string, dia: string, asset_id: string | null = PC) => ({ id, numero: Number(id), titulo: "Tela", status: "aberto", created_at: `2026-12-${dia}T12:00:00Z`, resolved_at: null, asset_id });
    entrar({ papel: "ti" }, { tabelas: { tickets: [chamado("1", "01"), chamado("2", "05"), chamado("3", "09", DA_OUTRA), chamado("4", "09", null)] } });
    expect((await chamadosDoAtivo(PC))?.map((c) => c.id)).toEqual(["2", "1"]);
    entrarAntesDaMigracao();
    expect(await chamadosDoAtivo(PC)).toBeUndefined();
    entrar({ papel: "ti" }, { falhar: (c) => (c.tabela === "tickets" ? "timeout" : undefined) });
    await expect(chamadosDoAtivo(PC)).rejects.toThrow("timeout");
  });
});

describe("equipamentos nas fichas da filial e do funcionário", () => {
  const esperadoFilial = [
    { id: PC, tipo: "computador", descricao: "Desktop i5", patrimonio: "TI-F001-PC-001", status: "em_uso", responsavel: { nome: "Ana" } },
    { id: BAIXADO, status: "baixado", responsavel: { nome: "Ana" } },
  ];
  const tabelas = { employees: [{ id: ANA, nome: "Ana" }] };

  it("vêm pela função do banco, com o nome só para quem vê funcionários", async () => {
    const banco = entrar({}, { tabelas });
    const lidas: string[] = [];
    const from = banco.from;
    banco.from = (t) => (lidas.push(t), from(t));
    expect(await equipamentosDaFilial(LOJA)).toMatchObject(esperadoFilial);
    expect(await equipamentosDoFuncionario(ANA)).toMatchObject([{ id: PC, numero_serie: "S1", filial: { codigo: "F001" } }, { id: DA_OUTRA, filial: { codigo: "F002" } }, { id: BAIXADO }]);
    expect(lidas).not.toContain("it_assets");
    entrar({ papel: "ti" }, { tabelas: { employees: [] } });
    expect((await equipamentosDaFilial(LOJA))[0].responsavel).toBeNull();
  });

  it("antes da migração, leem a tabela como hoje", async () => {
    entrarAntesDaMigracao({ tabelas });
    expect(await equipamentosDaFilial(LOJA)).toMatchObject(esperadoFilial);
    expect(await equipamentosDoFuncionario(ANA)).toHaveLength(3);
  });

  it("loja com mais de 1.000 equipamentos vem inteira, e falha não vira lista vazia", async () => {
    entrar({}, { rpc: { equipamentos_resumo: resumo(Array.from({ length: 1001 }, (_, i) => equipamento({ id: `i${String(i).padStart(5, "0")}` }))) } });
    expect(await equipamentosDaFilial(LOJA)).toHaveLength(1001);
    entrar({}, { falhar: (c) => (c.tabela === "rpc:equipamentos_resumo" ? "timeout" : undefined) });
    await expect(equipamentosDaFilial(LOJA)).rejects.toThrow("timeout");
  });
});
