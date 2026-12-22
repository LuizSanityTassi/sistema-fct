// Quem pode reservar contas para o envio ao Omie (conc_reservar_envio, migração 0222): o robô do servidor passa, quem não
// tem o papel e o acesso anônimo seguem recusados. Usa as migrações do projeto num Postgres descartável, em memória:
// não toca no banco de produção.
//
//   npm i --no-save @electric-sql/pglite@0.6.4
//   node --test supabase/tests/conc_reservar_envio.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migracao = (arquivo) => readFileSync(new URL(`../migrations/${arquivo}`, import.meta.url), "utf8");
/** Só a função pedida de uma migração (o resto do arquivo mexe em tabelas que este teste não usa). */
const funcao = (arquivo, nome) => {
  const achou = new RegExp(`create or replace function ${nome.replace(".", "\\.")}[\\s\\S]*?as \\$\\$[\\s\\S]*?\\$\\$;`).exec(migracao(arquivo));
  assert.ok(achou, `${nome} não está em ${arquivo}`);
  return achou[0];
};

const USUARIOS = {
  admin: "00000000-0000-4000-8000-000000000001",
  financeiro: "00000000-0000-4000-8000-000000000002",
  rh: "00000000-0000-4000-8000-000000000003",
  financeiroInativo: "00000000-0000-4000-8000-000000000004",
};
const ROBO = { role: "service_role" };
const logado = (nome) => ({ role: "authenticated", sub: USUARIOS[nome] });
const IDS = ["c:DDA1|301", "b:00000000000000000000000000000000000000000001"];
const RECUSA = /Só Administrador e Financeiro enviam ao Omie/;

let db;
/** Como o PostgREST: troca para o papel do banco e grava o conteúdo do token, só nesta transação. */
const como = (token, sql, valores = [], papelDoBanco = token.role) =>
  db.transaction(async (tx) => {
    await tx.exec(`set local role ${papelDoBanco}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(token)]);
    return (await tx.query(sql, valores)).rows;
  });
const reservar = async (token, ids = IDS, papelDoBanco = undefined) => (await como(token, "select public.conc_reservar_envio($1) as ids", [ids], papelDoBanco))[0].ids.sort();
const liberar = (token, ids = IDS) => como(token, "select public.conc_liberar_envio($1)", [ids]);

before(async () => {
  db = await PGlite.create();
  // o que o Supabase já traz pronto, com as mesmas permissões automáticas de lá
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema private;
    grant usage on schema public, auth, private to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    create table auth.users (id uuid primary key);
    create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' $$;
    create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
    create type public.app_role as enum ('admin', 'rh', 'ti', 'financeiro', 'gerente', 'manutencao', 'usuario');
    create table public.profiles (id uuid primary key, papel public.app_role, ativo boolean, admin_sistema boolean default false, equipe_manutencao boolean default false, papeis_leitura text[] default '{}');
    create table public.conc_enviados_omie (chave text primary key, desfeito_em timestamptz);
    create table public.conc_itens (id uuid, chave text, barra text);
  `);
  for (const [nome, id] of Object.entries(USUARIOS)) {
    await db.query("insert into auth.users values ($1)", [id]);
    await db.query("insert into public.profiles (id, papel, ativo) values ($1, $2, $3)", [id, nome === "financeiroInativo" ? "financeiro" : nome, nome !== "financeiroInativo"]);
  }
  await db.exec(funcao("0130_seguranca_ativo_segredos.sql", "private.sou_admin"));
  await db.exec(funcao("0209_equipe_manutencao.sql", "private.tem_papel"));
  await db.exec(migracao("0131_omie_trava_boleto_reserva.sql"));
});
after(() => db.close());
beforeEach(() => db.exec("truncate public.conc_envio_reservas"));

test("antes da 0222 o robô era recusado", async () => {
  await assert.rejects(reservar(ROBO), RECUSA);
});

test("com a 0222", async (t) => {
  await db.exec(migracao("0222_omie_reserva_robo.sql"));
  t.beforeEach(() => db.exec("truncate public.conc_envio_reservas"));

  await t.test("o robô reserva, e um segundo envio não pega as mesmas contas", async () => {
    assert.deepEqual(await reservar(ROBO), [...IDS].sort());
    assert.deepEqual(await reservar(ROBO), []);
    assert.deepEqual(await reservar(logado("financeiro")), []);
  });

  await t.test("o robô solta o que reservou, mas não a reserva de uma pessoa", async () => {
    await reservar(ROBO);
    await liberar(ROBO);
    assert.deepEqual(await reservar(logado("financeiro")), [...IDS].sort());
    await liberar(ROBO);
    assert.deepEqual(await reservar(ROBO), []);
  });

  await t.test("administrador e financeiro continuam reservando", async () => {
    for (const nome of ["admin", "financeiro"]) {
      assert.deepEqual(await reservar(logado(nome)), [...IDS].sort(), nome);
      await liberar(logado(nome));
    }
  });

  await t.test("usuário sem o papel, ou desativado, continua recusado", async () => {
    for (const nome of ["rh", "financeiroInativo"]) await assert.rejects(reservar(logado(nome)), RECUSA, nome);
    assert.equal((await db.query("select count(*)::int as n from public.conc_envio_reservas")).rows[0].n, 0);
  });

  await t.test("acesso anônimo não chega a executar", async () => {
    await assert.rejects(reservar({ role: "anon" }), /permission denied for function conc_reservar_envio/);
  });

  await t.test("token sem papel é recusado (comparação com nulo não libera)", async () => {
    await assert.rejects(reservar({}, IDS, "authenticated"), RECUSA);
  });
});
