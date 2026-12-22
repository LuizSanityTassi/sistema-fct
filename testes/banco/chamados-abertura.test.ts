import { describe, expect, it } from "vitest";
import { emTransacao } from "../apoio/banco";

const ABRIR = "insert into public.tickets (id, titulo, categoria, solicitante, branch_id) values ($1, 'Impressora parada', 'ti', $2, $3) returning id";

describe("abrir chamado com o código que a tela gerou", () => {
  it("o código vira o id do chamado e a segunda gravação bate na chave, para a mesma pessoa e para outra", () =>
    emTransacao(async (db) => {
      const [loja, outra] = [await db.filial(), await db.filial()];
      const [eu, colega] = [await db.usuario({ papel: "gerente", branchId: loja }), await db.usuario({ papel: "gerente", branchId: outra })];
      const pedido = crypto.randomUUID();
      expect(await db.como(eu, (c) => c.valor<string>(ABRIR, [pedido, eu.id, loja]))).toBe(pedido);
      await expect(db.como(eu, (c) => c.valor(ABRIR, [pedido, eu.id, loja]))).rejects.toMatchObject({ code: "23505" });
      await expect(db.como(colega, (c) => c.valor(ABRIR, [pedido, colega.id, outra]))).rejects.toMatchObject({ code: "23505" });
      expect(await db.numero("select count(*) from public.tickets where id = $1", [pedido])).toBe(1);
    }));
});
