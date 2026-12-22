import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso } from "../apoio/supabase-falso";

const EU = "00000000-0000-4000-8000-000000000001";
const OUTRA = "00000000-0000-4000-8000-000000000002";
const CONVITE = "00000000-0000-4000-8000-000000000003";
const estado = vi.hoisted(() => ({ admin: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.admin }));
vi.mock("@/lib/auth/session", () => ({ getSessao: async () => ({ id: "00000000-0000-4000-8000-000000000001" }) }));
vi.mock("next/server", () => ({ after: () => {} }));

import { campoDaEntrada, escreverReferencia, lerReferencia } from "@/lib/arquivos/entrada";
import { prepararEnvio } from "@/lib/arquivos/preparar";
import { limparEntrada, receberArquivo, receberArquivos } from "@/lib/arquivos/receber";
import { DOCUMENTO, erroDoArquivo, PLANILHA, resumoDaRegra } from "@/lib/arquivos/regras";

const arquivoId = (n: number) => `00000000-0000-4000-9000-00000000000${n}`;
const futuro = new Date(Date.now() + 3600_000).toISOString();

/** Storage em memória: só o que a área de chegada usa. */
function usarStorage(guardados: Record<string, { conteudo: string; tipo: string; criado?: string }>, { semBucket = false } = {}) {
  const banco = supabaseFalso({ tabelas: { rh_contratacoes: [{ id: CONVITE, token: "aberto", status: "aberta", expira_em: futuro }, { id: OUTRA, token: "usado", status: "enviada", expira_em: futuro }] } });
  const entrada = {
    createSignedUploadUrl: async (path: string) => (semBucket ? { data: null, error: { message: "The related resource does not exist" } } : { data: { path, token: "tk", signedUrl: "" }, error: null }),
    download: async (path: string) => {
      const a = guardados[path];
      return a ? { data: new Blob([a.conteudo], { type: a.tipo }), error: null } : { data: null, error: { message: "Object not found" } };
    },
    remove: async (paths: string[]) => (paths.forEach((p) => delete guardados[p]), { data: [], error: null }),
    list: async (pasta: string) => {
      const filhos = Object.keys(guardados).filter((c) => c.startsWith(`${pasta}/`)).map((c) => ({ c, resto: c.slice(pasta.length + 1).split("/") }));
      const vistos = new Map(filhos.map(({ c, resto }) => [resto[0], resto.length > 1 ? { name: resto[0], created_at: null } : { name: resto[0], created_at: guardados[c].criado ?? new Date().toISOString() }]));
      return { data: [...vistos.values()], error: null };
    },
  };
  estado.admin = { ...banco, storage: { from: () => entrada } };
  return guardados;
}
const formulario = (...referencias: string[]) => {
  const fd = new FormData();
  for (const r of referencias) fd.append(campoDaEntrada("anexo"), r);
  return fd;
};
const ref = (caminho: string, nome = "exame.pdf") => escreverReferencia({ caminho, nome });

