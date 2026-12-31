import { describe, expect, it } from "vitest";
import { emTransacao, type Banco } from "../apoio/banco";

/** `dias` atrás de hoje: a ligação só olha os últimos 60 dias. */
const DIA = "(current_date - $2::int)";
const trier = (db: Banco, loja: string, atras: number, codigo: number, venda: number) =>
  db.linhas(`insert into public.vendas_vendedor_dia (branch_id, data, vendedor_codigo, vendedor_nome, atendimentos, venda, custo) values ($1, ${DIA}, $3, $4, 10, $5, 1)`, [loja, atras, codigo, `TRIER ${codigo}`, venda]);
const bunker = (db: Banco, loja: string, atras: number, vendedor: number, valor: number, codigo: string | null = null) =>
  db.linhas(`insert into public.crm_fidelizacao_dia (branch_id, data, cod_univend, vendedor_bunker, filial_codigo, vendedor_codigo, vendedor_nome, qtd_vendas, qtd_fidelizadas, valor_vendas) values ($1, ${DIA}, 1, $3, 'X', $5, $6, 10, 7, $4)`, [loja, atras, vendedor, valor, codigo, codigo ? `NOME COMPLETO ${codigo}` : `Vendedor ${vendedor} (Bunker)`]);
const ler = (db: Banco) => db.linhas("select distinct vendedor_bunker as b, vendedor_codigo as cod, vendedor_nome as nome from public.crm_fidelizacao_dia order by 1, 2");

describe("CRM: código novo do vendedor no Bunker (0387)", () => {
  it("liga quem vende igual em 3 dias, inclusive nos dias que não bateram, e o próximo dia já vem com o código", () =>
    emTransacao(async (db) => {
      const a = await db.filial();
      await bunker(db, a, 40, 500, 1, "71"); // o código antigo da mesma pessoa: de onde sai o nome completo
      for (const [d, v] of [[2, 1000], [3, 1500], [4, 800]]) {
        await trier(db, a, d, 71, v);
        await trier(db, a, d, 72, v * 3);
        await bunker(db, a, d, 900, v * 1.01);
      }
      await bunker(db, a, 5, 900, 333);
      expect(await db.como("servico", (c) => c.numero("select public.crm_religar_vendedores()"))).toBe(1);
      expect(await ler(db)).toEqual([{ b: 500, cod: "71", nome: "NOME COMPLETO 71" }, { b: 900, cod: "71", nome: "NOME COMPLETO 71" }]);
      expect(await db.linhas("select vendedor_codigo as cod from public.crm_vendedores_bunker() where vendedor_bunker = 900")).toEqual([{ cod: "71" }]);
      expect(await db.linhas("select sum(qtd_vendas)::int as q, sum(valor_vendas)::float as v from public.crm_fidelizacao_dia where vendedor_bunker = 900")).toEqual([{ q: 40, v: 3666 }]);
      expect(await db.linhas("select dias_iguais, linhas from private.crm_vendedores_ligados")).toEqual([{ dias_iguais: 3, linhas: 4 }]);
      expect(await db.como("servico", (c) => c.numero("select public.crm_religar_vendedores()"))).toBe(0);
    }));

  it("na dúvida não liga: poucos dias, duas pessoas parecidas ou venda de outra loja", () =>
    emTransacao(async (db) => {
      const [a, b] = [await db.filial(), await db.filial()];
      for (const d of [2, 3]) {
        await trier(db, a, d, 71, 1000 + d * 100); // só 2 dias
        await bunker(db, a, d, 901, 1000 + d * 100);
      }
      for (const d of [5, 6, 7, 8]) {
        await trier(db, a, d, 73, 2000); // duas pessoas iguais
        await trier(db, a, d, 74, 2005);
        await bunker(db, a, d, 902, 2000);
        await trier(db, b, d, 75, 4000 + d * 200); // bate, mas em outra loja
        await bunker(db, a, d, 903, 4000 + d * 200);
      }
      expect(await db.como("servico", (c) => c.numero("select public.crm_religar_vendedores()"))).toBe(0);
      expect((await ler(db)).every((l) => l.cod === null)).toBe(true);
    }));

  it("não troca quem já tem código e só quem importa o CRM pode chamar", () =>
    emTransacao(async (db) => {
      const a = await db.filial();
      for (const d of [2, 3, 4]) {
        await trier(db, a, d, 71, d * 1000);
        await bunker(db, a, d, 904, d * 1000, "99");
      }
      expect(await db.como("servico", (c) => c.numero("select public.crm_religar_vendedores()"))).toBe(0);
      expect((await ler(db)).map((l) => l.cod)).toEqual(["99"]);
      const gerente = await db.usuario({ papel: "gerente", branchId: a });
      await expect(db.como(gerente, (c) => c.numero("select public.crm_religar_vendedores()"))).rejects.toThrow(/Sem permissão/);
    }));
});
