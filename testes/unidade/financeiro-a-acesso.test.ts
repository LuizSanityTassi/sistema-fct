import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso } from "../apoio/supabase-falso";

const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { salvarAjusteDre, salvarAjusteLinhaDre, salvarSaldoDre } from "@/app/(app)/financeiro/caixa-contabil/actions";
import { lancarEncargos } from "@/app/(app)/financeiro/caixa-contabil/importar/encargos-actions";
import { salvarConta } from "@/app/(app)/financeiro/carteira/actions";
import { salvarCategoria } from "@/app/(app)/financeiro/categorias/actions";
import { excluirRateio, lancarManual, preencherOmie, salvarCelulaDre, salvarLembreteDre, salvarRateio } from "@/app/(app)/financeiro/dre/actions";
import { conferirPlanilhaDre, importarPlanilhaDre } from "@/app/(app)/financeiro/dre/importar/actions";
import { desfazerLoteImportacao, importarOmie } from "@/app/(app)/financeiro/importar/actions";
import { alterarFechamentoMes, excluirLancamento, salvarLancamento } from "@/app/(app)/financeiro/lancamentos/actions";
import { migrarLegado } from "@/app/(app)/financeiro/migrar/actions";
import { salvarOrcamento } from "@/app/(app)/financeiro/orcamento/actions";
import { liberarMesContabil, travarMesContabil } from "@/app/(app)/financeiro/trava-contabil-actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import type { AppRole } from "@/lib/roles";

const EU = "00000000-0000-4000-8000-000000000001";
const LOJA = "00000000-0000-4000-8000-0000000000a1";
const CATEGORIA = "00000000-0000-4000-8000-0000000000c1";
const REGISTRO = "00000000-0000-4000-8000-0000000000d1";

type Acao = (fd: FormData) => Promise<unknown>;
const LANCAM: AppRole[] = ["admin", "financeiro", "contador"];
const FINANCEIRO: AppRole[] = ["admin", "financeiro"];
const celula = { grupo: "TODOS", competencia: "2026-08", valor: "100" };

/** Cada ação com campos que passam na conferência dela, e quem pode usar (os papéis de sempre). */
const ACOES: [string, Acao, Record<string, string>, AppRole[]][] = [
  ["travar o mês contábil", (fd) => travarMesContabil({}, fd), { mes: "2026-08" }, ["admin", "contador"]],
  ["liberar o mês contábil", liberarMesContabil, { mes: "2026-07" }, ["admin", "contador"]],
  ["ajustar uma categoria do caixa contábil", salvarAjusteDre, { ...celula, categoria_id: CATEGORIA }, LANCAM],
  ["ajustar um total do caixa contábil", salvarAjusteLinhaDre, { ...celula, linha: "S" }, LANCAM],
  ["digitar um saldo do caixa contábil", salvarSaldoDre, { ...celula, campo: "caixinha" }, LANCAM],
  ["lançar juros e multas do Omie", lancarEncargos, { mes: "2026-11" }, LANCAM],
  ["cadastrar conta na carteira", (fd) => salvarConta(null, {}, fd), { apelido: "Conta de teste", tipo: "corrente" }, FINANCEIRO],
  ["cadastrar categoria", (fd) => salvarCategoria(null, {}, fd), { tipo: "pagar", grupo: "Grupo", nome: "Categoria nova" }, LANCAM],
  ["salvar rateio da DRE", (fd) => salvarRateio({}, fd), { empresa: "EMPRESA", mes: "2026-08", item: "ICMS", linha: "impostos_vendas", valor: "100,00" }, LANCAM],
  ["tirar rateio da DRE", excluirRateio, { id: REGISTRO }, LANCAM],
  ["digitar a DRE do mês", (fd) => lancarManual({}, fd), { empresa: "EMPRESA", [`v:${LOJA}:vendas:2026-08`]: "100" }, LANCAM],
  ["digitar uma célula da DRE", salvarCelulaDre, { empresa: "EMPRESA", filial: LOJA, linha: "vendas", mes: "2026-08", valor: "100" }, LANCAM],
  ["preencher a DRE pelo Omie", preencherOmie, { mes: "2026-10" }, LANCAM],
  ["mudar o lembrete da DRE", (fd) => salvarLembreteDre({}, fd), { dia: "10", ligado: "on" }, FINANCEIRO],
  ["conferir a planilha da DRE", (fd) => conferirPlanilhaDre({}, fd), {}, LANCAM],
  ["importar a planilha da DRE", (fd) => importarPlanilhaDre({}, fd), { modo: "todos" }, LANCAM],
  ["importar do Omie", (fd) => importarOmie({}, fd), { etapa: "importar" }, LANCAM],
  ["desfazer importação", desfazerLoteImportacao, { lote: REGISTRO }, FINANCEIRO],
  ["criar lançamento", (fd) => salvarLancamento(null, {}, fd), { branch_id: LOJA, tipo: "pagar", categoria_id: CATEGORIA, valor: "10,00", data: "2026-08-10" }, LANCAM],
  ["excluir lançamento", excluirLancamento, { id: REGISTRO }, FINANCEIRO],
  ["fechar o mês", alterarFechamentoMes, { competencia: "2026-08", acao: "fechar" }, FINANCEIRO],
  ["reabrir o mês", alterarFechamentoMes, { competencia: "2026-08", acao: "reabrir" }, ["admin"]],
  ["migrar o sistema anterior", (fd) => migrarLegado({}, fd), {}, ["admin"]],
  ["salvar o orçamento", salvarOrcamento, { ...celula, categoria_id: CATEGORIA }, FINANCEIRO],
];

