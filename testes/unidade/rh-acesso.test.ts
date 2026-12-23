import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole } from "@/lib/roles";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { responderDenuncia } from "@/app/(app)/denuncias/actions";
import { removerAso, salvarAso } from "@/app/(app)/rh/aso/actions";
import { cancelarContratacao, criarContratacao } from "@/app/(app)/rh/contratacoes/actions";
import { devolverAssinado, enviarDocumento, removerDocumento } from "@/app/(app)/rh/documentos/actions";
import { alterarStatusFolha, enviarHolerite, gerarFolha, salvarRegistroFolha } from "@/app/(app)/rh/folha/actions";
import { alterarStatusFuncionario, cancelarFeriasAgendadas, marcarItemDesligamento, salvarFuncionario } from "@/app/(app)/rh/funcionarios/actions";
import { salvarLancamentos } from "@/app/(app)/rh/lancamentos/actions";
import { atualizarCodigosDaContabilidade, salvarEmpresasDominio, salvarEventos } from "@/app/(app)/rh/lancamentos/configuracao/actions";
import { importarPlanilhaRh } from "@/app/(app)/rh/lancamentos/importar/actions";
import { salvarOrganograma } from "@/app/(app)/rh/organograma/actions";
import { SEM_PERMISSAO } from "@/lib/auth/session";
import { hojeBrasil, somarDias } from "@/lib/validacao/datas";
import { entrar, formulario, FUNC, LOJA } from "./rh-apoio";

const ITEM = "00000000-0000-4000-8000-0000000000c1";
const MES = "2026-11";
const futuro = somarDias(hojeBrasil(), 30);
const pdf = () => new File(["conteúdo"], "arquivo.pdf", { type: "application/pdf" });

const tabelas = () => ({
  employees: [{ id: FUNC, branch_id: LOJA, nome: "Pessoa da loja", status: "ativo", cargo: "Atendente", horas_mes: 220, num_dependentes: 0, tipo_contrato: "clt" }],
  branches: [{ id: LOJA, codigo: "T01", nome: "Loja de teste", cnpj: null }],
  employee_aso: [{ id: ITEM, employee_id: FUNC, tipo: "admissional", data_realizacao: "2026-01-10", ativo: true }],
  employee_documents: [{ id: ITEM, employee_id: FUNC, nome: "Contrato", categoria: "contrato", ativo: true, assinatura: "aguardando" }],
  employee_current_salary: [{ employee_id: FUNC, salario: 2000, vigencia_inicio: "2026-01-01" }],
  payroll_records: [{ id: ITEM, employee_id: FUNC, competencia: "2026-10", status: "rascunho", salario_base: 2000, storage_path: null, employees: { horas_mes: 220, num_dependentes: 0, tipo_contrato: "clt" } }],
  ponto_ausencias: [{ id: ITEM, employee_id: FUNC, tipo: "ferias", inicio: futuro, fim: somarDias(futuro, 10) }],
  folha_eventos: [{ id: ITEM, chave: "he_50", nome: "Hora extra", codigo: 150, ordem: 1, unidade: "horas", na_planilha: true, ativo: true }],
  folha_empresas_dominio: [{ branch_id: LOJA, codigo_dominio: 1, razao_social: null }],
  rh_contratacoes: [{ id: ITEM, status: "aberta" }],
  denuncias: [{ id: ITEM, status: "recebida" }],
});
/** Funções do banco que gravam. */
const rpc = { rh_documento_devolver_assinado: () => null, rh_organograma_salvar: () => 2, folha_codigos_dominio_importar: () => null, rh_salario_trocar: () => null };

