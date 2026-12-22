import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { CAMPOS_CONTRATACAO, DOCUMENTOS_CONTRATACAO } from "@/lib/rh/contratacao";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { salvarAso } from "@/app/(app)/rh/aso/actions";
import { devolverAssinado, enviarDocumento } from "@/app/(app)/rh/documentos/actions";
import { enviarHolerite } from "@/app/(app)/rh/folha/actions";
import { atualizarCodigosDaContabilidade } from "@/app/(app)/rh/lancamentos/configuracao/actions";
import { importarPlanilhaRh } from "@/app/(app)/rh/lancamentos/importar/actions";
import { enviarContratacao } from "@/app/contratar/[token]/actions";
import { campoDaEntrada, escreverReferencia } from "@/lib/arquivos/entrada";
import type { Linha, Opcoes } from "../apoio/supabase-falso";
import { entrar, EU, formulario, FUNC, LOJA } from "./rh-apoio";

const ITEM = "00000000-0000-4000-8000-0000000000c1";
const NA_ENTRADA = `pessoa/${EU}/00000000-0000-4000-9000-000000000001`;
const MB = 1024 * 1024;
const grande = (type = "application/pdf") => new Blob([new Uint8Array(6 * MB)], { type });

/** Tabelas com uma pessoa, um documento para assinar e um registro da folha; `arquivos` já está na área de chegada. */
function comBanco(arquivos: Record<string, Blob>, opcoes: Omit<Opcoes, "tabelas" | "rpc" | "arquivos"> & { tabelas?: Record<string, Linha[]>; rpc?: Record<string, (a: Linha) => unknown> } = {}) {
  const tabelas: Record<string, Linha[]> = {
    employees: [{ id: FUNC, branch_id: LOJA, nome: "PESSOA DA LOJA", status: "ativo", cargo: "Atendente", matricula: "10" }],
    branches: [{ id: LOJA, codigo: "T01", nome: "Loja de teste", cnpj: "11222333000181" }],
    payroll_records: [{ id: ITEM, employee_id: FUNC, competencia: "2026-10", storage_path: "folha/antigo.pdf" }],
    folha_eventos: [{ id: ITEM, chave: "he50", nome: "Horas Extras 50%", codigo: 150, ordem: 1, unidade: "horas", na_planilha: true, ativo: true }],
    folha_empresas_dominio: [{ branch_id: LOJA, codigo_dominio: 7 }],
    ...opcoes.tabelas,
  };
  const p = entrar({ papel: "admin", ...opcoes, rpc: { rh_documento_devolver_assinado: () => null, folha_codigos_dominio_importar: () => null, ...opcoes.rpc }, tabelas, arquivos: { "documentos/folha/antigo.pdf": new Blob(["antigo"]), ...Object.fromEntries(Object.entries(arquivos).map(([c, b]) => [`entrada/${c}`, b])) } });
  t.banco = p.banco;
  return { ...p, tabelas, guardados: (bucket: string) => Object.keys(p.arquivos).filter((c) => c.startsWith(`${bucket}/`)) };
}
/** Formulário como o CampoArquivo manda: só a referência do que já chegou. */
const comReferencia = (campo: string, nome: string, campos: Record<string, string> = {}, caminho = NA_ENTRADA) => formulario({ ...campos, [campoDaEntrada(campo)]: escreverReferencia({ caminho, nome }) });

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

const DOCUMENTOS: { nome: string; tabela: string; pasta: string; chamar: (fd: FormData) => Promise<{ erro?: string }>; campos: Record<string, string> }[] = [
  { nome: "laudo do ASO", tabela: "employee_aso", pasta: `documentos/funcionarios/${FUNC}/aso/`, chamar: (fd: FormData) => salvarAso(FUNC, {}, fd), campos: { tipo: "periodico", data_realizacao: "2026-02-01" } },
  { nome: "documento da ficha", tabela: "employee_documents", pasta: `documentos/funcionarios/${FUNC}/`, chamar: (fd: FormData) => enviarDocumento(FUNC, {}, fd), campos: { categoria: "contrato" } },
  { nome: "documento assinado", tabela: "rpc:rh_documento_devolver_assinado", pasta: `documentos/funcionarios/${FUNC}/assinados/`, chamar: (fd: FormData) => devolverAssinado(ITEM, FUNC, {}, fd), campos: {} },
  { nome: "holerite", tabela: "payroll_records", pasta: `documentos/folha/${FUNC}/2026-10-`, chamar: (fd: FormData) => enviarHolerite(ITEM, {}, fd), campos: {} },
];

