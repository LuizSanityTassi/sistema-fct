import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Opcoes } from "../apoio/supabase-falso";
import { entrar, EU, formulario, LOJA, OUTRA_LOJA } from "./operacoes-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
}));

import { alterarStatusFilial, salvarFilial } from "@/app/(app)/filiais/actions";
import { salvarDocumentoFilial } from "@/app/(app)/filiais/documentos-actions";
import { campoDaEntrada, escreverReferencia } from "@/lib/arquivos/entrada";
import { getSessao } from "@/lib/auth/session";
import { listarDocumentosDaRede } from "@/lib/data/filial-documentos";
import { lerFiltros, listarFiliais } from "@/lib/data/filiais";
import type { AppRole } from "@/lib/roles";

const EMPRESA = "00000000-0000-4000-8000-0000000000b1";
const NA_ENTRADA = `pessoa/${EU}/00000000-0000-4000-9000-000000000001`;
const ANTIGO = `documentos/filial-documentos/${LOJA}/antigo.pdf`;
const pdf = (tamanho = 10) => new Blob([new Uint8Array(tamanho)], { type: "application/pdf" });

const usar = (o: Opcoes = {}) => {
  const banco = entrar({ papel: "admin", ...o, tabelas: { branches: [{ id: LOJA, organization_id: EMPRESA, codigo: "T01", nome: "Loja de teste", ativo: true }], ...o.tabelas } });
  t.banco = banco;
  return banco;
};
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("inativar uma filial", () => {
  const inativar = () => alterarStatusFilial(formulario({ id: LOJA, ativo: "false" }));

  it("dá certo uma vez, e o segundo clique não grava de novo", async () => {
    const banco = usar();
    expect(await inativar()).toEqual({ ok: "Unidade inativada." });
    expect(await inativar()).toEqual({ ok: "Unidade inativada." });
    expect(banco.gravacoes.map((g) => g.tabela)).toEqual(["branches", "audit_logs"]);
  });

  it.each<[string, Opcoes]>([
    ["a leitura do cadastro falha", { falhar: (c) => (c.tabela === "branches" && c.operacao === "ler" ? "statement timeout" : undefined) }],
    ["a gravação falha", { falhar: (c) => (c.tabela === "branches" && c.operacao === "alterar" ? "statement timeout" : undefined) }],
    ["o banco não deixa mexer na linha", { escondida: (c) => c.tabela === "branches" }],
    ["a unidade não existe mais", { tabelas: { branches: [] } }],
  ])("se %s, a pessoa fica sabendo", async (_, o) => {
    const banco = usar(o);
    const r = await inativar();
    expect(r?.erro).toBeTruthy();
    expect(r?.erro).not.toContain("timeout");
    expect(banco.gravou()).toEqual([]);
  });

  it("sem conseguir ler o cadastro, salvar não altera nem diz que a unidade não existe", async () => {
    const banco = usar({ falhar: (c) => (c.tabela === "branches" && c.operacao === "ler" ? "statement timeout" : undefined) });
    const r = await salvarFilial(LOJA, {}, formulario({ organization_id: EMPRESA, codigo: "T01", nome: "Outro nome" }));
    expect(r.erro).toContain("Não consegui ler");
    expect(banco.gravou()).toEqual([]);
  });
});

