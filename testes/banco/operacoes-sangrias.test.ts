import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

async function preparar(db: Banco) {
  const [a, b] = [await db.filial(), await db.filial()];
  const conta = async () => db.valor<string>("insert into public.fin_contas_bancarias (apelido, aceita_sangria) values ('Banco ' || gen_random_uuid(), true) returning id");
  const [banco, outroBanco] = [await conta(), await conta()];
  const quem = {
    financeiro: await db.usuario({ papel: "financeiro" }),
    contador: await db.usuario({ papel: "contador" }),
    gerenteA: await db.usuario({ papel: "gerente", branchId: a }),
    lojaA: await db.usuario({ papel: "usuario", branchId: a }),
    colegaA: await db.usuario({ papel: "usuario", branchId: a }),
    gerenteB: await db.usuario({ papel: "gerente", branchId: b }),
    ti: await db.usuario({ papel: "ti" }),
  };
  /** Sangrias prontas, sem o carimbo do cadastro (que só deixa entrar "a conferir", uma pessoa por vez). */
  const semear = async (filial: string, quantas: number, situacao: string, valor: number, mais: { conta?: string; dia?: string } = {}) => {
    await db.linhas("alter table public.caixa_sangrias disable trigger user");
    await db.linhas(
      "insert into public.caixa_sangrias (branch_id, conta_id, conta_apelido, data_retirada, data_deposito, valor, situacao) select $1, $2, 'Banco', $6::date, $6::date, $3, $4 from generate_series(1, $5::int)",
      [filial, mais.conta ?? banco, valor, situacao, quantas, mais.dia ?? "2026-11-10"],
    );
    await db.linhas("alter table public.caixa_sangrias enable trigger user");
  };
  const totais = (u: Usuario | null, filial: string | null = null, conta: string | null = null) =>
    db.como(u, async (c) => {
      const linhas = await c.linhas<{ situacao: string; qtd: string; valor: string }>("select * from public.sangrias_totais('2026-11-01', '2026-11-30', $1, $2)", [filial, conta]);
      return Object.fromEntries(linhas.map((l) => [l.situacao, `${l.qtd} = ${Number(l.valor).toFixed(2)}`]));
    });
  return { a, b, banco, outroBanco, quem, semear, totais };
}

describe("totais das sangrias no banco", () => {
  it("somam todas as do período, com os filtros da tela, e cada um soma só o que vê", () =>
    emTransacao(async (db) => {
      const { a, b, outroBanco, quem, semear, totais } = await preparar(db);
      await semear(a, 1200, "pendente", 1);
      await semear(a, 2, "conferida", 10.1);
      await semear(a, 1, "conferida", 300, { conta: outroBanco });
      await semear(a, 5, "conferida", 999, { dia: "2026-12-01" });
      await semear(b, 1, "cancelada", 5);
      const daRede = { pendente: "1200 = 1200.00", conferida: "3 = 320.20", cancelada: "1 = 5.00" };
      const daLojaA = { pendente: "1200 = 1200.00", conferida: "3 = 320.20" };
      expect(await totais(quem.financeiro)).toEqual(daRede);
      expect(await totais(quem.contador)).toEqual(daRede);
      expect(await totais(quem.financeiro, a)).toEqual(daLojaA);
      expect(await totais(quem.financeiro, null, outroBanco)).toEqual({ conferida: "1 = 300.00" });
      expect(await totais(quem.gerenteA)).toEqual(daLojaA);
      expect(await totais(quem.lojaA)).toEqual(daLojaA);
      expect(await totais(quem.gerenteB)).toEqual({ cancelada: "1 = 5.00" });
      expect(await totais(quem.gerenteB, a)).toEqual({});
      expect(await totais(quem.ti)).toEqual({});
      await expect(totais(null)).rejects.toThrow(/permission denied/);
    }));
});

describe("cadastro da sangria pela loja", () => {
  const cadastrar = (db: Banco, u: Usuario, filial: string, conta: string) =>
    db.como(u, (c) => c.valor<string>("insert into public.caixa_sangrias (branch_id, conta_id, conta_apelido, data_retirada, data_deposito, valor) values ($1, $2, '', '2026-11-10', '2026-11-10', 100) returning id", [filial, conta]));

  it("registrar o mesmo comprovante duas vezes não repete nem dá erro", () =>
    emTransacao(async (db) => {
      const { a, banco, quem } = await preparar(db);
      const id = await cadastrar(db, quem.lojaA, a, banco);
      const registrar = (u: Usuario) =>
        db.como(u, (c) =>
          c.atingiu("insert into public.sangria_anexos (sangria_id, nome, storage_path, mime, tamanho, enviado_por) values ($1, 'comprovante.pdf', $2, 'application/pdf', 10, $3) on conflict (storage_path) do nothing", [id, `sangrias/${id}/x.pdf`, u.id]),
        );
      expect(await registrar(quem.lojaA)).toBe(1);
      expect(await registrar(quem.lojaA)).toBe(0);
      expect(await db.numero("select count(*) from public.sangria_anexos where sangria_id = $1", [id])).toBe(1);
    }));

  it("a recusa do banco vem com o código que a tela mostra para a pessoa", () =>
    emTransacao(async (db) => {
      const { a, banco, quem } = await preparar(db);
      await db.linhas("update public.fin_contas_bancarias set aceita_sangria = false where id = $1", [banco]);
      await expect(cadastrar(db, quem.lojaA, a, banco)).rejects.toMatchObject({ code: "P0001", message: "Escolha uma conta da carteira liberada para sangria." });
    }));
});