describe("arquivos de Recursos Humanos acima de 4,5 MB", () => {
  it.each(DOCUMENTOS)("$nome: sai da área de chegada e vai para o lugar definitivo", async ({ pasta, chamar, campos }) => {
    const b = comBanco({ [NA_ENTRADA]: grande() });
    const r = await chamar(comReferencia("arquivo", "Meu arquivo.pdf", campos));
    expect(r.erro).toBeUndefined();
    const novos = b.guardados("documentos").filter((c) => c.startsWith(pasta) && c.endsWith("Meu_arquivo.pdf"));
    expect(novos).toHaveLength(1);
    expect(b.arquivos[novos[0]].size).toBe(6 * MB);
    expect(b.guardados("entrada")).toEqual([]);
  });

  it.each(DOCUMENTOS)("$nome: se a gravação falhar, não sobra arquivo solto e a pessoa não precisa escolher de novo", async ({ tabela, chamar, campos }) => {
    const b = comBanco({ [NA_ENTRADA]: grande() }, { falhar: (c) => (c.tabela === tabela && c.operacao !== "ler" ? "tempo esgotado" : c.tabela === tabela && tabela.startsWith("rpc:") ? "tempo esgotado" : undefined) });
    const r = await chamar(comReferencia("arquivo", "laudo.pdf", campos));
    expect(r.erro).toMatch(/^Não foi possível/);
    expect(r.erro).not.toContain("tempo esgotado");
    expect(b.guardados("documentos")).toEqual(["documentos/folha/antigo.pdf"]);
    expect(b.guardados("entrada")).toHaveLength(1);
  });

  it.each(DOCUMENTOS)("$nome: se a resposta do banco se perder, o arquivo fica e a pessoa é avisada para conferir", async ({ tabela, chamar, campos }) => {
    const b = comBanco({ [NA_ENTRADA]: grande() }, { falhar: (c) => (c.tabela === tabela && (c.operacao !== "ler" || tabela.startsWith("rpc:")) ? { message: "fetch failed", code: "" } : undefined) });
    expect((await chamar(comReferencia("arquivo", "laudo.pdf", campos))).erro).toMatch(/^Não consegui confirmar se foi gravado/);
    expect(b.guardados("documentos")).toHaveLength(2);
    expect(b.guardados("entrada")).toHaveLength(1);
  });

  it.each(DOCUMENTOS)("$nome: planilha no lugar do documento é recusada", async ({ chamar, campos }) => {
    const b = comBanco({ [NA_ENTRADA]: grande("application/vnd.ms-excel") });
    const r = await chamar(comReferencia("arquivo", "folha.xls", campos));
    expect(JSON.stringify(r)).toContain("Formato não aceito. Envie PDF, JPG, PNG ou WEBP.");
    expect(b.guardados("documentos")).toEqual(["documentos/folha/antigo.pdf"]);
  });

  it("o holerite novo entra no lugar do antigo", async () => {
    const b = comBanco({ [NA_ENTRADA]: grande() });
    await enviarHolerite(ITEM, {}, comReferencia("arquivo", "novo.pdf"));
    expect(b.guardados("documentos")).toEqual([`documentos/${b.tabelas.payroll_records[0].storage_path}`]);
  });
});

const planilha = (linhas: unknown[][], aba: string) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), aba);
  return new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer]);
};

describe("planilhas de Recursos Humanos pela área de chegada", () => {
  it("a planilha do RH serve para a prévia e para gravar, e só então é apagada", async () => {
    const b = comBanco({ [NA_ENTRADA]: planilha([["NOME", "EXTRA 50%"], ["Pessoa da loja", 2]], "VARELA 112026") });
    const enviar = (etapa: string) => importarPlanilhaRh({}, comReferencia("arquivo", "rh.xlsx", { competencia: "2026-11", etapa }));
    expect((await enviar("analisar")).erro).toBeUndefined();
    expect(b.guardados("entrada")).toHaveLength(1);
    expect((await enviar("gravar")).gravado).toEqual({ valores: 1, observacoes: 0 });
    expect(b.guardados("entrada")).toEqual([]);
  });

  it("as planilhas da contabilidade chegam uma a uma", async () => {
    const caminhos = [1, 2].map((n) => `pessoa/${EU}/00000000-0000-4000-9000-00000000000${n}`);
    const vazia = planilha([["nada aqui"]], "Plan1");
    const b = comBanco({ [caminhos[0]]: vazia, [caminhos[1]]: vazia });
    const fd = new FormData();
    caminhos.forEach((c, i) => fd.append(campoDaEntrada("planilhas"), escreverReferencia({ caminho: c, nome: `F0${i}.xlsx` })));
    const r = await atualizarCodigosDaContabilidade({}, fd);
    expect(r.resultados?.map((x) => x.arquivo)).toEqual(["F00.xlsx", "F01.xlsx"]);
    // nenhuma serviu: os arquivos ficam para a pessoa trocar só o que está errado
    expect(b.guardados("entrada")).toHaveLength(2);
  });
});

