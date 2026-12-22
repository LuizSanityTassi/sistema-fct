import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { supabaseFalso, type Linha } from "../apoio/supabase-falso";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => t.banco }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (f: unknown) => f }));

import { importarCrm } from "@/app/(app)/vendas/crm/actions";
import { lerPlanilhaCartazes } from "@/app/cartazes/actions";
import { campoDaEntrada, escreverReferencia } from "@/lib/arquivos/entrada";
import { ehFormato, ehModelo, ehTema, ehTipo } from "@/lib/cartazes/regras";
import { diasAtras } from "@/lib/validacao/datas";

const EU = "00000000-0000-4000-8000-000000000001";
const NA_ENTRADA = `pessoa/${EU}/00000000-0000-4000-9000-000000000001`;
const CHEGOU = `entrada/${NA_ENTRADA}`;
const MB = 1024 * 1024;

function entrar(arquivo: Blob, tabelas: Record<string, Linha[]> = {}, falhar?: (c: { tabela: string }) => string | undefined) {
  const perfil = { id: EU, nome: "Pessoa de teste", papel: "admin", branch_id: null, employee_id: null, ativo: true, ultimo_acesso: new Date().toISOString(), regional: null, admin_sistema: false, equipe_manutencao: false, modulos_bloqueados: [] };
  const gravados: Linha[] = [];
  const falso = supabaseFalso({ tabelas: { profiles: [perfil], ...tabelas }, arquivos: { [CHEGOU]: arquivo }, falhar, rpc: { crm_importar: (a) => (gravados.push(a), "id") } });
  t.banco = { ...falso, auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => {} } };
  return { ...falso, gravados };
}
/** O formulário como a tela manda: só a referência do arquivo que já chegou. */
function comReferencia(campo: string, nome: string, campos: Record<string, string> = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  fd.set(campoDaEntrada(campo), escreverReferencia({ caminho: NA_ENTRADA, nome }));
  return fd;
}

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

describe("planilha dos cartazes", () => {
  const planilha = () => {
    const pasta = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(pasta, XLSX.utils.aoa_to_sheet([["Código", "Descrição", "Preço"], ["101", "SABONETE 90G", 3.99], ["102", "SHAMPOO 200ML", 12.5]]), "Preços");
    return new Blob([XLSX.write(pasta, { type: "array", bookType: "xlsx" }) as ArrayBuffer]);
  };

  it("lê a que chegou pelo envio direto e limpa a área de chegada", async () => {
    const b = entrar(planilha());
    const r = await lerPlanilhaCartazes(comReferencia("planilha", "precos.xlsx"));
    expect(r.erro).toBeUndefined();
    expect(r.itens.map((i) => [i.codigo, i.preco])).toEqual([["101", 3.99], ["102", 12.5]]);
    expect(Object.keys(b.arquivos)).toEqual([]);
  });

  it("acima de 10 MB diz o limite", async () => {
    entrar(new Blob([new Uint8Array(11 * MB)]));
    expect((await lerPlanilhaCartazes(comReferencia("planilha", "precos.xlsx"))).erro).toBe("O arquivo tem 11 MB e o limite é 10 MB.");
  });

  it("“constructor” e “toString” não são formato, modelo, cor nem tipo", () => {
    for (const eh of [ehFormato, ehModelo, ehTema, ehTipo]) expect([eh("constructor"), eh("toString")]).toEqual([false, false]);
    expect([ehFormato("a4"), ehModelo("padrao"), ehTema("preto"), ehTipo("mip")]).toEqual([true, true, true, true]);
  });
});

describe("CSV do CRM", () => {
  const dia = diasAtras(1);
  const csv = () => new Blob(["COD_UNIVEND;NOM_FANTASI;COD_VENDEDOR;QTD_TOTVENDAS;QTD_TOTFIDELIZ;VAL_TOTVENDA;VAL_TOTFIDELIZ\n1;FCT F001;7;10;5;100,00;50,00\n"]);

  it("grava o que chegou pelo envio direto e limpa a área de chegada", async () => {
    const b = entrar(csv());
    const r = await importarCrm({}, comReferencia("arquivo", "crm.csv", { dia }));
    expect(r.erro).toBeUndefined();
    expect(b.gravados).toHaveLength(1);
    expect(b.gravados[0]).toMatchObject({ p_arquivo: "crm.csv", p_dias: [dia] });
    expect(Object.keys(b.arquivos)).toEqual([]);
  });

  it("se não gravou, o arquivo continua lá para tentar de novo", async () => {
    const b = entrar(csv(), {}, (c) => (c.tabela === "rpc:crm_importar" ? "timeout" : undefined));
    expect((await importarCrm({}, comReferencia("arquivo", "crm.csv", { dia }))).erro).toContain("Não consegui gravar");
    expect(Object.keys(b.arquivos)).toEqual([CHEGOU]);
  });
});