const RH: AppRole[] = ["admin", "rh"];
/** A ação, quem pode e como chamar. Com `semArquivo`, quem pode passa da conferência e para na falta do arquivo. */
const ACOES: { nome: string; papeis: AppRole[]; chamar: () => Promise<unknown>; semArquivo?: boolean }[] = [
  { nome: "registrar ASO", papeis: RH, chamar: () => salvarAso(FUNC, {}, formulario({ tipo: "periodico", data_realizacao: "2026-02-01", arquivo: pdf() })) },
  { nome: "remover ASO", papeis: RH, chamar: () => removerAso(formulario({ id: ITEM })) },
  { nome: "criar link de contratação", papeis: RH, chamar: () => criarContratacao({}, formulario({ nome_previsto: "Candidato" })) },
  { nome: "cancelar link de contratação", papeis: RH, chamar: () => cancelarContratacao(formulario({ id: ITEM })) },
  { nome: "enviar documento", papeis: RH, chamar: () => enviarDocumento(FUNC, {}, formulario({ categoria: "contrato", nome: "Contrato", arquivo: pdf() })) },
  { nome: "devolver assinado", papeis: ["admin", "rh", "gerente"], chamar: () => devolverAssinado(ITEM, FUNC, {}, formulario({ arquivo: pdf() })) },
  { nome: "remover documento", papeis: RH, chamar: () => removerDocumento(formulario({ id: ITEM })) },
  { nome: "gerar folha", papeis: RH, chamar: () => gerarFolha(formulario({ competencia: MES })) },
  { nome: "editar registro da folha", papeis: RH, chamar: () => salvarRegistroFolha(ITEM, {}, formulario({ adicionais: "10,00" })) },
  { nome: "fechar a folha", papeis: RH, chamar: () => alterarStatusFolha(formulario({ competencia: "2026-10", status: "fechada" })) },
  { nome: "reabrir a folha", papeis: ["admin"], chamar: () => alterarStatusFolha(formulario({ competencia: "2026-10", status: "rascunho" })) },
  { nome: "anexar holerite", papeis: RH, chamar: () => enviarHolerite(ITEM, {}, formulario({ arquivo: pdf() })) },
  { nome: "alterar o cadastro", papeis: RH, chamar: () => salvarFuncionario(FUNC, {}, formulario({ nome: "Nome novo", branch_id: LOJA })) },
  { nome: "mudar a situação", papeis: RH, chamar: () => alterarStatusFuncionario({}, formulario({ id: FUNC, status: "afastado" })) },
  { nome: "checklist do desligamento", papeis: RH, chamar: () => marcarItemDesligamento(FUNC, "folha", true) },
  { nome: "cancelar férias agendadas", papeis: RH, chamar: () => cancelarFeriasAgendadas(formulario({ ausencia_id: ITEM, employee_id: FUNC })) },
  { nome: "lançamentos da folha", papeis: RH, chamar: () => salvarLancamentos(MES, [{ employeeId: FUNC, eventoId: ITEM, valor: 10 }], []) },
  { nome: "eventos da folha", papeis: RH, chamar: () => salvarEventos({}, formulario({ [`codigo_${ITEM}`]: "151", [`nome_${ITEM}`]: "Hora extra", [`ordem_${ITEM}`]: "1", [`unidade_${ITEM}`]: "horas", [`planilha_${ITEM}`]: "on", [`ativo_${ITEM}`]: "on" })) },
  { nome: "empresas da Domínio", papeis: RH, chamar: () => salvarEmpresasDominio({}, formulario({ branch: LOJA, [`codigo_${LOJA}`]: "2" })) },
  { nome: "códigos da contabilidade", papeis: RH, chamar: () => atualizarCodigosDaContabilidade({}, new FormData()), semArquivo: true },
  { nome: "importar a planilha do RH", papeis: RH, chamar: () => importarPlanilhaRh({}, formulario({ competencia: MES })), semArquivo: true },
  { nome: "organograma", papeis: RH, chamar: () => salvarOrganograma([{ id: "a", pai: null, titulo: "Diretoria", pessoas: [] }], "", null) },
];

/** Roda a ação como a pessoa. Devolve a mensagem de erro (ou undefined) e o que foi gravado. */
async function rodar(chamar: () => Promise<unknown>, papel: AppRole, bloqueios: string[] = []) {
  const pessoa = entrar({ papel, bloqueios, tabelas: tabelas(), rpc });
  t.banco = pessoa.banco;
  // redirecionar é o jeito de a ação dizer que terminou
  const r = await chamar().catch((e: Error) => (e.message.startsWith("REDIRECT") ? {} : Promise.reject(e)));
  return { erro: (r as { erro?: string } | undefined)?.erro, mudancas: pessoa.mudancas() };
}

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

describe("quem pode gravar em Recursos Humanos", () => {
  it.each(ACOES)("$nome: módulo bloqueado não grava, nem para administrador", async ({ papeis, chamar }) => {
    for (const papel of papeis) expect(await rodar(chamar, papel, ["RH"])).toEqual({ erro: SEM_PERMISSAO, mudancas: [] });
  });

  it.each(ACOES)("$nome: os outros papéis não gravam", async ({ papeis, chamar }) => {
    const outros = (["rh", "gerente", "coordenador", "diretor_compras", "financeiro", "usuario", "relogio"] as const).filter((p) => !papeis.includes(p));
    for (const papel of outros) expect(await rodar(chamar, papel)).toEqual({ erro: SEM_PERMISSAO, mudancas: [] });
  });

  it.each(ACOES)("$nome: quem pode continua podendo", async ({ papeis, chamar, semArquivo }) => {
    for (const papel of papeis) {
      const r = await rodar(chamar, papel, ["Financeiro"]);
      if (semArquivo) expect(r.erro).toMatch(/^Escolha/);
      else {
        expect(r.erro).toBeUndefined();
        expect(r.mudancas).not.toEqual([]);
      }
    }
  });
});

describe("canal de denúncias", () => {
  const responder = () => responderDenuncia(ITEM, {}, formulario({ status: "em_analise", mensagem: "Vamos apurar." }));
  it("quem está no comitê com o módulo bloqueado não responde", async () => {
    expect(await rodar(responder, "admin", ["RH"])).toEqual({ erro: SEM_PERMISSAO, mudancas: [] });
  });
  it("sem bloqueio, responde (quem lê e quem está no comitê é o banco que decide)", async () => {
    const r = await rodar(responder, "usuario");
    expect([r.erro, r.mudancas]).toEqual([undefined, ["denuncia_mensagens", "denuncias", "audit_logs"]]);
  });
});
