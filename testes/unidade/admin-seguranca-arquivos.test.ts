import { describe, expect, it, vi } from "vitest";
import { entrar, irPara } from "./admin-seguranca-apoio";

const t = vi.hoisted(() => ({ banco: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => t.banco }));
vi.mock("next/navigation", () => irPara);

import { GET } from "@/app/api/arquivos/[tipo]/[id]/route";
import type { AppRole } from "@/lib/roles";

const ID = "00000000-0000-4000-8000-0000000000f1";
const TABELAS: Record<string, string> = {
  documento: "employee_documents", aso: "employee_aso", holerite: "payroll_records", anexo: "ticket_attachments", caixa: "caixa_anexos",
  sangria: "sangria_anexos", comprovante: "venda_comprovante_anexos", justificativa: "ponto_justificativas", alvara: "filial_documentos",
};

async function baixar(tipo: string, papel: AppRole, bloqueios: string[]) {
  const linha = { id: ID, nome: "arquivo", tipo: "admissional", competencia: "2026-12", storage_path: "a.pdf", anexo_path: "a.pdf", anexo_nome: "arquivo" };
  t.banco = entrar({ papel, bloqueios, tabelas: Object.fromEntries(Object.values(TABELAS).map((n) => [n, [{ ...linha }]])), arquivos: { "documentos/a.pdf": new Blob(["x"]) } });
  return (await GET(new Request(`https://portal.teste/api/arquivos/${tipo}/${ID}`), { params: Promise.resolve({ tipo, id: ID }) })).status;
}

describe("arquivos protegidos e módulo bloqueado", () => {
  it.each(Object.keys(TABELAS))("%s: sem bloqueio abre; com os módulos que mostram o arquivo bloqueados, não", async (tipo) => {
    expect(await baixar(tipo, "admin", [])).toBe(302);
    expect(await baixar(tipo, "admin", ["RH", "Operações", "Financeiro", "Ponto Eletrônico"])).toBe(403);
  });

  it("o arquivo que aparece em dois módulos continua abrindo por aquele que a pessoa ainda tem", async () => {
    for (const tipo of ["caixa", "sangria", "comprovante"]) {
      expect([tipo, await baixar(tipo, "financeiro", ["Operações"])]).toEqual([tipo, 302]);
      expect([tipo, await baixar(tipo, "financeiro", ["Financeiro"])]).toEqual([tipo, 302]);
    }
    expect(await baixar("documento", "rh", ["Operações", "Financeiro"])).toBe(302);
  });

  it("tipo que não existe não é encontrado", async () => {
    for (const tipo of ["outro", "toString", "constructor"]) expect(await baixar(tipo, "admin", [])).toBe(404);
  });
});
