import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { emTransacao, type Banco } from "../apoio/banco";

const EMPRESA = "EMPRESA DE TESTE";
const MIGRACAO = fs.readFileSync("supabase/migrations/0330_dre_gravacoes.sql", "utf8");

/** Duas lojas da mesma empresa; a segunda fica fora da DRE. */
async function preparar(db: Banco) {
  const empresa = await db.empresa(EMPRESA);
  const [a, b, fora] = [await db.filial({ codigo: "TB1", empresa }), await db.filial({ codigo: "TB2", empresa }), await db.filial({ codigo: "TB3", empresa })];
  const importacao = await db.valor<string>("insert into public.dre_contabil_importacoes (empresa, arquivo, meses, filiais, valores) values ($1, 'antiga.xlsx', '{}', 2, 2) returning id", [EMPRESA]);
  const gravar = (filial: string, mes: string, linha: string, valor: number, extra: { manual?: boolean; origem?: string; formula?: string } = {}) =>
    db.linhas("insert into public.dre_contabil (empresa, branch_id, competencia, linha, valor, importacao_id, manual, origem, formula) values ($1, $2, ($3 || '-01')::date, $4, $5, $6, $7, $8, $9)", [
      EMPRESA, filial, mes, linha, valor, importacao, extra.manual ?? false, extra.origem ?? null, extra.formula ?? null,
    ]);
  const ficarFora = () => db.linhas("insert into public.dre_filiais_bloqueadas (branch_id, motivo) values ($1, 'teste')", [fora]);
  return { a, b, fora, gravar, ficarFora, contador: await db.usuario({ papel: "contador" }) };
}
const valor = async (db: Banco, filial: string, mes: string, linha: string) => {
  const linhas = await db.linhas<{ valor: string }>("select valor from public.dre_contabil where branch_id = $1 and competencia = ($2 || '-01')::date and linha = $3 order by valor", [filial, mes, linha]);
  return linhas.map((l) => Number(l.valor));
};
const lista = (valores: object[]) => JSON.stringify(valores);
const ultimaAuditoria = async (db: Banco) => (await db.linhas("select valor_anterior, valor_novo from public.audit_logs where entidade = 'dre_contabil' order by created_at desc, ctid desc limit 1"))[0];

describe("DRE: filiais fora dela mantêm o que tinham", () => {
  it("robô do Trier e “Preencher pelo Omie” trocam as outras e não apagam as de fora", () =>
    emTransacao(async (db) => {
      const { a, fora, gravar, ficarFora, contador } = await preparar(db);
      for (const [linha, v] of [["vendas", 100], ["custo_mercadoria", -60], ["devolucoes", -5], ["despesas_administrativas", -7]] as const) for (const f of [a, fora]) await gravar(f, "2026-10", linha, v);
      await ficarFora();
      const categoria = await db.valor("insert into public.fin_categorias (tipo, grupo, nome) values ('pagar', 'Teste', 'Aluguel') returning id");
      for (const f of [a, fora]) await db.linhas("insert into public.fin_lancamentos (data, competencia, branch_id, categoria_id, tipo, valor) values ('2026-10-05', '2026-10', $1, $2, 'pagar', 900)", [f, categoria]);

      await db.como("servico", async (c) => {
        await c.linhas("select public.dre_receita_trier_gravar('2026-10-01', $1::jsonb, 'teste')", [lista([a, fora].map((branch_id) => ({ branch_id, valor: 300, custo: 200 })))]);
        await c.linhas("select public.dre_devolucoes_trier_gravar('2026-10-01', $1::jsonb, 'teste')", [lista([a, fora].map((branch_id) => ({ branch_id, valor: 9, custo: 4 })))]);
      });
      await db.como(contador, (c) => c.linhas("select public.dre_contabil_preencher_omie('2026-10-01')"));

      const tudo = (f: string) => Promise.all(["vendas", "custo_mercadoria", "devolucoes", "despesas_administrativas"].map((l) => valor(db, f, "2026-10", l)));
      expect(await tudo(a)).toEqual([[300], [-200], [-9], [-900]]);
      expect(await tudo(fora)).toEqual([[100], [-60], [-5], [-7]]);
    }));
});

describe("DRE: lançar vários meses de uma vez", () => {
  const enviar = (db: Banco, quem: Awaited<ReturnType<typeof preparar>>["contador"], filial: string) =>
    db.como(quem, (c) =>
      c.numero("select public.dre_contabil_lancar_manual_meses($1, $2::jsonb)", [EMPRESA, lista(["2026-09-01", "2026-10-01"].map((competencia) => ({ competencia, branch_id: filial, linha: "vendas", valor: 700, formula: "500+200" })))]),
    );

  it("grava todos os meses, com a conta digitada", () =>
    emTransacao(async (db) => {
      const { a, contador } = await preparar(db);
      expect(await enviar(db, contador, a)).toBe(2);
      expect([await valor(db, a, "2026-09", "vendas"), await valor(db, a, "2026-10", "vendas")]).toEqual([[700], [700]]);
      expect(await db.numero("select count(*) from public.dre_contabil where branch_id = $1 and manual and formula = '500+200'", [a])).toBe(2);
    }));

  it("com um dos meses travado, nenhum muda", () =>
    emTransacao(async (db) => {
      const { a, gravar, contador } = await preparar(db);
      await gravar(a, "2026-09", "vendas", 10);
      await db.linhas("insert into public.contabil_meses_travados (competencia) values ('2026-10-01') on conflict do nothing");
      await expect(enviar(db, contador, a)).rejects.toThrow(/travad/);
      expect([await valor(db, a, "2026-09", "vendas"), await valor(db, a, "2026-10", "vendas")]).toEqual([[10], []]);
    }));

  it("quem não lança a DRE não passa", () =>
    emTransacao(async (db) => {
      const { a } = await preparar(db);
      await expect(enviar(db, await db.usuario({ papel: "gerente" }), a)).rejects.toThrow(/lançam a DRE/);
      await expect(db.como(null, (c) => c.linhas("select public.dre_contabil_lancar_manual_meses('X', '[]')"))).rejects.toThrow(/permission denied/);
    }));
});