describe("área de chegada dos arquivos", () => {
  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it("o arquivo que veio no formulário passa direto; o campo vazio não vira arquivo", async () => {
    usarStorage({});
    const fd = new FormData();
    fd.append("anexo", new File(["abc"], "a.pdf", { type: "application/pdf" }));
    expect((await receberArquivo(fd, "anexo")).arquivo?.name).toBe("a.pdf");
    const vazio = new FormData();
    vazio.append("anexo", new File([], ""));
    const nada = await receberArquivo(vazio, "anexo");
    expect([nada.arquivo, nada.erro]).toEqual([null, undefined]);
  });

  it("o que chegou direto volta como arquivo, com nome e tipo, e só some depois de usado", async () => {
    const caminho = `pessoa/${EU}/${arquivoId(1)}`;
    const guardados = usarStorage({ [caminho]: { conteudo: "conteúdo", tipo: "application/pdf" } });
    const { arquivos, descartar } = await receberArquivos(formulario(ref(caminho)), "anexo");
    expect([arquivos[0].name, arquivos[0].type, await arquivos[0].text()]).toEqual(["exame.pdf", "application/pdf", "conteúdo"]);
    expect(Object.keys(guardados)).toHaveLength(1);
    await descartar();
    expect(guardados).toEqual({});
  });

  it.each([
    ["da pasta de outra pessoa", `pessoa/${OUTRA}/${arquivoId(1)}`],
    ["com o caminho mexido", `pessoa/${EU}/../${OUTRA}/${arquivoId(1)}`],
    ["que já foi apagado", `pessoa/${EU}/${arquivoId(9)}`],
  ])("recusa arquivo %s", async (_, caminho) => {
    usarStorage({ [`pessoa/${OUTRA}/${arquivoId(1)}`]: { conteudo: "de outra pessoa", tipo: "application/pdf" } });
    expect(await receberArquivos(formulario(ref(caminho)), "anexo")).toMatchObject({ arquivos: [], erro: expect.stringContaining("Escolha o arquivo de novo") });
  });

  it("no link de contratação, só o convite aberto envia, e só na pasta dele", async () => {
    usarStorage({ [`convite/${CONVITE}/${arquivoId(1)}`]: { conteudo: "rg", tipo: "image/jpeg" }, [`pessoa/${EU}/${arquivoId(1)}`]: { conteudo: "x", tipo: "image/jpeg" } });
    expect(await prepararEnvio("aberto")).toMatchObject({ caminho: expect.stringMatching(new RegExp(`^convite/${CONVITE}/`)) });
    expect(await prepararEnvio("usado")).toHaveProperty("erro");
    expect(await prepararEnvio("")).toHaveProperty("erro");
    expect((await receberArquivos(formulario(ref(`convite/${CONVITE}/${arquivoId(1)}`)), "anexo", "aberto")).arquivos).toHaveLength(1);
    expect((await receberArquivos(formulario(ref(`pessoa/${EU}/${arquivoId(1)}`)), "anexo", "aberto")).arquivos).toHaveLength(0);
  });

  it("antes da migração 0237, avisa que o envio direto não existe (o arquivo segue no formulário)", async () => {
    usarStorage({}, { semBucket: true });
    expect(await prepararEnvio()).toEqual({ indisponivel: true });
  });

  it("a limpeza apaga o que ficou mais de um dia e deixa o recente", async () => {
    const velho = new Date(Date.now() - 25 * 3600_000).toISOString();
    const guardados = usarStorage({ [`pessoa/${EU}/${arquivoId(1)}`]: { conteudo: "a", tipo: "", criado: velho }, [`convite/${CONVITE}/${arquivoId(2)}`]: { conteudo: "b", tipo: "", criado: velho }, [`pessoa/${EU}/${arquivoId(3)}`]: { conteudo: "c", tipo: "" } });
    await limparEntrada(estado.admin as Parameters<typeof limparEntrada>[0]);
    expect(Object.keys(guardados)).toEqual([`pessoa/${EU}/${arquivoId(3)}`]);
  });

  it("referência estranha não é aceita", () => {
    for (const v of ["", "x", "null", "{}", '{"caminho":1,"nome":"a"}', '{"caminho":"documentos/a","nome":"a"}', new File([], "")]) expect(lerReferencia(v)).toBeNull();
  });
});

describe("regra do arquivo", () => {
  const arquivo = (name: string, type: string, size = 100) => ({ name, type, size });
  it("confere formato e tamanho com frase clara", () => {
    expect(erroDoArquivo(arquivo("rg.pdf", "application/pdf"), DOCUMENTO)).toBeNull();
    expect(erroDoArquivo(arquivo("rg.pdf", ""), DOCUMENTO)).toBeNull();
    expect(erroDoArquivo(arquivo("rg.pdf", "text/html"), DOCUMENTO)).toContain("Formato não aceito");
    expect(erroDoArquivo(arquivo("rg.exe", ""), DOCUMENTO)).toBe("Formato não aceito. Envie PDF, JPG, PNG ou WEBP.");
    expect(erroDoArquivo(arquivo("rg.pdf", "application/pdf", 0), DOCUMENTO)).toBe("O arquivo está vazio.");
    expect(erroDoArquivo(arquivo("rg.pdf", "application/pdf", 21 * 1024 * 1024), DOCUMENTO)).toBe("O arquivo tem 21 MB e o limite é 20 MB.");
    expect(erroDoArquivo(arquivo("Precos.XLSX", ""), PLANILHA)).toBeNull();
    expect(resumoDaRegra(DOCUMENTO)).toBe("PDF, JPG, PNG ou WEBP, até 20 MB");
  });
});