describe("arquivo do alvará", () => {
  const salvar = (campos: Record<string, string> = {}) => salvarDocumentoFilial({}, formulario({ branch_id: LOJA, tipo: "crf", andamento: "emitido", numero: "123", ...campos })).catch((e: Error) => e.message);
  const comArquivo = { [campoDaEntrada("anexo")]: escreverReferencia({ caminho: NA_ENTRADA, nome: "alvará novo.pdf" }) };
  const guardado = () => ({ filial_documentos: [{ id: "d1", branch_id: LOJA, tipo: "crf", andamento: "emitido", numero: "1", anexo_path: ANTIGO.replace("documentos/", ""), anexo_nome: "antigo.pdf" }] });
  const SALVOU = `REDIRECT /filiais/${LOJA}?aba=documentos&salvo=documento`;

  it("acima de 4,5 MB, chega direto pelo Storage e fica guardado na pasta da filial", async () => {
    const banco = usar({ arquivos: { [`entrada/${NA_ENTRADA}`]: pdf(6 * 1024 * 1024) } });
    expect(await salvar(comArquivo)).toBe(SALVOU);
    const [doc] = banco.gravacoes.find((g) => g.tabela === "filial_documentos")!.valores;
    expect(doc).toMatchObject({ anexo_nome: "alvará novo.pdf", anexo_path: expect.stringMatching(new RegExp(`^filial-documentos/${LOJA}/.+-alvara_novo.pdf$`)) });
    expect(Object.keys(banco.arquivos)).toEqual([`documentos/${doc.anexo_path}`]);
    expect(banco.arquivos[`documentos/${doc.anexo_path}`].size).toBe(6 * 1024 * 1024);
  });

  it("trocar apaga o antigo só depois de o novo estar gravado", async () => {
    const banco = usar({ tabelas: guardado(), arquivos: { [`entrada/${NA_ENTRADA}`]: pdf(), [ANTIGO]: pdf() } });
    expect(await salvar(comArquivo)).toBe(SALVOU);
    expect(Object.keys(banco.arquivos)).toEqual([`documentos/${banco.linha("filial_documentos", "d1")?.anexo_path}`]);
  });

  it("se o banco recusar, o antigo continua e a pessoa não precisa escolher o arquivo de novo", async () => {
    const banco = usar({ tabelas: guardado(), arquivos: { [`entrada/${NA_ENTRADA}`]: pdf(), [ANTIGO]: pdf() }, falhar: (c) => (c.tabela === "filial_documentos" && c.operacao === "gravar" ? "statement timeout" : undefined) });
    const r = await salvar(comArquivo);
    expect(r).toMatchObject({ erro: expect.stringContaining("Não foi possível salvar") });
    expect(JSON.stringify(r)).not.toContain("timeout");
    expect(Object.keys(banco.arquivos).sort()).toEqual([ANTIGO, `entrada/${NA_ENTRADA}`]);
  });

  it("sem conseguir ler o documento atual, para antes de gravar: o arquivo que já estava não se perde", async () => {
    const banco = usar({ tabelas: guardado(), arquivos: { [ANTIGO]: pdf() }, falhar: (c) => (c.tabela === "filial_documentos" && c.operacao === "ler" ? "statement timeout" : undefined) });
    expect(await salvar()).toMatchObject({ erro: expect.stringContaining("Não consegui ler o documento atual") });
    expect(banco.gravou()).toEqual([]);
    expect(banco.linha("filial_documentos", "d1")?.anexo_nome).toBe("antigo.pdf");
  });

  it("sem arquivo novo, mudar o número não mexe no que está guardado; marcar “remover” tira", async () => {
    const banco = usar({ tabelas: guardado(), arquivos: { [ANTIGO]: pdf() } });
    expect(await salvar({ numero: "999" })).toBe(SALVOU);
    expect(banco.linha("filial_documentos", "d1")).toMatchObject({ numero: "999", anexo_nome: "antigo.pdf" });
    expect(Object.keys(banco.arquivos)).toEqual([ANTIGO]);
    expect(await salvar({ remover_anexo: "1" })).toBe(SALVOU);
    expect(banco.linha("filial_documentos", "d1")).toMatchObject({ anexo_path: null, anexo_nome: null });
    expect(Object.keys(banco.arquivos)).toEqual([]);
  });

  it.each([
    ["formato que não é documento", new Blob(["<html>"], { type: "text/html" }), "Formato não aceito"],
    ["acima de 20 MB", pdf(21 * 1024 * 1024), "o limite é 20 MB"],
  ])("%s é recusado no servidor também", async (_, arquivo, motivo) => {
    const banco = usar({ arquivos: { [`entrada/${NA_ENTRADA}`]: arquivo } });
    expect(await salvar(comArquivo)).toMatchObject({ erros: { anexo: expect.stringContaining(motivo) } });
    expect(banco.gravou()).toEqual([]);
  });
});

