import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

async function preparar(db: Banco) {
  const [a, b] = [await db.filial(), await db.filial()];
  const quem = {
    escritorio: await db.usuario({ papel: "usuario" }),
    gerenteA: await db.usuario({ papel: "gerente", branchId: a }),
    gerenteB: await db.usuario({ papel: "gerente", branchId: b }),
    lider: await db.usuario({ papel: "lider_loja", branchId: a }),
    colaborador: await db.usuario({ papel: "usuario", branchId: a }),
    relogio: await db.usuario({ papel: "relogio", branchId: a }),
    desativado: await db.usuario({ papel: "gerente", branchId: a, ativo: false }),
    financeiro: await db.usuario({ papel: "financeiro" }),
    ti: await db.usuario({ papel: "ti" }),
    rh: await db.usuario({ papel: "rh" }),
    admin: await db.usuario({ papel: "admin" }),
  };
  const abrir = async (categoria: string, filial: string | null) => {
    const id = await db.valor<string>("insert into public.tickets (titulo, descricao, categoria, solicitante, branch_id) values ('Chamado de teste', 'Texto', $1::public.ticket_category, $2, $3) returning id", [categoria, quem.escritorio.id, filial]);
    await db.linhas("insert into public.ticket_comments (ticket_id, author_id, comentario) values ($1, $2, 'Comentário')", [id, quem.escritorio.id]);
    return id;
  };
  const ve = async (u: Usuario, ticket: string) =>
    db.como(u, async (c) => [await c.numero("select count(*) from public.tickets where id = $1", [ticket]), await c.numero("select count(*) from public.ticket_comments where ticket_id = $1", [ticket])].join("+"));
  return { a, b, quem, abrir, ve };
}

describe("quem vê um chamado", () => {
  it("sem unidade: só quem abriu, o setor que atende, TI e administrador, no chamado e nos comentários", () =>
    emTransacao(async (db) => {
      const { quem, abrir, ve } = await preparar(db);
      const chamado = await abrir("financeiro", null);
      const visto: Record<string, string> = {};
      for (const [nome, u] of Object.entries(quem)) visto[nome] = await ve(u, chamado);
      expect(visto).toEqual({
        escritorio: "1+1", financeiro: "1+1", ti: "1+1", admin: "1+1",
        gerenteA: "0+0", gerenteB: "0+0", lider: "0+0", colaborador: "0+0", relogio: "0+0", desativado: "0+0", rh: "0+0",
      });
    }));

  it("com unidade: a loja continua vendo os dela, e só os dela", () =>
    emTransacao(async (db) => {
      const { a, quem, abrir, ve } = await preparar(db);
      const chamado = await abrir("ti", a);
      expect([await ve(quem.gerenteA, chamado), await ve(quem.lider, chamado), await ve(quem.gerenteB, chamado), await ve(quem.relogio, chamado), await ve(quem.desativado, chamado)]).toEqual(["1+1", "1+1", "0+0", "0+0", "0+0"]);
    }));

  it("de manutenção: RH e Financeiro não veem o da loja, só o que abriram", () =>
    emTransacao(async (db) => {
      const { a, quem, abrir, ve } = await preparar(db);
      const chamado = await abrir("manutencao", a);
      expect([await ve(quem.rh, chamado), await ve(quem.financeiro, chamado), await ve(quem.gerenteA, chamado), await ve(quem.ti, chamado)]).toEqual(["0+0", "0+0", "1+1", "1+1"]);
    }));

  it("chamado de RH não aparece para a loja nem para a TI", () =>
    emTransacao(async (db) => {
      const { a, quem, abrir, ve } = await preparar(db);
      const chamado = await abrir("rh", a);
      expect([await ve(quem.gerenteA, chamado), await ve(quem.ti, chamado), await ve(quem.rh, chamado), await ve(quem.escritorio, chamado)]).toEqual(["0+0", "0+0", "1+1", "1+1"]);
    }));
});