describe("DRE: rateio sem item repetido", () => {
  const ratear = (db: Banco, item: string, mes = "2026-10") => db.linhas("insert into public.dre_contabil_rateios (empresa, competencia, item, linha, valor) values ($1, ($2 || '-01')::date, $3, 'impostos_vendas', -10)", [EMPRESA, mes, item]);

  it("“ICMS” e “icms ” no mesmo mês são o mesmo item; em outro mês, não", () =>
    emTransacao(async (db) => {
      await ratear(db, "ICMS");
      await ratear(db, "icms", "2026-11");
      await expect(ratear(db, "icms ")).rejects.toThrow(/dre_rateio_item_unico/);
    }));

  it("a migração não quebra se já houver repetidos, e cria a trava quando eles saem", () =>
    emTransacao(async (db) => {
      const existe = () => db.numero("select count(*) from pg_indexes where indexname = 'dre_rateio_item_unico'");
      await db.linhas("drop index public.dre_rateio_item_unico");
      await ratear(db, "ICMS");
      await ratear(db, "Icms");
      await db.linhas(MIGRACAO);
      expect(await existe()).toBe(0);
      await db.linhas("delete from public.dre_contabil_rateios where item = 'Icms'");
      await db.linhas(MIGRACAO);
      expect(await existe()).toBe(1);
    }));
});

describe("DRE: o robô do Trier e o que foi digitado", () => {
  const receita = (db: Banco, filiais: string[]) =>
    db.como("servico", (c) => c.valor<Record<string, unknown>>("select public.dre_receita_trier_gravar('2026-10-01', $1::jsonb, 'teste')", [lista(filiais.map((branch_id) => ({ branch_id, valor: 300, custo: 200 })))]));
  const devolucoes = (db: Banco, filiais: string[]) =>
    db.como("servico", (c) => c.valor<Record<string, unknown>>("select public.dre_devolucoes_trier_gravar('2026-10-01', $1::jsonb, 'teste')", [lista(filiais.map((branch_id) => ({ branch_id, valor: 9 })))]));

  it("hoje o número do Trier vale, e a auditoria guarda o que estava antes", () =>
    emTransacao(async (db) => {
      const { a, b, gravar } = await preparar(db);
      await gravar(a, "2026-10", "vendas", 1234.5, { manual: true, formula: "1000+234,5" });
      await gravar(b, "2026-10", "custo_mercadoria", -80);
      expect(await receita(db, [a, b])).toMatchObject({ linhas: 2, trocados: 2, mantidos: 0 });
      expect([await valor(db, a, "2026-10", "vendas"), await valor(db, b, "2026-10", "custo_mercadoria")]).toEqual([[300], [-200]]);
      expect((await ultimaAuditoria(db)).valor_anterior).toEqual({
        competencia: "2026-10-01",
        trocados: [
          { empresa: EMPRESA, filial: "TB1", linha: "vendas", valor: 1234.5, digitado: true, conta: "1000+234,5" },
          { empresa: EMPRESA, filial: "TB2", linha: "custo_mercadoria", valor: -80, digitado: false, conta: null },
        ],
      });

      // reler só troca Trier por Trier: não há o que guardar
      expect(await receita(db, [a, b])).toMatchObject({ trocados: 0 });
      expect((await ultimaAuditoria(db)).valor_anterior).toBeNull();
    }));

  it("com a chave ligada, a célula digitada fica e só as outras recebem o Trier", () =>
    emTransacao(async (db) => {
      const { a, b, gravar } = await preparar(db);
      await gravar(a, "2026-10", "vendas", 1234.5, { manual: true });
      await gravar(a, "2026-10", "devolucoes", -1, { manual: true });
      await gravar(b, "2026-10", "vendas", 50, { manual: true, origem: "trier" });
      await db.linhas(`insert into public.sistema_config (chave, valor) values ('recurso_dre_digitado_vale_sobre_trier', '{"ligado": true}')`);
      expect(await receita(db, [a, b])).toMatchObject({ linhas: 1, trocados: 0, mantidos: 1 });
      expect(await devolucoes(db, [a, b])).toMatchObject({ linhas: 1, trocados: 0, mantidos: 1 });
      const de = (f: string) => Promise.all(["vendas", "custo_mercadoria", "devolucoes"].map((l) => valor(db, f, "2026-10", l)));
      expect([await de(a), await de(b)]).toEqual([[[1234.5], [-200], [-1]], [[300], [-200], [-9]]]);
    }));
});
