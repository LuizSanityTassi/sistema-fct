import { describe, expect, it } from "vitest";
import { emTransacao } from "../apoio/banco";

describe("dados do sócio da empresa", () => {
  it("ninguém lê pela tabela; pela função, só administrador e RH", () =>
    emTransacao(async (db) => {
      const empresa = await db.empresa();
      await db.linhas("update public.organizations set socio_nome = 'Sócio de Teste', socio_cpf = '00000000000' where id = $1", [empresa]);
      const pela = async (papel: Parameters<typeof db.usuario>[0]["papel"]) => {
        const u = await db.usuario({ papel });
        await expect(db.como(u, (c) => c.linhas("select socio_cpf from public.organizations where id = $1", [empresa]))).rejects.toThrow("permission denied");
        return (await db.como(u, (c) => c.linhas("select * from public.rh_socio_da_empresa($1)", [empresa]))).length;
      };
      expect([await pela("admin"), await pela("coordenadora_rh_dp"), await pela("rh"), await pela("financeiro"), await pela("gerente"), await pela("usuario"), await pela("relogio")]).toEqual([1, 1, 1, 0, 0, 0, 0]);
    }));

  it("o nome da empresa continua aberto para as telas, e o administrador continua editando", () =>
    emTransacao(async (db) => {
      const empresa = await db.empresa("Empresa X");
      const [admin, usuario] = [await db.usuario({ papel: "admin" }), await db.usuario({ papel: "usuario" })];
      expect(await db.como(usuario, (c) => c.valor("select nome_fantasia from public.organizations where id = $1", [empresa]))).toBe("Empresa X");
      expect(await db.como(admin, (c) => c.atingiu("update public.organizations set nome_fantasia = 'Empresa Y' where id = $1", [empresa]))).toBe(1);
      expect(await db.como(usuario, (c) => c.atingiu("update public.organizations set nome_fantasia = 'Z' where id = $1", [empresa]))).toBe(0);
    }));

  it("toda coluna, menos as duas do sócio, pode ser lida por quem está logado", () =>
    emTransacao(async (db) => {
      const fechadas = await db.linhas<{ column_name: string }>(
        "select column_name from information_schema.columns c where table_schema = 'public' and table_name = 'organizations' and not has_column_privilege('authenticated', 'public.organizations', c.column_name, 'select') order by 1",
      );
      expect(fechadas.map((l) => l.column_name)).toEqual(["socio_cpf", "socio_nome"]);
    }));
});