function entrar(papel: AppRole, bloqueados: string[] = []) {
  const chamadas: string[] = [];
  const falso = supabaseFalso({
    tabelas: {
      profiles: [{ id: EU, nome: "Pessoa de teste", papel, branch_id: LOJA, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: bloqueados }],
      contabil_meses_travados: [{ competencia: "2026-07-01", travado_por_nome: "Outra pessoa", travado_em: "2026-08-05T12:00:00Z" }],
      fin_categorias: [{ id: CATEGORIA, tipo: "pagar", grupo: "Grupo", nome: "Energia", ativo: true }],
      fin_lancamentos: [{ id: REGISTRO, competencia: "2026-08", data: "2026-08-10", tipo: "pagar", valor: 10, lote_id: REGISTRO, branch_id: LOJA, categoria_id: CATEGORIA }],
      dre_contabil_rateios: [{ id: REGISTRO, empresa: "EMPRESA", competencia: "2026-08-01", item: "ICMS", valor: -100 }],
    },
    rpc: new Proxy({}, { get: (_, nome) => () => (chamadas.push(String(nome)), 1) }) as Record<string, () => unknown>,
  });
  estado.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => {} } };
  return { gravou: () => falso.gravacoes.length + chamadas.length };
}
const formulario = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};
/** O `erro` que a ação devolveu; redirect conta como "seguiu em frente". */
const erroDe = async (acao: Acao, campos: Record<string, string>) => {
  try {
    const r = (await acao(formulario(campos))) as { erro?: string } | undefined;
    return r?.erro;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("REDIRECT")) return undefined;
    throw e;
  }
};

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("financeiro: quem pode agir", () => {
  it.each(ACOES)("%s: com o módulo bloqueado ninguém grava, nem o administrador", async (_, acao, campos) => {
    const banco = entrar("admin", ["Financeiro"]);
    expect(await erroDe(acao, campos)).toBe(SEM_PERMISSAO);
    expect(banco.gravou()).toBe(0);
  });

  it.each(ACOES)("%s: valem os mesmos papéis de sempre", async (_, acao, campos, papeis) => {
    for (const papel of ["admin", "financeiro", "contador", "gerente", "coordenador", "rh", "compras", "usuario"] as const) {
      const banco = entrar(papel);
      const erro = await erroDe(acao, campos);
      if (papeis.includes(papel)) expect(erro, papel).not.toBe(SEM_PERMISSAO);
      else {
        expect(erro, papel).toBe(SEM_PERMISSAO);
        expect(banco.gravou(), papel).toBe(0);
      }
    }
  });
});
