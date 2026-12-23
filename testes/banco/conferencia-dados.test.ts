import { describe, expect, it } from "vitest";
import { type Banco, emTransacao } from "../apoio/banco";

type Item = { chave: string; quantidade: number | null; exemplos: string[]; erro: string | null };
const rodar = async (db: Banco) => {
  await db.como("servico", (s) => s.linhas("select public.conferencia_dados_rodar()"));
  const itens = await db.valor<Item[]>("select itens from public.conferencia_dados order by conferida_em desc, id limit 1");
  await db.linhas("delete from public.conferencia_dados");
  return Object.fromEntries(itens.map((i) => [i.chave, i]));
};

describe("conferência dos dados", () => {
  it("todas as contas rodam no banco de verdade", () =>
    emTransacao(async (db) => {
      const r = await rodar(db);
      expect(Object.values(r).filter((i) => i.erro)).toEqual([]);
      expect(Object.keys(r).length).toBe(20);
    }));

  it("acha a venda que não bate, o login de quem saiu e o CPF repetido, e não acusa o que está certo", () =>
    emTransacao(async (db) => {
      const antes = await rodar(db);
      const filial = await db.filial({ codigo: "F901" });
      const vender = async (dias: number, loja: number, vendedor: number) => {
        await db.linhas("insert into public.vendas_filial_dia (branch_id, data, venda) values ($1, (now() at time zone 'America/Sao_Paulo')::date - $2::int, $3)", [filial, dias, loja]);
        await db.linhas("insert into public.vendas_vendedor_dia (branch_id, data, vendedor_codigo, vendedor_nome, venda) values ($1, (now() at time zone 'America/Sao_Paulo')::date - $2::int, 1, 'Teste', $3)", [filial, dias, vendedor]);
      };
      await vender(2, 100, 100);
      await vender(3, 100, 60);
      const [a, b, saiu] = [await db.funcionario({ branchId: filial }), await db.funcionario({ branchId: filial }), await db.funcionario({ branchId: filial, status: "desligado" })];
      await db.linhas("update public.employees set cpf = case id when $1 then '111.444.777-35' else '11144477735' end where id in ($1, $2)", [a, b]);
      await db.usuario({ papel: "usuario", employeeId: saiu });
      await db.usuario({ papel: "usuario", employeeId: await db.funcionario({ branchId: filial, status: "desligado" }), ativo: false });
      const r = await rodar(db);
      const novos = (c: string) => r[c].quantidade! - antes[c].quantidade!;
      expect(novos("venda_loja_vendedor")).toBe(1);
      expect(r.venda_loja_vendedor.exemplos.some((e) => e.startsWith("F901 "))).toBe(true);
      expect(novos("login_de_desligado")).toBe(1);
      expect(novos("cpf_repetido")).toBe(1);
      expect(JSON.stringify(r)).not.toMatch(/11144477735|111\.444|Pessoa de teste/);
    }));

  it("não muda nada nos módulos: só guarda o retrato", () =>
    emTransacao(async (db) => {
      await db.como("servico", (s) => s.linhas("select public.conferencia_dados_rodar()"));
      const gravadas = await db.linhas("select relname from pg_stat_xact_user_tables where n_tup_ins + n_tup_upd + n_tup_del > 0");
      expect(gravadas.map((g) => g.relname)).toEqual(["conferencia_dados"]);
    }));

  it("só o administrador e o servidor rodam e leem, e ninguém grava pela API", () =>
    emTransacao(async (db) => {
      const admin = await db.usuario({ papel: "admin" });
      await db.como(admin, (c) => c.linhas("select public.conferencia_dados_rodar()"));
      expect(await db.como(admin, (c) => c.numero("select count(*) from public.conferencia_dados"))).toBeGreaterThan(0);
      await expect(db.como(admin, (c) => c.linhas("delete from public.conferencia_dados"))).rejects.toThrow("permission denied");
      for (const papel of ["ti", "financeiro", "gerente", "rh"] as const) {
        const u = await db.usuario({ papel });
        expect(await db.como(u, (c) => c.numero("select count(*) from public.conferencia_dados"))).toBe(0);
        await expect(db.como(u, (c) => c.linhas("select public.conferencia_dados_rodar()"))).rejects.toThrow("Só o administrador");
      }
      await expect(db.como(null, (c) => c.linhas("select public.conferencia_dados_rodar()"))).rejects.toThrow("permission denied");
    }));
});
