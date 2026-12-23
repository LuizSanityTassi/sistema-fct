import { describe, expect, it } from "vitest";
import { emTransacao, type Banco, type Usuario } from "../apoio/banco";

/** O que a pessoa lê hoje, com o login que já está aberto no aparelho dela. */
const LEITURAS: Record<string, string> = {
  filiais: "select count(*) from public.branches",
  empresas: "select count(*) from public.organizations",
  departamentos: "select count(*) from public.departments",
  "chamado que abriu": "select count(*) from public.tickets",
  "comentário do chamado": "select count(*) from public.ticket_comments",
  "fluxo de caixa liberado para ela": "select count(*) from public.fin_fluxo_notas",
  "conversa com o assistente": "select count(*) from public.ia_conversas",
  "aviso do sino": "select count(*) from public.avisos",
  "documento da filial": "select count(*) from storage.objects where bucket_id = 'documentos'",
};

async function pessoaComDados(db: Banco): Promise<Usuario> {
  const [admin, filial] = [await db.usuario({ papel: "admin" }), await db.filial()];
  const p = await db.usuario({ papel: "usuario", branchId: filial });
  await db.linhas("insert into public.acesso_telas (user_id, rota, concedido_por) values ($1, '/financeiro/fluxo-caixa', $2)", [p.id, admin.id]);
  await db.como(p, async (c) => {
    const chamado = await c.valor("insert into public.tickets (titulo, descricao, categoria, solicitante) values ('Chamado', 'Texto', 'ti', $1) returning id", [p.id]);
    await c.linhas("insert into public.ticket_comments (ticket_id, author_id, comentario) values ($1, $2, 'Comentário')", [chamado, p.id]);
    await c.linhas("insert into public.fin_fluxo_notas (texto, autor) values ('Nota', $1)", [p.id]);
    await c.linhas("insert into public.ia_conversas (user_id, titulo) values ($1, 'Conversa')", [p.id]);
    await c.linhas("insert into public.avisos (user_id, tipo, titulo) values ($1, 'chamado_manutencao', 'Aviso')", [p.id]);
  });
  await db.linhas("insert into public.departments (branch_id, nome) values ($1, 'Setor de teste')", [filial]);
  await db.linhas("insert into storage.objects (bucket_id, name) values ('documentos', 'filial-documentos/x/alvara.pdf')");
  return p;
}
const ler = (db: Banco, p: Usuario) =>
  db.como(p, async (c) => {
    const visto: Record<string, boolean> = {};
    for (const [nome, sql] of Object.entries(LEITURAS)) visto[nome] = (await c.numero(sql)) > 0;
    return visto;
  });
const todas = (v: boolean) => Object.fromEntries(Object.keys(LEITURAS).map((k) => [k, v]));

describe("conta desativada com o login ainda aberto", () => {
  it("deixa de ler na hora o que lia como ela mesma e o que vale para qualquer login", () =>
    emTransacao(async (db) => {
      const p = await pessoaComDados(db);
      expect(await ler(db, p)).toEqual(todas(true));
      await db.linhas("update public.profiles set ativo = false where id = $1", [p.id]);
      expect(await ler(db, p)).toEqual(todas(false));
      // o próprio cadastro continua à vista: é por ele que o portal diz que a conta foi desativada
      expect(await db.como(p, (c) => c.linhas("select ativo from public.profiles"))).toEqual([{ ativo: false }]);
    }));

  it("não abre chamado nem conversa", () =>
    emTransacao(async (db) => {
      const p = await db.usuario({ papel: "usuario", ativo: false });
      await expect(db.como(p, (c) => c.linhas("insert into public.tickets (titulo, descricao, categoria, solicitante) values ('Chamado', 'Texto', 'ti', $1)", [p.id]))).rejects.toThrow(/row-level security/);
      await expect(db.como(p, (c) => c.linhas("insert into public.ia_conversas (user_id, titulo) values ($1, 'Conversa')", [p.id]))).rejects.toThrow(/row-level security/);
    }));

  it("tabela aberta a qualquer login exige conta ativa", () =>
    emTransacao(async (db) => {
      const sem = await db.linhas(
        `select p.tablename from pg_policies p
          where p.schemaname = 'public' and p.permissive = 'PERMISSIVE' and p.roles && '{authenticated,public}'::name[] and (p.qual = 'true' or p.with_check = 'true')
            and not exists (select 1 from pg_policies r where r.schemaname = 'public' and r.tablename = p.tablename and r.policyname = 'login_ativo' and r.permissive = 'RESTRICTIVE')`,
      );
      expect(sem).toEqual([]);
    }));
});

describe("nome no cadastro de usuários", () => {
  it("a pessoa não troca o próprio nome nem a data de criação; o administrador troca o nome", () =>
    emTransacao(async (db) => {
      const [admin, p] = [await db.usuario({ papel: "admin" }), await db.usuario({ papel: "gerente" })];
      const como = (quem: Usuario, sql: string) => db.como(quem, (c) => c.linhas(sql, [p.id]));
      const cadastro = async () => (await db.linhas("select nome, created_at > '2020-01-01' as criado_certo, ultimo_acesso is not null as acessou from public.profiles where id = $1", [p.id]))[0];
      await como(p, "update public.profiles set nome = 'Outra Pessoa', created_at = '2001-01-01', ultimo_acesso = now() where id = $1");
      expect(await cadastro()).toEqual({ nome: "Teste gerente", criado_certo: true, acessou: true });
      await como(admin, "update public.profiles set nome = 'Nome Certo' where id = $1");
      expect(await cadastro()).toMatchObject({ nome: "Nome Certo" });
    }));
});