describe("formulário do link de contratação", () => {
  const LINK = "token-do-link";
  const convite = `convite/${ITEM}`;
  const linha = (extra: Linha = {}) => ({ id: ITEM, token: LINK, status: "aberta", expira_em: new Date(Date.now() + 3600_000).toISOString(), ...extra });
  const enviados = Object.fromEntries(DOCUMENTOS_CONTRATACAO.map((d, i) => [d.tipo, `${convite}/00000000-0000-4000-9000-00000000000${i}`]));
  const naEntrada = () => Object.fromEntries(Object.values(enviados).map((c) => [c, new Blob([new Uint8Array(1024)], { type: "image/jpeg" })]));
  const preenchido = (sem: string[] = []) => {
    const fd = new FormData();
    for (const c of CAMPOS_CONTRATACAO) fd.append(c.nome, c.tipo === "select" ? c.opcoes![0] : c.tipo === "date" ? "2000-01-10" : "TESTE".slice(0, c.max));
    for (const [tipo, caminho] of Object.entries(enviados)) if (!sem.includes(tipo)) fd.append(campoDaEntrada(`doc_${tipo}`), escreverReferencia({ caminho, nome: `${tipo}.jpg` }));
    return fd;
  };
  const enviar = (fd = preenchido()) => enviarContratacao(LINK, {}, fd);

  it("recebe os sete documentos enviados direto, sem login", async () => {
    const b = comBanco(naEntrada(), { tabelas: { rh_contratacoes: [linha()] } });
    expect(await enviar()).toEqual({ enviado: true });
    expect(b.guardados("contratacoes")).toHaveLength(7);
    expect(b.guardados("entrada")).toEqual([]);
    expect(b.tabelas.rh_contratacoes[0]).toMatchObject({ status: "enviada", arquivos: expect.arrayContaining([expect.objectContaining({ tipo: "rg_cpf", nome: "rg_cpf.jpg" })]) });
  });

  it("documento que falta é apontado no campo, e os outros continuam na área de chegada", async () => {
    const b = comBanco(naEntrada(), { tabelas: { rh_contratacoes: [linha()] } });
    const r = await enviar(preenchido(["pis", "reservista"]));
    expect(r.erros).toEqual({ doc_pis: "Envie este documento." });
    expect([b.guardados("contratacoes").length, b.guardados("entrada").length]).toEqual([0, 7]);
  });

  it("se um arquivo não puder ser guardado, os anteriores não ficam soltos", async () => {
    let n = 0;
    const b = comBanco(naEntrada(), { tabelas: { rh_contratacoes: [linha()] }, falharArquivo: (op, alvo) => (op === "upload" && alvo.startsWith("contratacoes/") && ++n === 3 ? "fora do ar" : undefined) });
    expect((await enviar()).erro).toMatch(/^Não conseguimos guardar um dos arquivos/);
    expect([b.guardados("contratacoes").length, b.guardados("entrada").length]).toEqual([0, 7]);
    expect(b.tabelas.rh_contratacoes[0].status).toBe("aberta");
  });

  it("link cancelado no meio do envio: a pessoa fica sabendo e os documentos dela não ficam guardados", async () => {
    const tabelas = { rh_contratacoes: [linha() as Linha] };
    const b = comBanco(naEntrada(), { tabelas, falhar: (c) => void (c.tabela === "rh_contratacoes" && c.operacao === "alterar" && (tabelas.rh_contratacoes[0].status = "cancelada")) });
    expect((await enviar()).erro).toMatch(/^Este link foi cancelado ou já recebeu/);
    expect(b.guardados("contratacoes")).toEqual([]);
  });

  it("banco fora do ar não é link vencido", async () => {
    comBanco(naEntrada(), { tabelas: { rh_contratacoes: [linha()] }, falhar: (c) => (c.tabela === "rh_contratacoes" ? "tempo esgotado" : undefined) });
    expect((await enviar()).erro).toMatch(/^Não conseguimos conferir o link agora/);
  });

  it("não aceita arquivo de outro convite", async () => {
    const outro = "convite/00000000-0000-4000-8000-0000000000ff/00000000-0000-4000-9000-000000000001";
    comBanco({ ...naEntrada(), [outro]: grande("image/jpeg") }, { tabelas: { rh_contratacoes: [linha()] } });
    const fd = preenchido(["pis"]);
    fd.append(campoDaEntrada("doc_pis"), escreverReferencia({ caminho: outro, nome: "pis.jpg" }));
    expect((await enviar(fd)).erros).toEqual({ doc_pis: "Não encontrei o arquivo enviado. Escolha o arquivo de novo." });
  });
});
