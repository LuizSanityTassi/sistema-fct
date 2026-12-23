// Fluxo de caixa no banco: gravar o a pagar duas vezes ao mesmo tempo não dobra, a anotação não muda depois de escrita e quem foi
// desativado perde a tela compartilhada.
import { describe, expect, it } from "vitest";
import { conexao, emTransacao, type Banco, type Usuario } from "../apoio/banco";

const HOJE = "(now() at time zone 'America/Sao_Paulo')::date";
type Conta = { data: string; valor: number };
/** Um dia no futuro: a sincronização não mexe em dia que já passou. */
const dia = (db: Banco, n: number) => db.valor<string>(`select to_char(${HOJE} + $1::int, 'YYYY-MM-DD')`, [n]);
const comNomes = (contas: Conta[]) => JSON.stringify(contas.map((c) => ({ ...c, grupo: "Fixas", categoria: "Aluguel" })));
const sincronizar = (db: Banco, empresa: string, contas: Conta[]) =>
  db.como("servico", (s) => s.numero(`select public.fin_fluxo_sincronizar_pagar($1, ${HOJE} + 30, ${HOJE} + 40, $2::jsonb)`, [empresa, comNomes(contas)]));
const importar = (db: Banco, quem: Usuario, empresa: string, contas: Conta[]) =>
  db.como(quem, (c) => c.valor<string>("select public.fin_fluxo_importar_pagar($1, 'relatorio.xlsx', null, $2::jsonb)", [empresa, comNomes(contas)]));
const gravado = async (db: Banco, empresa = "VARELA") =>
  (await db.linhas<{ d: string; v: string }>("select to_char(data, 'YYYY-MM-DD') as d, valor::text as v from public.fin_fluxo_pagar where empresa = $1 order by data, valor", [empresa])).map((l) => [l.d, Number(l.v)]);

describe("duas gravações do a pagar ao mesmo tempo", () => {
  type Sessoes = { a: Banco; b: Banco; financeiro: Usuario; d1: string; d2: string };
  /** Já existe a pagar gravado, como na vida real. As duas sessões gravam de verdade, e no fim tudo é apagado. */
  async function aoMesmoTempo(fn: (s: Sessoes) => Promise<void>) {
    const [um, dois] = [await conexao(), await conexao()];
    const [a, b] = [um.db, dois.db];
    const financeiro = await a.usuario({ papel: "financeiro" });
    try {
      const [d1, d2] = [await dia(a, 31), await dia(a, 35)];
      await a.linhas("begin");
      for (const empresa of ["VARELA", "NAZÁRIO"]) await sincronizar(a, empresa, [{ data: d1, valor: 100 }, { data: d2, valor: 50 }]);
      await a.linhas("commit");
      for (const s of [a, b]) await s.linhas("begin");
      await fn({ a, b, financeiro, d1, d2 });
    } finally {
      for (const s of [a, b]) await s.linhas("rollback");
      await a.linhas("delete from public.fin_fluxo_pagar where true");
      await a.linhas("delete from public.fin_fluxo_pagar_importacoes where true");
      await a.linhas("delete from auth.users where id = $1", [financeiro.id]);
      await Promise.all([um.fechar(), dois.fechar()]);
    }
  }
  const espera = (ms: number) => new Promise((f) => setTimeout(f, ms));

  it("duas leituras do Omie: fica só a última, e não a soma das duas", () =>
    aoMesmoTempo(async ({ a, b, d1, d2 }) => {
      await sincronizar(a, "VARELA", [{ data: d1, valor: 110 }, { data: d2, valor: 50 }]);
      const segunda = sincronizar(b, "VARELA", [{ data: d1, valor: 120 }, { data: d2, valor: 50 }]);
      await espera(200);
      await a.linhas("commit");
      expect(await segunda).toBe(2);
      await b.linhas("commit");
      expect(await gravado(a)).toEqual([[d1, 120], [d2, 50]]);
    }));

  it("relatório importado à mão durante a leitura do Omie não soma com ela", () =>
    aoMesmoTempo(async ({ a, b, financeiro, d1, d2 }) => {
      await sincronizar(a, "VARELA", [{ data: d1, valor: 110 }, { data: d2, valor: 50 }]);
      const manual = importar(b, financeiro, "VARELA", [{ data: d1, valor: 130 }, { data: d2, valor: 60 }]);
      await espera(200);
      await a.linhas("commit");
      expect(await manual).toMatch(/^[0-9a-f-]{36}$/);
      await b.linhas("commit");
      expect(await gravado(a)).toEqual([[d1, 130], [d2, 60]]);
    }));

  it("uma empresa não espera a outra", () =>
    aoMesmoTempo(async ({ a, b, d1 }) => {
      await sincronizar(a, "VARELA", [{ data: d1, valor: 110 }]);
      expect(await sincronizar(b, "NAZÁRIO", [{ data: d1, valor: 70 }])).toBe(1);
      for (const s of [a, b]) await s.linhas("commit");
      expect([await gravado(a), await gravado(a, "NAZÁRIO")]).toEqual([[[d1, 110]], [[d1, 70]]]);
    }));
});

