// Gravar no caixa, no fluxo de caixa e nas retiradas pede o mesmo acesso da tela: cargo certo e módulo sem bloqueio.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown, sincronias: 0 }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.banco }));
vi.mock("@/lib/fluxo-caixa/sincronizar-pagar", () => ({
  sincroniaEmAndamento: async () => null,
  rodarSincronia: async () => {
    estado.sincronias++;
    return { situacao: "ok", resumo: "Atualizado.", sincronia: { modo: "proximos", simulado: false, feitos: [], erros: [], faltaram: [] } };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`foi para ${para}`);
  },
}));

import * as caixa from "@/app/(app)/financeiro/caixa/actions";
import * as fluxo from "@/app/(app)/financeiro/fluxo-caixa/actions";
import { salvarConferenciaRetirada } from "@/app/(app)/financeiro/retiradas/actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { ROTA_FLUXO } from "@/lib/data/fluxo-caixa";
import { LUGARES } from "@/lib/fluxo-caixa/classes";
import { LINHAS_EDITAVEIS } from "@/lib/fluxo-caixa/mensal";
import { EMPRESAS_FLUXO } from "@/lib/fluxo-caixa/omie-pivot";

const EU = "00000000-0000-4000-8000-000000000001";
const OUTRA = "00000000-0000-4000-8000-000000000002";
const LOJA = "00000000-0000-4000-8000-0000000000f1";
const NOTA = "00000000-0000-4000-8000-0000000000a1";
const empresa = EMPRESAS_FLUXO[0];
const data = "2027-01-05";

const perfil = { id: EU, nome: "Pessoa de teste", papel: "financeiro", branch_id: null, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: [] as string[] };

function entrar(pessoa: Linha = {}, o: Opcoes = {}) {
  let importacoes = 0;
  const nota = { id: NOTA, empresa, referencia: null, texto: "Recado", importante: false, autor: OUTRA, criado_em: "2026-12-01T12:00:00Z", resolvida_em: null, resolvida_por: null };
  const falso = supabaseFalso({
    rpc: { fin_fluxo_importar_pagar: () => (importacoes++, "importada") },
    ...o,
    tabelas: { profiles: [{ ...perfil, ...pessoa }], acesso_telas: [], branches: [], vendas_vendedor_vinculo: [], fin_fluxo_notas: [nota], ...o.tabelas },
  });
  estado.sincronias = 0;
  estado.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => {} } };
  return { gravou: () => falso.gravacoes.length + importacoes + estado.sincronias, tabela: (nome: string) => falso.gravacoes.filter((g) => g.tabela === nome) };
}
const formulario = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};

type Acao = [nome: string, executar: () => Promise<{ erro?: string }>];
const CAIXA: Acao[] = [
  ["caixa mensal", () => caixa.salvarFluxoMensal(formulario({ grupo: empresa, competencia: "2027-01", linha: "Aluguel", campo: "provisao", valor: "10,00" }))],
  ["caixa diário", () => caixa.salvarFluxoDiario(formulario({ grupo: empresa, data, campo: "conf_valor", valor: "10,00" }))],
  ["inadimplência", () => caixa.salvarInadimplencia(formulario({ tipo: "convenio", ano: "2027", mes: "1", campo: "atrasado", valor: "10,00" }))],
];
const RETIRADAS: Acao[] = [["conferência de retirada", () => salvarConferenciaRetirada({}, formulario({ filial: LOJA, conferido: "on" }))]];
const EDITAR: Acao[] = [
  ["previsão", () => fluxo.salvarPrevisao({ empresa, data, campo: "receber", valor: "10,00" })],
  ["previsão pela célula", () => fluxo.salvarPrevisaoCelula(formulario({ empresa, data, campo: "cartao", valor: "10,00" }))],
  ["previsões coladas", () => fluxo.colarPrevisoes({ empresa, inicio: data, campo: "receber", linhas: ["10,00", "20,00"] })],
  ["motivo do dia", () => fluxo.salvarMotivo({ empresa, data, texto: "Motivo" })],
  ["sincronizar com o Omie", () => fluxo.sincronizarPagarAgora()],
  ["importar o a pagar", () => fluxo.importarPagar({ arquivo: "a.xlsx", titulo: "Relatório", empresas: [{ empresa, linhas: [{ data, grupo: "G", categoria: "C", valor: 10 }] }] })],
  ["lugar da categoria", () => fluxo.salvarLugar({ grupo: "G", categoria: "C", lugar: LUGARES[0].chave })],
  ["quadro mensal", () => fluxo.salvarMensalCelula(formulario({ empresa, mes: "2027-01", linha: LINHAS_EDITAVEIS[0], coluna: "provisao", valor: "10,00" }))],
];
const NOTAS: Acao[] = [
  ["escrever anotação", () => fluxo.criarNota({ empresa, referencia: "", texto: "Recado novo", importante: false })],
  ["resolver anotação", () => fluxo.resolverNota({ id: NOTA, resolvida: true })],
  ["apagar anotação", () => fluxo.apagarNota({ id: NOTA })],
];
const COMPARTILHAR: Acao[] = [
  ["compartilhar a tela", () => fluxo.compartilharFluxo({ userId: OUTRA, podeEditar: true })],
  ["tirar o acesso", () => fluxo.removerAcessoFluxo({ userId: OUTRA })],
];
const TODAS = [...CAIXA, ...RETIRADAS, ...EDITAR, ...NOTAS, ...COMPARTILHAR];
const bloqueado = { modulos_bloqueados: ["Financeiro"] };

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("quem grava no financeiro de caixa", () => {
  it.each(TODAS)("%s: o financeiro grava", async (_, executar) => {
    const banco = entrar();
    expect((await executar()).erro).toBeUndefined();
    expect(banco.gravou()).toBeGreaterThan(0);
  });

  it.each(TODAS)("%s: módulo bloqueado não grava, nem para administrador", async (_, executar) => {
    for (const papel of ["admin", "financeiro"]) {
      const banco = entrar({ papel, ...bloqueado });
      expect(await executar()).toEqual({ erro: SEM_PERMISSAO });
      expect(banco.gravou()).toBe(0);
    }
  });

  it.each(TODAS)("%s: outro cargo não grava", async (_, executar) => {
    const banco = entrar({ papel: "gerente" });
    expect(await executar()).toEqual({ erro: SEM_PERMISSAO });
    expect(banco.gravou()).toBe(0);
  });

  it.each(CAIXA)("%s: o contador vê a tela e não grava", async (_, executar) => {
    const banco = entrar({ papel: "contador" });
    expect(await executar()).toEqual({ erro: SEM_PERMISSAO });
    expect(banco.gravou()).toBe(0);
  });
});