describe("lista de filiais", () => {
  const filial = (n: number, mais: object = {}) => ({ id: `f${String(n).padStart(3, "0")}`, codigo: `T${String(n).padStart(2, "0")}`, nome: `Loja ${n}`, razao_social: null, cnpj: null, regional: "Sul", ativo: true, organization_id: EMPRESA, ...mais });
  const listar = async (sp: Record<string, string> = {}) => listarFiliais(lerFiltros(sp), await getSessao());

  it.each<[AppRole, (number | null)[]]>([
    // o banco só conta para a pessoa os funcionários que ela vê: a loja sem linha pode ser "nenhum" ou "não é da sua conta"
    ["admin", [3, 0, 0]],
    ["rh", [3, 0, 0]],
    ["ti", [3, null, null]],
    ["financeiro", [3, null, null]],
    ["gerente", [3, 0, null]],
    ["coordenador", [3, null, 0]],
  ])("para %s, a loja cujos funcionários ela não vê não aparece com zero", async (papel, esperado) => {
    t.banco = entrar({
      papel,
      regional: "Serra",
      tabelas: {
        branches: [filial(1, { id: "com-gente" }), filial(2, { id: LOJA }), filial(3, { id: OUTRA_LOJA, regional: "Serra" })],
        branch_employee_counts: [{ branch_id: "com-gente", total: 3 }],
      },
    });
    expect((await listar()).itens.map((b) => b.funcionarios)).toEqual(esperado);
  });

  it("página além do fim traz a última que existe, com o número certo", async () => {
    usar({ tabelas: { branches: Array.from({ length: 30 }, (_, i) => filial(i + 1)), branch_employee_counts: [] } });
    const r = await listar({ pagina: "9" });
    expect([r.pagina, r.paginas, r.total, r.itens.length]).toEqual([2, 2, 30, 5]);
  });

  it.each([
    ["12.345.678/0001-90", ["T01"]],
    ["12345678000190", ["T01"]],
    ["12345678", ["T01"]],
    ["12345679", []],
    ["0001-90", ["T01"]],
    // número curto é código de loja, não começo de CNPJ
    ["123", []],
    ["drogaria s.a", ["T02"]],
    ["t02", ["T02"]],
    ["centro, (norte)", ["T02"]],
    ["nada disso", []],
    ["%", ["T01", "T02"]],
  ])("busca por “%s”", async (q, codigos) => {
    usar({ tabelas: { branches: [filial(1, { cnpj: "12.345.678/0001-90" }), filial(2, { nome: "Centro (Norte)", razao_social: "Drogaria S.A. do Vale", cnpj: "98.765.432/0002-10" })], branch_employee_counts: [] } });
    expect((await listar({ q })).itens.map((b) => b.codigo)).toEqual(codigos);
  });
});

describe("painel de alvarás da rede", () => {
  it("com mais de 1.000 documentos, nenhum some", async () => {
    const lojas = Array.from({ length: 210 }, (_, i) => ({ id: `f${i}`, codigo: `T${String(i).padStart(3, "0")}`, nome: `Loja ${i}`, regional: null, ativo: true }));
    const documentos = lojas.flatMap((l) => ["alvara_sanitario", "alvara_funcionamento", "crf", "bombeiros", "afe"].map((tipo) => ({ id: `${l.id}-${tipo}`, branch_id: l.id, tipo, andamento: "emitido" })));
    usar({ tabelas: { branches: lojas, filial_documentos: documentos } });
    const rede = await listarDocumentosDaRede(false);
    expect(rede.length).toBe(210);
    expect(rede.filter((l) => l.documentos.length !== 5)).toEqual([]);
  });
});