describe("anotações do fluxo", () => {
  const anotar = (db: Banco, autor: Usuario) =>
    db.como(autor, (c) => c.valor<string>("insert into public.fin_fluxo_notas (texto, autor) values ('Conferir o aluguel', $1) returning id", [autor.id]));
  const liberar = (db: Banco, quem: Usuario, editar: boolean) =>
    db.linhas("insert into public.acesso_telas (user_id, rota, pode_editar) values ($1, '/financeiro/fluxo-caixa', $2)", [quem.id, editar]);

  it("depois de escrita, ninguém muda o texto, o autor ou a data, nem quem escreveu", () =>
    emTransacao(async (db) => {
      const [autor, editor, admin] = [await db.usuario({ papel: "contador" }), await db.usuario({ papel: "financeiro" }), await db.usuario({ papel: "admin" })];
      await liberar(db, autor, false);
      const nota = await anotar(db, autor);
      for (const quem of [autor, editor, admin])
        for (const muda of ["texto = 'Outra coisa'", `autor = '${editor.id}'`, "criado_em = now() - interval '1 year'", "importante = true", "empresa = 'VARELA'", "referencia = current_date", "id = gen_random_uuid()"])
          await expect(db.como(quem, (c) => c.linhas(`update public.fin_fluxo_notas set ${muda} where id = $1`, [nota])), `${quem.papel}: ${muda}`).rejects.toThrow("permission denied");
      expect(await db.linhas("select texto, autor, importante, empresa from public.fin_fluxo_notas where id = $1", [nota])).toEqual([{ texto: "Conferir o aluguel", autor: autor.id, importante: false, empresa: null }]);
    }));

  it("marcar e desmarcar como resolvida continua valendo para quem edita e para quem escreveu, sempre no próprio nome", () =>
    emTransacao(async (db) => {
      const [autor, editor, leitor] = [await db.usuario({ papel: "contador" }), await db.usuario({ papel: "financeiro" }), await db.usuario({ papel: "contador" })];
      for (const p of [autor, leitor]) await liberar(db, p, false);
      const nota = await anotar(db, autor);
      const marcar = (quem: Usuario, por: string | null) =>
        db.como(quem, (c) => c.atingiu("update public.fin_fluxo_notas set resolvida_em = case when $2::uuid is null then null else now() end, resolvida_por = $2 where id = $1", [nota, por]));
      for (const quem of [editor, autor]) {
        expect(await marcar(quem, quem.id)).toBe(1);
        expect(await db.valor("select resolvida_por from public.fin_fluxo_notas where id = $1", [nota])).toBe(quem.id);
        expect(await marcar(quem, null)).toBe(1);
      }
      expect(await marcar(leitor, leitor.id)).toBe(0);
      await expect(marcar(editor, autor.id)).rejects.toThrow("row-level security");
    }));
});

describe("tela do fluxo liberada para uma pessoa", () => {
  it("vale enquanto a conta está ativa, para ver e para editar", () =>
    emTransacao(async (db) => {
      await db.linhas("insert into public.fin_fluxo_previsoes (empresa, data, campo, valor) values ('VARELA', current_date, 'receber', 10)");
      const pode = async (quem: Usuario) => ({
        ve: await db.como(quem, (c) => c.numero("select count(*) from public.fin_fluxo_previsoes")),
        verNaRegra: await db.como(quem, (c) => c.valor("select private.fluxo_pode_ver()")),
        editarNaRegra: await db.como(quem, (c) => c.valor("select private.fluxo_pode_editar()")),
      });
      const resultado: Record<string, unknown> = {};
      for (const [nome, ativo, editar] of [["ativo edita", true, true], ["ativo vê", true, false], ["desativado", false, true]] as const) {
        const p = await db.usuario({ papel: "contador", ativo });
        await db.linhas("insert into public.acesso_telas (user_id, rota, pode_editar) values ($1, '/financeiro/fluxo-caixa', $2)", [p.id, editar]);
        resultado[nome] = await pode(p);
      }
      resultado["sem a tela"] = await pode(await db.usuario({ papel: "contador" }));
      expect(resultado).toEqual({
        "ativo edita": { ve: 1, verNaRegra: true, editarNaRegra: true },
        "ativo vê": { ve: 1, verNaRegra: true, editarNaRegra: false },
        desativado: { ve: 0, verNaRegra: false, editarNaRegra: false },
        "sem a tela": { ve: 0, verNaRegra: false, editarNaRegra: false },
      });
    }));

  it("desativado não importa o a pagar; o financeiro importa", () =>
    emTransacao(async (db) => {
      const d = await dia(db, 31);
      const [desativado, financeiro] = [await db.usuario({ papel: "contador", ativo: false }), await db.usuario({ papel: "financeiro" })];
      await db.linhas("insert into public.acesso_telas (user_id, rota, pode_editar) values ($1, '/financeiro/fluxo-caixa', true)", [desativado.id]);
      await expect(importar(db, desativado, "VARELA", [{ data: d, valor: 10 }])).rejects.toThrow("Sem permissão para importar o a pagar.");
      await importar(db, financeiro, "VARELA", [{ data: d, valor: 10 }]);
      expect(await gravado(db)).toEqual([[d, 10]]);
    }));

  it("só o servidor grava a leitura do Omie", () =>
    emTransacao(async (db) => {
      const admin = await db.usuario({ papel: "admin" });
      for (const quem of [admin, null]) await expect(db.como(quem, (c) => c.linhas(`select public.fin_fluxo_sincronizar_pagar('VARELA', ${HOJE}, ${HOJE}, '[]'::jsonb)`))).rejects.toThrow("permission denied");
    }));
});
