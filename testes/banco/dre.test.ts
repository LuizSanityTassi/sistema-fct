import { describe, expect, it } from "vitest";
import { emTransacao, type Banco } from "../apoio/banco";

const EMPRESA = "EMPRESA DE TESTE";
/** Duas lojas com um mês antigo já gravado; a segunda sai da DRE depois, como foi com Itajaí e Blumenau. */
async function preparar(db: Banco) {
  const empresa = await db.empresa(EMPRESA);
  const [dentro, fora] = [await db.filial({ codigo: "TA1", empresa }), await db.filial({ codigo: "TA2", empresa })];
  const importacao = await db.valor("insert into public.dre_contabil_importacoes (empresa, arquivo, meses, filiais, valores) values ($1, 'antiga.xlsx', array['2026-03-01'::date], 2, 2) returning id", [EMPRESA]);
  await db.linhas("insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id) values ($1, $2, '2026-03-01', 'vendas', 1000, $4), ($1, $3, '2026-03-01', 'vendas', 500, $4)", [EMPRESA, dentro, fora, importacao]);
  await db.linhas("insert into public.dre_filiais_bloqueadas (branch_id, motivo) values ($1, 'teste')", [fora]);
  return { dentro, fora, contador: await db.usuario({ papel: "contador" }) };
}
const vendas = (db: Banco, filial: string) => db.valor<string | undefined>("select valor from public.dre_contabil where branch_id = $1 and linha = 'vendas' and competencia = '2026-03-01'", [filial]);
const planilha = (linhas: [string, number][]) => JSON.stringify(linhas.map(([branch_id, valor]) => ({ branch_id, competencia: "2026-03-01", linha: "vendas", valor })));

describe("DRE: filiais fora da DRE", () => {
  it("importar de novo um mês antigo troca as outras lojas e mantém o que estas tinham", () =>
    emTransacao(async (db) => {
      const { dentro, fora, contador } = await preparar(db);
      await db.como(contador, (u) => u.linhas("select public.dre_contabil_importar($1, 'planilha.xlsx', array['2026-03-01'::date], $2::jsonb)", [EMPRESA, planilha([[dentro, 1100], [fora, 777]])]));
      expect(Number(await vendas(db, dentro))).toBe(1100);
      expect(Number(await vendas(db, fora))).toBe(500);
    }));

  it("digitar valor numa delas é recusado com o motivo, e nada muda", () =>
    emTransacao(async (db) => {
      const { dentro, fora, contador } = await preparar(db);
      const lancar = (filial: string) => db.como(contador, (u) => u.linhas("select public.dre_contabil_lancar_manual($1, '2026-03-01', $2::jsonb)", [EMPRESA, JSON.stringify([{ branch_id: filial, linha: "vendas", valor: 900 }])]));
      await expect(lancar(fora)).rejects.toThrow("Fora da DRE, não recebe valor: TA2");
      expect(Number(await vendas(db, fora))).toBe(500);
      await lancar(dentro);
      expect(Number(await vendas(db, dentro))).toBe(900);
    }));

  it("apagar direto também não alcança essas linhas", () =>
    emTransacao(async (db) => {
      const { dentro, fora, contador } = await preparar(db);
      const apagou = await db.como(contador, (u) => u.atingiu("delete from public.dre_contabil where branch_id = any ($1::uuid[])", [[dentro, fora]]));
      expect(apagou).toBe(1);
      expect(Number(await vendas(db, fora))).toBe(500);
    }));
});
