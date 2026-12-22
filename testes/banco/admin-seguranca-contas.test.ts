import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { emTransacao, type Banco } from "../apoio/banco";

/** Conta nova no serviço de login, como a que nasce por fora do convite do portal. */
async function contaNova(db: Banco) {
  const id = randomUUID();
  await db.linhas("insert into auth.users (id, email, aud, role, raw_user_meta_data) values ($1, $2, 'authenticated', 'authenticated', '{\"nome\": \"Conta nova\"}')", [id, `${id}@teste.local`]);
  return { id, papel: "usuario" as const };
}

describe("conta criada fora do convite", () => {
  it("nasce desativada, com o papel mais simples, e ninguém a libera sozinho", () =>
    emTransacao(async (db) => {
      const nova = await contaNova(db);
      expect(await db.linhas("select nome, papel, ativo, branch_id from public.profiles where id = $1", [nova.id])).toEqual([{ nome: "Conta nova", papel: "usuario", ativo: false, branch_id: null }]);
      await db.como(nova, (c) => c.linhas("update public.profiles set ativo = true, papel = 'admin' where id = $1", [nova.id]));
      expect(await db.linhas("select papel, ativo from public.profiles where id = $1", [nova.id])).toEqual([{ papel: "usuario", ativo: false }]);
    }));

  it("o administrador libera a conta pelo convite, e ela passa a valer", () =>
    emTransacao(async (db) => {
      const [admin, filial] = [await db.usuario({ papel: "admin" }), await db.filial()];
      const nova = await contaNova(db);
      const veLoja = () => db.como(nova, (c) => c.valor("select private.pode_ver_filial($1)", [filial]));
      expect(await db.como(admin, (c) => c.atingiu("update public.profiles set papel = 'gerente', branch_id = $2 where id = $1", [nova.id, filial]))).toBe(1);
      expect(await veLoja()).toBe(false);
      await db.como(admin, (c) => c.linhas("update public.profiles set ativo = true where id = $1", [nova.id]));
      expect(await veLoja()).toBe(true);
    }));
});
