import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

type Resposta = { id?: string; segredo?: string; precisa_admin?: boolean };
const abrirRelogio = (db: Banco, quem: Usuario, filial: string, leitor: string | null = null) =>
  db.como(quem, (c) => c.valor<Resposta>("select public.ponto_leitor_garantir($1, $2, 'Relógio da filial')", [filial, leitor]));
const aConferir = (db: Banco, quem: Usuario) => db.como(quem, (c) => c.linhas<{ id: string }>("select id from public.ponto_leitores_lista() where ativo and conferido_em is null"));

async function preparar(db: Banco) {
  const filial = await db.filial();
  return { filial, relogio: await db.usuario({ papel: "relogio", branchId: filial }), admin: await db.usuario({ papel: "admin" }), ti: await db.usuario({ papel: "ti" }), gerente: await db.usuario({ papel: "gerente", branchId: filial }) };
}

describe("leitor de digital do relógio", () => {
  it("o relógio continua ativando sozinho, e o administrador vê o que falta conferir", () =>
    emTransacao(async (db) => {
      const { filial, relogio, admin, gerente } = await preparar(db);
      const [um, dois] = [await abrirRelogio(db, relogio, filial), await abrirRelogio(db, relogio, filial)];
      expect([!!um.id, !!dois.id]).toEqual([true, true]);
      expect((await aConferir(db, admin)).map((l) => l.id).sort()).toEqual([um.id, dois.id].sort());
      expect(await aConferir(db, gerente)).toEqual([]);

      await db.como(admin, (c) => c.linhas("select public.ponto_leitor_conferir($1)", [um.id]));
      expect((await aConferir(db, admin)).map((l) => l.id)).toEqual([dois.id]);
      await expect(db.como(admin, (c) => c.linhas("select public.ponto_leitor_conferir($1)", [um.id]))).rejects.toThrow("já foi conferido");
      await expect(db.como(gerente, (c) => c.linhas("select public.ponto_leitor_conferir($1)", [dois.id]))).rejects.toThrow("Só administradores");
      // abrir de novo no mesmo computador não cria outro leitor
      expect(await abrirRelogio(db, relogio, filial, um.id)).toEqual({ id: um.id });
    }));

  it("ativado por TI, RH ou administrador já entra conferido", () =>
    emTransacao(async (db) => {
      const { filial, ti, admin } = await preparar(db);
      expect((await abrirRelogio(db, ti, filial)).id).toBeTruthy();
      expect(await aConferir(db, admin)).toEqual([]);
    }));

  it("com a aprovação ligada, só o primeiro computador da filial ativa sozinho", () =>
    emTransacao(async (db) => {
      const { filial, relogio, admin, ti } = await preparar(db);
      await db.como(admin, (c) => c.linhas(`insert into public.sistema_config (chave, valor) values ('recurso_ponto_aprovar_leitor', '{"ligado": true}')`));
      expect((await abrirRelogio(db, relogio, filial)).id).toBeTruthy();
      expect(await abrirRelogio(db, relogio, filial)).toEqual({ precisa_admin: true });
      expect((await abrirRelogio(db, ti, filial)).id).toBeTruthy();
    }));
});

describe("recurso em teste em algumas filiais", () => {
  it("a filial escolhida pede aprovação do segundo computador; a outra continua ativando sozinha", () =>
    emTransacao(async (db) => {
      const [dentro, fora] = [await preparar(db), await preparar(db)];
      await db.linhas("insert into public.sistema_config (chave, valor) values ('recurso_ponto_aprovar_leitor', jsonb_build_object('ligado', false, 'filiais', jsonb_build_array($1::text)))", [dentro.filial]);
      for (const l of [dentro, fora]) expect((await abrirRelogio(db, l.relogio, l.filial)).id).toBeTruthy();
      expect(await abrirRelogio(db, dentro.relogio, dentro.filial)).toEqual({ precisa_admin: true });
      expect((await abrirRelogio(db, fora.relogio, fora.filial)).id).toBeTruthy();
      expect(await db.como(fora.gerente, (c) => c.valor("select public.recursos_ligados()"))).toEqual([]);
    }));
});

describe("interruptores de recursos", () => {
  it("todos sabem o que está ligado; só o administrador liga; o conteúdo das chaves não vaza", () =>
    emTransacao(async (db) => {
      const { admin, gerente } = await preparar(db);
      const ligados = (u: Usuario) => db.como(u, (c) => c.valor<string[]>("select public.recursos_ligados()"));
      expect(await ligados(gerente)).toEqual([]);
      const ligar = (u: Usuario) => db.como(u, (c) => c.linhas(`insert into public.sistema_config (chave, valor) values ('recurso_exemplo', '{"ligado": true}')`));
      await expect(ligar(gerente)).rejects.toThrow("row-level security");
      await expect(db.usuario({ papel: "financeiro" }).then(ligar)).rejects.toThrow("row-level security");
      await ligar(admin);
      expect(await ligados(gerente)).toEqual(["exemplo"]);
      expect(await db.como(gerente, (c) => c.linhas("select * from public.sistema_config"))).toEqual([]);
      await db.linhas(`update public.sistema_config set valor = '{"ligado": false}' where chave = 'recurso_exemplo'`);
      expect(await ligados(gerente)).toEqual([]);
    }));
});
