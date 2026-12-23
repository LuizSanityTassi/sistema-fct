import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

const marcar = (db: Banco, func: string, quando: string, anulada = false) =>
  db.linhas("insert into public.ponto_marcacoes (employee_id, branch_id, momento, tipo, metodo, anulada) select id, ponto_filial_id, $2, 'entrada', 'relogio_pin', $3 from public.employees where id = $1", [func, quando, anulada]);
const fechamento = (db: Banco, filial: string, status = "fechado", competencia = "2026-10-01") =>
  db.linhas("insert into public.ponto_fechamentos (competencia, branch_id, status) values ($1, $2, $3)", [competencia, filial, status]);
/** Só as filiais do teste (a cópia do banco pode ter outras). */
const faltam = async (db: Banco, quem: Usuario, filiais: string[], mes = "2026-10-01") =>
  (await db.como(quem, (c) => c.linhas<{ branch_id: string }>("select branch_id from public.ponto_filiais_a_fechar($1)", [mes]))).map((l) => filiais.indexOf(l.branch_id)).filter((i) => i >= 0).sort();

describe("ponto_filiais_a_fechar", () => {
  it("cada filial com marcação conta até ela mesma fechar", () =>
    emTransacao(async (db) => {
      const filiais = [await db.filial(), await db.filial(), await db.filial(), await db.filial()];
      for (const f of filiais.slice(0, 3)) await marcar(db, await db.funcionario({ branchId: f }), "2026-10-15T12:00:00Z");
      const rh = await db.usuario({ papel: "rh" });
      expect(await faltam(db, rh, filiais)).toEqual([0, 1, 2]);
      await fechamento(db, filiais[0]);
      await fechamento(db, filiais[1], "reaberto");
      expect(await faltam(db, rh, filiais)).toEqual([1, 2]);
      await fechamento(db, filiais[2], "fechado", "2026-09-01"); // outro mês não vale
      expect(await faltam(db, await db.usuario({ papel: "admin" }), filiais)).toEqual([1, 2]);
    }));

  it("marcação anulada não conta, e o mês é o de São Paulo", () =>
    emTransacao(async (db) => {
      const filiais = [await db.filial(), await db.filial(), await db.filial(), await db.filial()];
      const marca = async (filial: string, quando: string, anulada = false) => marcar(db, await db.funcionario({ branchId: filial }), quando, anulada);
      await marca(filiais[0], "2026-10-15T12:00:00Z", true);
      await marca(filiais[1], "2026-10-01T02:59:59Z"); // 30/09 às 23:59
      await marca(filiais[2], "2026-10-01T03:00:00Z"); // 01/10 à 0:00
      await marca(filiais[3], "2026-11-01T02:59:59Z"); // 31/10 às 23:59
      expect(await faltam(db, await db.usuario({ papel: "rh" }), filiais)).toEqual([2, 3]);
    }));

  it("a filial é a do ponto da pessoa, a mesma da tela de Fechamento", () =>
    emTransacao(async (db) => {
      const filiais = [await db.filial(), await db.filial()];
      const func = await db.funcionario({ branchId: filiais[0] });
      await db.linhas("update public.employees set ponto_branch_id = $2 where id = $1", [func, filiais[1]]);
      await marcar(db, func, "2026-10-15T12:00:00Z");
      const rh = await db.usuario({ papel: "rh" });
      const naTela = await db.como(rh, (c) => c.valor<string>("select branch_id from public.ponto_equipe(null, null, null, array[$1]::uuid[], true)", [func]));
      expect(filiais.indexOf(naTela)).toBe(1);
      expect(await faltam(db, rh, filiais)).toEqual([1]);
    }));

  it("só administrador e RH chamam", () =>
    emTransacao(async (db) => {
      const filial = await db.filial();
      for (const papel of ["gerente", "ti", "financeiro", "usuario"] as const) {
        const u = await db.usuario({ papel, branchId: filial });
        await expect(db.como(u, (c) => c.linhas("select * from public.ponto_filiais_a_fechar('2026-10-01')"))).rejects.toThrow("Só Administrador e RH");
      }
      await expect(db.como(null, (c) => c.linhas("select * from public.ponto_filiais_a_fechar('2026-10-01')"))).rejects.toThrow(/permission denied/);
    }));
});
