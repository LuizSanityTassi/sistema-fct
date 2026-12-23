// O mesmo número em telas diferentes: painel, vendas por filial, vendedores, DRE, orçamento, lançamentos e banco de horas.
import { expect, describe, it } from "vitest";
import { emTransacao } from "../apoio/banco";

const [DE, ATE] = ["2026-09-01", "2026-10-31"];

describe("vendas: o total é um só", () => {
  it("por filial, por dia, por mês e o que o Trier mandou; vendedores só diferem no e-commerce do televendas", () =>
    emTransacao(async (db) => {
      for (const t of ["vendas_filial_dia", "vendas_vendedor_dia", "vendas_grupo_dia"]) await db.linhas(`delete from public.${t} where data between $1 and $2`, [DE, ATE]);
      const lojas = [await db.filial({ codigo: "F911", regional: "Sul" }), await db.filial({ codigo: "F912", regional: "Norte" })];
      await db.linhas("insert into public.vendas_televendas_vendedores (vendedor_codigo, nome, equipe) values (99001, 'Tele de teste', 'Cidade de teste')");
      for (const [i, loja] of lojas.entries())
        for (const [j, dia] of ["2026-09-30", "2026-10-01", "2026-10-15"].entries()) {
          const balcao = 1000.1 * (i + 1) + j;
          await db.linhas("insert into public.vendas_filial_dia (branch_id, data, venda, atendimentos) values ($1, $2, $3, 12)", [loja, dia, balcao + 200.05]);
          await db.linhas("insert into public.vendas_vendedor_dia (branch_id, data, vendedor_codigo, vendedor_nome, venda, atendimentos) values ($1, $2, $3, 'Balcão', $4, 10)", [loja, dia, 98001 + i, balcao]);
          await db.linhas("insert into public.vendas_vendedor_dia (branch_id, data, vendedor_codigo, vendedor_nome, venda, atendimentos, ecom_venda, ecom_atendimentos) values ($1, $2, 99001, 'Tele', 200.05, 2, 50, 1)", [loja, dia]);
        }
      const admin = await db.usuario({ papel: "admin" });
      const total = (sql: string) => db.como(admin, (c) => c.numero(sql, [DE, ATE]));
      const bruto = await total("select sum(venda) from public.vendas_filial_dia where data between $1 and $2");
      expect(bruto).toBeGreaterThan(9000);
      expect(await total("select sum(venda) from public.vendas_filiais($1, $2)")).toBeCloseTo(bruto, 2);
      expect(await total("select sum(venda) from public.vendas_serie($1, $2, 'dia')")).toBeCloseTo(bruto, 2);
      expect(await total("select sum(venda) from public.vendas_serie($1, $2, 'mes')")).toBeCloseTo(bruto, 2);
      expect(await total("select sum(venda) from public.vendas_vendedores_periodo($1, $2)")).toBeCloseTo(bruto - 6 * 50, 2);
    }));
});

describe("financeiro: DRE, orçamento, resumo por filial e lançamentos somam o mesmo", () => {
  it("por mês fechado, no total e numa filial só, para cada papel que vê o financeiro", () =>
    emTransacao(async (db) => {
      await db.linhas("delete from public.fin_lancamentos where competencia = '2026-10'");
      const lojas = [await db.filial(), await db.filial()];
      const categoria = (tipo: string, nome: string) => db.valor<string>("insert into public.fin_categorias (tipo, grupo, nome) values ($1::public.fin_tipo, 'Teste', $2) returning id", [tipo, nome]);
      const [aluguel, energia, venda] = [await categoria("pagar", "Aluguel T"), await categoria("pagar", "Energia T"), await categoria("receber", "Venda T")];
      for (const [loja, cat, tipo, valor, dia] of [[0, aluguel, "pagar", 900.33, "05"], [0, energia, "pagar", 100.01, "31"], [1, aluguel, "pagar", 700, "01"], [1, venda, "receber", 5000.5, "15"]] as const)
        await db.linhas("insert into public.fin_lancamentos (data, competencia, branch_id, categoria_id, tipo, valor) values ($1, '2026-10', $2, $3, $4::public.fin_tipo, $5)", [`2026-10-${dia}`, lojas[loja], cat, tipo, valor]);
      for (const papel of ["admin", "financeiro"] as const) {
        const u = await db.usuario({ papel });
        for (const filiais of [null, [lojas[0]]]) {
          const soma = (de: string) => db.como(u, async (c) => Object.fromEntries((await c.linhas(`select tipo::text, sum(total)::text as total from ${de} group by tipo order by tipo`, [filiais])).map((l) => [l.tipo, Number(l.total)])));
          const dre = await soma("public.fin_dre('2026-10', '2026-10', $1::uuid[])");
          expect(dre.pagar).toBeCloseTo(filiais ? 1000.34 : 1700.34, 2);
          expect(await soma("public.fin_resumo_unidades('2026-10', '2026-10', $1::uuid[])")).toEqual(dre);
          expect(await soma("public.fin_totais(p_de => '2026-10-01', p_ate => '2026-10-31', p_branches => $1::uuid[])")).toEqual(dre);
          expect(await soma("public.fin_diario('2026-10-01', '2026-10-31', $1::uuid[])")).toEqual(dre);
        }
      }
    }));
});

describe("ponto: o banco de horas recebe o saldo do espelho fechado", () => {
  it("fechar, reabrir e fechar de novo deixa um lançamento só, igual ao último espelho", () =>
    emTransacao(async (db) => {
      const filial = await db.filial();
      const pessoas = [await db.funcionario({ branchId: filial }), await db.funcionario({ branchId: filial })];
      const [rh, admin] = [await db.usuario({ papel: "rh" }), await db.usuario({ papel: "admin" })];
      const fechar = (minutos: number[]) =>
        db.como(rh, (c) =>
          c.valor<string>("select public.ponto_fechar_mes(p_competencia => '2026-10-01', p_branch => $1, p_resumo => '{}', p_saldos => $2)", [filial, JSON.stringify(pessoas.map((employee_id, i) => ({ employee_id, minutos: minutos[i] })))]),
        );
      const banco = () => db.linhas("select employee_id, count(*)::int as vezes, sum(minutos)::int as minutos from public.ponto_banco_movimentos where employee_id = any($1) group by 1 order by array_position($1, employee_id)", [pessoas]);
      const id = await fechar([60, -25]);
      expect(await banco()).toEqual([{ employee_id: pessoas[0], vezes: 1, minutos: 60 }, { employee_id: pessoas[1], vezes: 1, minutos: -25 }]);
      await db.como(admin, (c) => c.linhas("select public.ponto_reabrir_mes($1, 'Teste')", [id]));
      expect(await banco()).toEqual([]);
      await fechar([40, -25]);
      expect(await banco()).toEqual([{ employee_id: pessoas[0], vezes: 1, minutos: 40 }, { employee_id: pessoas[1], vezes: 1, minutos: -25 }]);
    }));
});
