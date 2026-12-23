import * as XLSX from "xlsx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseFalso } from "../apoio/supabase-falso";

const EU = "00000000-0000-4000-8000-000000000001";
const estado = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => estado.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => estado.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`REDIRECT ${para}`);
  },
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message.startsWith("REDIRECT")) throw e;
  },
}));
vi.mock("@/lib/auth/session", () => {
  const eu = { id: "00000000-0000-4000-8000-000000000001", nome: "Pessoa de teste", papel: "admin" };
  return { SEM_PERMISSAO: "Você não tem permissão para fazer isso.", sessaoPara: async () => eu, getSessao: async () => eu };
});

import { conferirPlanilhaDre, importarPlanilhaDre } from "@/app/(app)/financeiro/dre/importar/actions";
import { importarOmie } from "@/app/(app)/financeiro/importar/actions";
import { migrarLegado } from "@/app/(app)/financeiro/migrar/actions";
import { campoDaEntrada, escreverReferencia } from "@/lib/arquivos/entrada";

const LOJA = "00000000-0000-4000-8000-0000000000a1";
const CHEGOU = `pessoa/${EU}/00000000-0000-4000-9000-000000000001`;
const MB = 1024 * 1024;

const excel = (abas: Record<string, unknown[][]>) => {
  const wb = XLSX.utils.book_new();
  for (const [nome, linhas] of Object.entries(abas)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), nome);
  return new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer]);
};
const DO_OMIE = {
  "LANÇAMENTOS DESPESAS": [
    ["FILIAL", "TIPO", "GRUPO", "Categoria", "Valor Pago", "MÊS"],
    ["F101 LOJA", "Pagar", "Despesas", "Energia", 100, "agosto"],
    ["", "", "", "Água", 50.5, "agosto"],
  ],
};
const DA_DRE = {
  "LOJA 101": [
    ["", "08/2026"],
    ["Vendas de mercadorias", 1000],
    ["(-) Impostos s/ vendas", -100],
  ],
};

/** O arquivo já foi do navegador para a área de chegada: o formulário leva só a referência. */
function chegou(conteudo: Blob, nome: string, campo: string, campos: Record<string, string> = {}) {
  const chamadas: string[] = [];
  const falso = supabaseFalso({
    tabelas: {
      branches: [{ id: LOJA, codigo: "F101", nome: "LOJA", cnpj: null, ativo: true, regional: null, organizations: { nome_fantasia: "EMPRESA" }, organizacao: { nome_fantasia: "EMPRESA" } }],
      fin_categorias: [{ id: "c1", tipo: "pagar", grupo: "Despesas", nome: "Energia", ativo: true }, { id: "c2", tipo: "pagar", grupo: "Despesas", nome: "Água", ativo: true }],
    },
    arquivos: { [`entrada/${CHEGOU}`]: conteudo },
    rpc: { dre_contabil_importar: () => (chamadas.push("dre_contabil_importar"), "00000000-0000-4000-8000-0000000000d1") },
  });
  estado.banco = falso;
  const fd = new FormData();
  fd.append(campoDaEntrada(campo), escreverReferencia({ caminho: CHEGOU, nome }));
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return { fd, falso, chamadas, continuaLa: () => `entrada/${CHEGOU}` in falso.arquivos };
}

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("planilhas do financeiro enviadas direto ao Storage", () => {
  it("importação do Omie: a prévia lê a planilha e a guarda para o passo de importar", async () => {
    const c = chegou(excel(DO_OMIE), "agosto.xlsx", "arquivos", { etapa: "analisar", ano: "2026" });
    const r = await importarOmie({}, c.fd);
    expect(r.erro).toBeUndefined();
    expect(r.leituras).toMatchObject([{ nome: "agosto.xlsx", lidos: 2 }]);
    expect(r.analise).toMatchObject({ novos: 2, totalPagar: 150.5 });
    expect(c.continuaLa()).toBe(true);
  });

  it("importação do Omie: depois de gravar, a planilha some da área de chegada", async () => {
    const c = chegou(excel(DO_OMIE), "agosto.xlsx", "arquivos", { etapa: "importar", ano: "2026" });
    await expect(importarOmie({}, c.fd)).rejects.toThrow(/REDIRECT \/financeiro\/importar\?lote=.*inseridos=2/);
    expect(c.falso.gravacoes.find((g) => g.tabela === "fin_lancamentos")?.linhas).toBe(2);
    expect(c.continuaLa()).toBe(false);
  });

  it("importação do Omie: planilha acima do limite diz o tamanho, sem parar as outras", async () => {
    const c = chegou(new Blob([new Uint8Array(26 * MB)]), "enorme.xlsx", "arquivos", { etapa: "analisar", ano: "2026" });
    c.fd.append("arquivos", new File([excel(DO_OMIE)], "agosto.xlsx"));
    const r = await importarOmie({}, c.fd);
    expect(r.leituras).toMatchObject([{ nome: "agosto.xlsx", lidos: 2 }, { nome: "enorme.xlsx", lidos: 0, avisos: ["O arquivo tem 26 MB e o limite é 25 MB."] }]);
  });

  it("DRE: confere e importa a planilha que chegou, e ela continua disponível para outro mês", async () => {
    const c = chegou(excel(DA_DRE), "dre.xlsx", "arquivo", { modo: "mes", mes: "2026-08" });
    expect(await conferirPlanilhaDre({}, c.fd)).toMatchObject({ nomeArquivo: "dre.xlsx", previa: { empresa: "EMPRESA", meses: ["2026-08"] } });
    expect(await importarPlanilhaDre({}, c.fd)).toMatchObject({ resultado: { empresa: "EMPRESA", meses: ["2026-08"] } });
    expect(c.chamadas).toEqual(["dre_contabil_importar"]);
    expect(c.continuaLa()).toBe(true);
  });

  it("DRE: arquivo de outro tipo é recusado pelo nome dos formatos aceitos", async () => {
    const c = chegou(new Blob(["x"]), "dre.pdf", "arquivo");
    expect(await conferirPlanilhaDre({}, c.fd)).toEqual({ erro: "Formato não aceito. Envie XLSX ou XLS." });
  });

  it("migração: o banco anterior que chegou é aberto (e o que não é do fluxo de caixa é recusado)", async () => {
    const c = chegou(new Blob(["isto não é um banco"]), "fluxo-caixa.db", "arquivos", { etapa: "analisar" });
    expect(await migrarLegado({}, c.fd)).toEqual({ erro: "Não foi possível ler os arquivos. Veja se o fluxo-caixa.db é o banco do sistema anterior e tente de novo." });
  });
});