describe("fluxo de caixa compartilhado com quem não é do financeiro", () => {
  const recebeu = (pode_editar: boolean, pessoa: Linha = {}) => entrar({ papel: "gerente", ...pessoa }, { tabelas: { acesso_telas: [{ user_id: EU, rota: ROTA_FLUXO, pode_editar }] } });

  it.each(EDITAR)("%s: só com a marcação “pode editar”", async (_, executar) => {
    const soVer = recebeu(false);
    expect((await executar()).erro).toBe("Você só pode ver o fluxo de caixa.");
    expect(soVer.gravou()).toBe(0);
    const edita = recebeu(true);
    expect((await executar()).erro).toBeUndefined();
    expect(edita.gravou()).toBeGreaterThan(0);
  });

  it("quem vê a tela escreve anotação; com o módulo bloqueado, não", async () => {
    const ve = recebeu(false);
    expect((await NOTAS[0][1]()).erro).toBeUndefined();
    expect(ve.tabela("fin_fluxo_notas")).toHaveLength(1);
    const semModulo = recebeu(true, bloqueado);
    expect(await NOTAS[0][1]()).toEqual({ erro: SEM_PERMISSAO });
    expect(semModulo.gravou()).toBe(0);
  });

  it.each(COMPARTILHAR)("%s: quem recebeu a tela não passa adiante", async (_, executar) => {
    const banco = recebeu(true);
    expect(await executar()).toEqual({ erro: SEM_PERMISSAO });
    expect(banco.gravou()).toBe(0);
  });
});

describe("limpar um valor do caixa quando o banco recusa", () => {
  const LINHAS: [string, string, Linha, () => Promise<{ erro?: string }>][] = [
    ["caixa mensal", "fin_fluxo_mensal", { id: "1", grupo: empresa, competencia: "2027-01", linha: "Aluguel", provisao: 10, realizado: null }, () => caixa.salvarFluxoMensal(formulario({ grupo: empresa, competencia: "2027-01", linha: "Aluguel", campo: "provisao", valor: "" }))],
    ["caixa diário", "fin_fluxo_diario", { id: "1", grupo: empresa, data, campo: "conf_valor", valor: 10, texto: null }, () => caixa.salvarFluxoDiario(formulario({ grupo: empresa, data, campo: "conf_valor", valor: "" }))],
    ["inadimplência", "fin_inadimplencia", { id: "1", tipo: "convenio", ano: 2027, mes: 1, atrasado: 10, recebido: null }, () => caixa.salvarInadimplencia(formulario({ tipo: "convenio", ano: "2027", mes: "1", campo: "atrasado", valor: "" }))],
  ];

  it.each(LINHAS)("%s: apaga a linha vazia", async (_, tabela, linha, limpar) => {
    const banco = entrar({}, { tabelas: { [tabela]: [linha] } });
    expect((await limpar()).erro).toBeUndefined();
    expect(banco.tabela(tabela)).toMatchObject([{ operacao: "excluir", linhas: 1 }]);
  });

  it.each(LINHAS)("%s: falha ao ler ou ao apagar vira mensagem, não “salvo”", async (_, tabela, linha, limpar) => {
    for (const operacao of ["ler", "excluir"]) {
      entrar({}, { tabelas: { [tabela]: [linha] }, falhar: (c) => (c.tabela === tabela && c.operacao === operacao ? "canceling statement due to statement timeout" : undefined) });
      const r = await limpar();
      expect(r.erro).toMatch(/^Não foi possível salvar/);
      expect(r.erro).not.toContain("statement");
    }
  });
});
