import { describe, expect, it } from "vitest";
import { emTransacao } from "../apoio/banco";

const [A, B] = ["2000000000015", "2000000000022"];
const GRAVAR = "update public.employees set codigo_cracha = $2 where id = $1";

describe("código do crachá no banco", () => {
  it("é um por pessoa, mesmo em outra filial ou de quem já saiu, e só aceita 13 números", () =>
    emTransacao(async (db) => {
      const empresa = await db.empresa();
      const [loja, outra] = [await db.filial({ empresa }), await db.filial({ empresa })];
      const [ana, bia] = [await db.funcionario({ branchId: loja, status: "desligado" }), await db.funcionario({ branchId: outra })];
      const rh = await db.usuario({ papel: "rh" });
      const gravar = (id: string, codigo: string | null) => db.como(rh, (c) => c.atingiu(GRAVAR, [id, codigo]));
      expect(await gravar(ana, A)).toBe(1);
      await expect(gravar(bia, A)).rejects.toThrow("employees_codigo_cracha_key");
      await expect(gravar(bia, "123")).rejects.toThrow("employees_codigo_cracha_check");
      expect(await gravar(bia, B)).toBe(1);
      expect([await gravar(ana, null), await gravar(bia, null)]).toEqual([1, 1]);
    }));

  it("só administrador e RH leem o código; o gerente vê a pessoa, mas não o crachá, e não grava", () =>
    emTransacao(async (db) => {
      const loja = await db.filial({ empresa: await db.empresa() });
      const pessoa = await db.funcionario({ branchId: loja });
      await db.linhas(GRAVAR, [pessoa, A]);
      const ficha = async (papel: "admin" | "rh" | "gerente") =>
        db.como(await db.usuario({ papel, branchId: loja }), (c) => c.valor<Record<string, unknown> | null>("select public.rh_dados_pessoais($1)", [pessoa]));
      expect([(await ficha("admin"))?.codigo_cracha, (await ficha("rh"))?.codigo_cracha]).toEqual([A, A]);
      expect(await ficha("gerente")).not.toHaveProperty("codigo_cracha");
      const gerente = await db.usuario({ papel: "gerente", branchId: loja });
      await expect(db.como(gerente, (c) => c.linhas("select codigo_cracha from public.employees"))).rejects.toThrow("permission denied");
      expect(await db.como(gerente, (c) => c.atingiu(GRAVAR, [pessoa, B]))).toBe(0);
    }));
});
