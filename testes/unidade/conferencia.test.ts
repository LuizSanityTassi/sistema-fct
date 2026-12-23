// Conferência dos dados: o que falhou nunca vira zero, e só o grave vai para a Central.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { achados, graves, lerRetrato, naoConferidos, REGRAS } from "@/lib/conferencia/regras";

const retrato = (o: Record<string, number | null>) => lerRetrato(Object.keys(REGRAS).map((chave) => ({ chave, quantidade: chave in o ? o[chave] : 0, exemplos: [] })));

describe("retrato da conferência", () => {
  it("conta que falhou, faltou ou veio estranha é 'não conferida', nunca zero", () => {
    expect(naoConferidos(lerRetrato([])).length).toBe(Object.keys(REGRAS).length);
    expect(naoConferidos(lerRetrato("quebrado")).length).toBe(Object.keys(REGRAS).length);
    const r = retrato({ cpf_repetido: null });
    expect(naoConferidos(r).map((i) => i.chave)).toEqual(["cpf_repetido"]);
    expect(achados(r)).toEqual([]);
  });
  it("só número que não bate e login de quem saiu viram aviso na Central", () => {
    const r = retrato({ login_de_desligado: 2, funcionario_sem_cpf: 27, venda_loja_grupo: 1 });
    expect(achados(r).length).toBe(3);
    expect(graves(r).map((i) => i.chave).toSorted()).toEqual(["login_de_desligado", "venda_loja_grupo"]);
  });
  it("a tela tem as mesmas conferências que o banco faz", () => {
    const sql = readFileSync("supabase/migrations/0384_conferencia_dos_dados.sql", "utf8");
    expect([...sql.matchAll(/^ {6}\('([a-z_]+)', \$q\$/gm)].map((m) => m[1]).toSorted()).toEqual(Object.keys(REGRAS).toSorted());
  });
  it("cada conferência aponta para uma tela que existe", () => {
    for (const r of Object.values(REGRAS)) expect(existsSync(`src/app/(app)${r.tela}/page.tsx`), r.tela).toBe(true);
  });
});
