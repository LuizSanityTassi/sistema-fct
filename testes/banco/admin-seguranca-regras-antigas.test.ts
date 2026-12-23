import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { emTransacao, type Banco } from "../apoio/banco";

const migracao = (nome: string) => fs.readFileSync(`supabase/migrations/${nome}`, "utf8");
/** Tabelas da migração 0002: eram as regras delas que ficavam presas às funções antigas. */
const TABELAS = "organizations,branches,departments,profiles,user_branch_access,employees,employee_documents,employee_aso,payroll_records,tickets,ticket_comments,ticket_attachments,ticket_history,audit_logs";
const ANTIGAS = "sou_admin|tem_papel|pode_ver_filial|pode_rh_filial|pode_ver_employee|pode_ver_ticket";

const regras = (db: Banco) => db.linhas("select schemaname, tablename, policyname, permissive, cmd, roles::text, qual, with_check from pg_policies order by 1, 2, 3");
const funcoesAntigas = (db: Banco) => db.linhas(`select proname from pg_proc where pronamespace = 'public'::regnamespace and proname ~ '^(meu_papel|${ANTIGAS})$'`);

/** Deixa o banco como as migrações o montavam: as funções da 0002 de volta em `public`, e as regras apontando para elas. */
async function comoAntes(db: Banco) {
  await db.linhas(migracao("0002_rls.sql").split("-- ---------- Habilita RLS")[0]);
  await db.linhas(`do $$ declare p record; begin
    for p in select * from pg_policies where schemaname = 'public' and tablename = any (string_to_array('${TABELAS}', ',')) and concat(qual, with_check) ~ 'private[.](${ANTIGAS})[(]' loop
      execute format('alter policy %I on public.%I', p.policyname, p.tablename)
        || coalesce(' using (' || regexp_replace(p.qual, 'private[.](${ANTIGAS})[(]', 'public.\\1(', 'g') || ')', '')
        || coalesce(' with check (' || regexp_replace(p.with_check, 'private[.](${ANTIGAS})[(]', 'public.\\1(', 'g') || ')', '');
    end loop; end $$`);
}

describe("banco refeito a partir das migrações", () => {
  it("fica com as mesmas regras de acesso de hoje, sem as funções antigas, e pode rodar de novo", () =>
    emTransacao(async (db) => {
      const hoje = await regras(db);
      const [diretor, filial] = [await db.usuario({ papel: "diretor_geral" }), await db.filial()];
      const alteraFilial = () => db.como(diretor, (c) => c.atingiu("update public.branches set nome = 'Nome novo' where id = $1", [filial]));

      await comoAntes(db);
      expect([(await funcoesAntigas(db)).length, await alteraFilial()]).toEqual([7, 0]); // a regra antiga não conhece os cargos de diretoria

      for (let vez = 0; vez < 2; vez++) {
        await db.linhas(migracao("0372_regras_antigas.sql"));
        expect(await funcoesAntigas(db)).toEqual([]);
        expect(await regras(db)).toEqual(hoje);
      }
      expect(await alteraFilial()).toBe(1);
    }));
});
