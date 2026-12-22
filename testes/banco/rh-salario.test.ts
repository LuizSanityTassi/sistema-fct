import { describe, expect, it } from "vitest";
import { conexao, emTransacao, type Banco } from "../apoio/banco";

const HOJE = "(now() at time zone 'America/Sao_Paulo')::date";
/** O histórico, do mais antigo ao mais novo: valor, se começou hoje e se terminou hoje. */
const historico = async (db: Banco, pessoa: string) =>
  (await db.linhas<{ salario: string; comecou: boolean; terminou: boolean | null }>(`select salario, vigencia_inicio = ${HOJE} comecou, vigencia_fim = ${HOJE} terminou from public.employee_salaries where employee_id = $1 order by vigencia_inicio, vigencia_fim nulls last`, [pessoa])).map((l) => [Number(l.salario), l.comecou, l.terminou]);
const vigente = (db: Banco, pessoa: string) => db.numero("select salario from public.employee_current_salary where employee_id = $1", [pessoa]);
const definir = "select public.rh_definir_salario($1, $2, $3)";

describe("salário do funcionário", () => {
  it("o primeiro vale desde a admissão; o reajuste encerra o anterior e abre o novo hoje", () =>
    emTransacao(async (db) => {
      const pessoa = await db.funcionario({ branchId: await db.filial() });
      const rh = await db.usuario({ papel: "rh" });
      const mudar = (valor: number, admissao: string | null = null) => db.como(rh, (c) => c.valor<Record<string, unknown> | null>(definir, [pessoa, valor, admissao]));
      expect(await mudar(2000, "2025-03-10")).toMatchObject({ anterior: null, salario: 2000, vigencia_inicio: "2025-03-10" });
      expect(await mudar(2000)).toBeNull(); // igual ao vigente: nada muda
      expect(await mudar(2200.5)).toMatchObject({ anterior: 2000, salario: 2200.5 });
      expect(await historico(db, pessoa)).toEqual([[2000, false, true], [2200.5, true, null]]);
      expect(await db.linhas("select origem from public.employee_salaries where employee_id = $1 order by vigencia_inicio", [pessoa])).toEqual([{ origem: "Cadastro" }, { origem: "Alteração manual no cadastro" }]);
      expect(await vigente(db, pessoa)).toBe(2200.5);
    }));

  it("dois ajustes no mesmo dia: vale o último", () =>
    emTransacao(async (db) => {
      const rh = await db.usuario({ papel: "rh" });
      const loja = await db.filial();
      // várias pessoas, para o acerto não ser sorte da ordem das linhas
      for (let i = 0; i < 8; i++) {
        const pessoa = await db.funcionario({ branchId: loja });
        for (const v of [1000, 5000, 3000, 4000]) await db.como(rh, (c) => c.valor(definir, [pessoa, v, "2025-01-01"]));
        expect(await vigente(db, pessoa)).toBe(4000);
        expect(await db.numero("select count(*) from public.employee_salaries where employee_id = $1 and vigencia_fim is null", [pessoa])).toBe(1);
      }
    }));

  it("corrigir o salário de quem ainda vai ser admitido vale na hora e mantém a data da admissão", () =>
    emTransacao(async (db) => {
      const pessoa = await db.funcionario({ branchId: await db.filial() });
      const rh = await db.usuario({ papel: "rh" });
      const admissao = await db.valor<string>(`select (${HOJE} + 14)::text`);
      for (const v of [2000, 2200]) await db.como(rh, (c) => c.valor(definir, [pessoa, v, admissao]));
      expect(await vigente(db, pessoa)).toBe(2200);
      expect(await db.como(rh, (c) => c.valor(definir, [pessoa, 2200, admissao]))).toBeNull(); // já era esse: não repete no histórico
      expect(await db.linhas("select salario::float8 salario, vigencia_inicio::text inicio, vigencia_fim::text fim from public.employee_salaries where employee_id = $1 order by salario", [pessoa])).toEqual([
        { salario: 2000, inicio: admissao, fim: admissao },
        { salario: 2200, inicio: admissao, fim: null },
      ]);
    }));

  it("se o valor novo não couber, o salário de hoje continua valendo", () =>
    emTransacao(async (db) => {
      const pessoa = await db.funcionario({ branchId: await db.filial() });
      const rh = await db.usuario({ papel: "rh" });
      await db.como(rh, (c) => c.valor(definir, [pessoa, 2000, "2025-01-01"]));
      for (const ruim of [1e13, -1, null]) await expect(db.como(rh, (c) => c.valor(definir, [pessoa, ruim, null])), String(ruim)).rejects.toThrow();
      expect(await historico(db, pessoa)).toEqual([[2000, false, null]]);
    }));

  it("só administrador e RH mudam salário", () =>
    emTransacao(async (db) => {
      const loja = await db.filial({ regional: "Sul" });
      const pessoa = await db.funcionario({ branchId: loja });
      for (const d of [{ papel: "gerente", branchId: loja }, { papel: "coordenador", regional: "Sul" }, { papel: "diretor_compras" }, { papel: "financeiro" }] as const) {
        const u = await db.usuario(d);
        await expect(db.como(u, (c) => c.valor(definir, [pessoa, 9999, null])), d.papel).rejects.toThrow(/permissão/);
      }
      await expect(db.como(null, (c) => c.valor(definir, [pessoa, 9999, null]))).rejects.toThrow("permission denied");
      expect(await historico(db, pessoa)).toEqual([]);
      expect(await db.como(await db.usuario({ papel: "admin" }), (c) => c.valor(definir, [pessoa, 9999, null]))).toBeTruthy();
    }));

  it("duas pessoas mudando ao mesmo tempo não deixam dois salários em aberto", async () => {
    const [a, b] = [await conexao(), await conexao()];
    const empresa = await a.db.empresa();
    const pessoa = await a.db.funcionario({ branchId: await a.db.filial({ empresa }) });
    try {
      const rh = await a.db.usuario({ papel: "rh" });
      await a.db.linhas(`insert into public.employee_salaries (employee_id, salario, vigencia_inicio) values ($1, 1000, ${HOJE} - 30)`, [pessoa]);
      for (const c of [a, b]) await c.db.linhas("begin");
      await a.db.como(rh, (c) => c.valor(definir, [pessoa, 2000, null]));
      const segunda = b.db.como(rh, (c) => c.valor<{ anterior: number }>(definir, [pessoa, 3000, null]));
      await new Promise((r) => setTimeout(r, 150));
      await a.db.linhas("commit");
      expect((await segunda).anterior).toBe(2000);
      await b.db.linhas("commit");
      expect(await a.db.numero("select count(*) from public.employee_salaries where employee_id = $1 and vigencia_fim is null", [pessoa])).toBe(1);
      expect(await vigente(a.db, pessoa)).toBe(3000);
      await a.db.linhas("delete from auth.users where id = $1", [rh.id]);
    } finally {
      await b.db.linhas("rollback");
      await a.db.linhas("rollback");
      await a.db.linhas("delete from public.employees where id = $1", [pessoa]);
      await a.db.linhas("delete from public.branches where organization_id = $1", [empresa]);
      await a.db.linhas("delete from public.organizations where id = $1", [empresa]);
      await Promise.all([a.fechar(), b.fechar()]);
    }
  });
});
