// Autoteste da homologação com o supabase-js de verdade: node homologacao/conferir.mjs  (sai com código 1 se algo falhar)
// Roda num banco só dele (modelo + base de dados.mjs, sem os módulos), numa porta livre: pode rodar com a homologação no ar.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { iniciarApi } from "./api.mjs";
import { BANCO_MODELO, comBanco, copiarBanco, ligarPostgres, prepararModelo } from "./banco.mjs";
import { ARQUIVO_EMAILS, HOST, LOG_API, PASTA, chaves, usarPastaPropria } from "./config.mjs";
import { semear } from "./dados.mjs";
import { SENHA, usuario } from "./usuarios.mjs";

const BANCO_TESTE = `homologacao_conferencia_${process.pid}`; // um por processo: dois podem rodar juntos
const LOG_FALHA = path.join(PASTA, "conferencia.log");
const t0 = Date.now();
let URL_TESTE = "";

// ---------------------------------------------------------------- mini-corredor de testes
let certos = 0;
const falhas = [];
let grupo = "";
const secao = (nome) => console.log(`\n${(grupo = nome)}`);
async function teste(nome, fn) {
  try {
    await fn();
    certos++;
    console.log(`  ok      ${nome}`);
  } catch (e) {
    falhas.push(`${grupo} › ${nome}`);
    console.log(`  FALHOU  ${nome}\n          ${String(e.message).split("\n").join("\n          ")}`);
  }
}
const texto = (v) => (typeof v === "string" ? v : JSON.stringify(v));
function igual(veio, esperado, oque = "valor") {
  if (JSON.stringify(veio) !== JSON.stringify(esperado)) throw new Error(`${oque}: esperava ${texto(esperado)}, veio ${texto(veio)}`);
}
const verdade = (cond, mensagem) => {
  if (!cond) throw new Error(mensagem);
};
/** Resposta sem erro → data */
const bom = (r) => {
  if (r.error) throw new Error(`erro inesperado: ${JSON.stringify(r.error)}`);
  return r.data;
};
/** Resposta com o erro esperado (código e, se informado, status e trecho da mensagem) */
function ruim(r, codigo, status, trecho) {
  verdade(r.error, `esperava o erro ${codigo}, veio sucesso: ${texto(r.data)?.slice(0, 200)}`);
  igual(r.error.code ?? r.error.statusCode, codigo, "código");
  if (status) igual(r.status ?? r.error.status, status, "status");
  if (trecho) verdade(r.error.message.includes(trecho), `mensagem sem "${trecho}": ${r.error.message}`);
  return r.error;
}

// ---------------------------------------------------------------- preparo

/** Objetos que só existem no banco do autoteste. */
const FIXO = `
create table public.conferir_linhas (
  id int primary key, nome text not null, apelido text unique, valor numeric(12, 2) not null default 9.90, dados jsonb, marcas text[] not null default '{}',
  dia date, filial_id uuid references public.branches (id), criado_em timestamptz not null default '2026-01-02T03:04:05Z'
);
alter table public.conferir_linhas enable row level security;
create policy ver on public.conferir_linhas for select to authenticated using (private.pode_ver_filial(filial_id));
create policy gravar on public.conferir_linhas for insert to authenticated with check (private.sou_admin());
create policy mudar on public.conferir_linhas for update to authenticated using (private.sou_admin());
create policy apagar on public.conferir_linhas for delete to authenticated using (private.sou_admin());
insert into public.conferir_linhas (id, nome, valor, dia) select i, 'linha ' || lpad(i::text, 4, '0'), i, date '2026-01-01' + i from generate_series(1, 1250) i;

create function public.conferir_soma(p_a int, p_b int default 10) returns int language sql stable as 'select p_a + p_b';
create function public.conferir_soma(p_texto text) returns text language sql stable as $$ select 'texto ' || p_texto $$;
create function public.conferir_tabela(p_ate int) returns table (n int, nome text) language sql stable as $$ select i, 'item ' || i from generate_series(1, p_ate) i $$;
create function public.conferir_filiais() returns setof public.branches language sql stable as 'select * from public.branches where ativo';
create function public.conferir_quem() returns jsonb language sql stable as $$
  select jsonb_build_object('uid', auth.uid(), 'papel', auth.role(), 'email', auth.email(), 'usuario_pg', current_user, 'metodo', current_setting('request.method', true),
                            'agente', current_setting('request.headers', true)::jsonb ->> 'x-teste', 'limite', current_setting('statement_timeout'), 'leitura', current_setting('transaction_read_only')) $$;
create function public.conferir_vazia() returns void language sql as 'select 1';
create function public.conferir_erro(p_tipo text) returns int language plpgsql as $$
begin
  if p_tipo = 'regra' then raise exception 'Mês já travado' using hint = 'Peça para destravar', detail = 'competência 2026-11'; end if;
  if p_tipo = 'status' then raise sqlstate 'PT409' using message = 'Conflito de versão', hint = 'recarregue'; end if;
  if p_tipo = 'permissao' then raise insufficient_privilege using message = 'Só o financeiro'; end if;
  return 1 / 0;
end $$;
create function public.conferir_grava() returns int language sql volatile as $$ insert into public.conferir_linhas (id, nome) values (9001, 'gravada') returning id $$;
create function public.conferir_grava_estavel() returns int language sql stable as 'select public.conferir_grava()';
create function public.conferir_lenta() returns int language plpgsql set statement_timeout = '300ms' as $$ begin perform pg_sleep(3); return 1; end $$;
revoke execute on function public.conferir_grava() from anon, public;
`;

const opcoes = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const novoCliente = (chave = chaves().anon, extra = {}) => createClient(URL_TESTE, chave, { ...opcoes, ...extra });
async function entrar(nome) {
  const c = novoCliente();
  bom(await c.auth.signInWithPassword({ email: usuario(nome).email, password: SENHA }));
  return c;
}
/** Número esperado, tirado direto do banco (sem RLS). */
const contar = (sql, params = []) => comBanco(async (db) => Number((await db.query(`select count(*) as n from ${sql}`, params)).rows[0].n), BANCO_TESTE);

/** Apaga os bancos de teste: o deste processo e os de quem foi interrompido no meio. */
async function apagarBancosDeTeste() {
  const vivo = (pid) => {
    try {
      return process.kill(pid, 0);
    } catch (e) {
      return e.code === "EPERM";
    }
  };
  await comBanco(async (db) => {
    for (const { datname } of (await db.query("select datname from pg_database where datname like 'homologacao\\_conferencia\\_%'")).rows) {
      if (datname === BANCO_TESTE || !vivo(Number(datname.split("_").at(-1)))) await db.query(`drop database ${datname} with (force)`);
    }
  }, "postgres", "supabase_admin");
}

const pasta = usarPastaPropria(`conferencia-${process.pid}`);
const banco = await ligarPostgres({ log: console.log });
let api;
try {
  await prepararModelo({ log: console.log });
  await copiarBanco(BANCO_MODELO, BANCO_TESTE);
  await comBanco(async (db) => {
    await semear(db, { soBase: true });
    await db.query(FIXO);
  }, BANCO_TESTE);
  api = await iniciarApi({ banco: BANCO_TESTE, porta: 0 });
  URL_TESTE = `http://${HOST}:${api.porta}`;
  console.log(`Preparo em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await conferir();
} finally {
  await api?.parar();
  await apagarBancosDeTeste().catch((e) => console.error(e.message));
  await banco.parar();
  if (falhas.length) fs.copyFileSync(LOG_API, LOG_FALHA);
  fs.rmSync(pasta, { recursive: true, force: true });
}
console.log(`\n${falhas.length ? `FALHOU: ${falhas.length} de ${certos + falhas.length}` : `TUDO CERTO: ${certos} verificações`} em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (const f of falhas) console.log(`  - ${f}`);
if (falhas.length) console.log(`Pedidos e erros da API: ${LOG_FALHA}`);
process.exitCode = falhas.length ? 1 : 0;

// ---------------------------------------------------------------- verificações

async function conferir() {
  const anon = novoCliente();
  const servico = novoCliente(chaves().servico);
  const admin = await entrar("admin");
  const gerente = await entrar("gerente");
  const filiais = Object.fromEntries(bom(await servico.from("branches").select("id, codigo")).map((b) => [b.codigo, b.id]));

  secao("Login (auth)");
  await teste("senha errada, conta desativada e e-mail desconhecido são recusados", async () => {
    ruim(await anon.auth.signInWithPassword({ email: usuario("gerente").email, password: "errada" }), "invalid_credentials", 400);
    ruim(await anon.auth.signInWithPassword({ email: "ninguem@homologacao.local", password: SENHA }), "invalid_credentials", 400);
    ruim(await anon.auth.signInWithPassword({ email: usuario("desativado").email, password: SENHA }), "user_banned", 400);
  });
  await teste("token traz as claims do Supabase", async () => {
    const { claims } = bom(await gerente.auth.getClaims());
    for (const c of ["sub", "session_id", "aal", "amr", "app_metadata", "user_metadata", "exp", "iss"]) verdade(claims[c] !== undefined, `faltou a claim ${c}`);
    igual([claims.role, claims.aud, claims.email], ["authenticated", "authenticated", usuario("gerente").email]);
  });
  await teste("refresh troca o token; o antigo ainda vale na janela de reuso", async () => {
    const c = await entrar("rh");
    const antes = bom(await c.auth.getSession()).session.refresh_token;
    const depois = bom(await c.auth.refreshSession()).session.refresh_token;
    verdade(antes !== depois, "o refresh_token não mudou");
    igual(bom(await novoCliente().auth.refreshSession({ refresh_token: antes })).session.refresh_token, depois, "token devolvido no reuso");
    ruim(await novoCliente().auth.refreshSession({ refresh_token: "nao-existe" }), "refresh_token_not_found", 400);
  });
  await teste("logout local derruba só a sessão atual; o global derruba todas", async () => {
    const [a, b] = [await entrar("ti"), await entrar("ti")];
    const tokenA = bom(await a.auth.getSession()).session.refresh_token;
    igual((await a.auth.signOut({ scope: "local" })).error, null);
    ruim(await novoCliente().auth.refreshSession({ refresh_token: tokenA }), "refresh_token_not_found");
    bom(await b.auth.getUser());
    const c = await entrar("ti");
    igual((await c.auth.signOut()).error, null);
    verdade((await b.auth.getUser()).error, "a outra sessão continuou valendo depois do logout global");
  });
  await teste("link por token_hash abre sessão uma vez só (recuperação e convite)", async () => {
    const link = bom(await servico.auth.admin.generateLink({ type: "recovery", email: usuario("contador").email })).properties.hashed_token;
    const c = novoCliente();
    igual(bom(await c.auth.verifyOtp({ type: "recovery", token_hash: link })).user.email, usuario("contador").email);
    ruim(await c.auth.verifyOtp({ type: "recovery", token_hash: link }), "otp_expired", 403);
    const convite = bom(await servico.auth.admin.inviteUserByEmail("convidado@homologacao.local", { data: { nome: "Convidado" } })).user;
    igual(bom(await servico.from("profiles").select("nome, papel").eq("id", convite.id).single()), { nome: "Convidado", papel: "usuario" }, "perfil criado pelo gatilho");
    const email = JSON.parse(fs.readFileSync(ARQUIVO_EMAILS, "utf8")).findLast((e) => e.para === "convidado@homologacao.local");
    const hash = new URL(email.link).searchParams.get("token_hash");
    bom(await novoCliente().auth.verifyOtp({ type: "invite", token_hash: hash }));
    ruim(await servico.auth.admin.inviteUserByEmail("convidado@homologacao.local"), "email_exists", 422);
    bom(await servico.auth.admin.deleteUser(convite.id));
  });
  await teste("troca de senha: fraca e repetida são recusadas; a nova passa a valer", async () => {
    const conta = bom(await servico.auth.admin.createUser({ email: "senha@homologacao.local", password: SENHA, email_confirm: true })).user;
    const c = novoCliente();
    bom(await c.auth.signInWithPassword({ email: conta.email, password: SENHA }));
    ruim(await c.auth.updateUser({ password: "123" }), "weak_password", 422);
    ruim(await c.auth.updateUser({ password: SENHA }), "same_password", 422);
    bom(await c.auth.updateUser({ password: `${SENHA}-nova` }));
    bom(await novoCliente().auth.signInWithPassword({ email: conta.email, password: `${SENHA}-nova` }));
    bom(await servico.auth.admin.updateUserById(conta.id, { ban_duration: "24h" }));
    ruim(await novoCliente().auth.signInWithPassword({ email: conta.email, password: `${SENHA}-nova` }), "user_banned", 400);
    bom(await servico.auth.admin.updateUserById(conta.id, { ban_duration: "none" }));
    bom(await novoCliente().auth.signInWithPassword({ email: conta.email, password: `${SENHA}-nova` }));
    bom(await servico.auth.admin.deleteUser(conta.id));
  });
  await teste("troca de código PKCE", async () => {
    const verificador = crypto.randomBytes(32).toString("base64url");
    const chamar = (caminho, corpo) => fetch(`${URL_TESTE}/auth/v1${caminho}`, { method: "POST", redirect: "manual", headers: { apikey: chaves().anon, "content-type": "application/json" }, body: JSON.stringify(corpo) });
    await chamar("/recover", { email: usuario("marketing").email, code_challenge: crypto.createHash("sha256").update(verificador).digest("base64url"), code_challenge_method: "s256" });
    const email = JSON.parse(fs.readFileSync(ARQUIVO_EMAILS, "utf8")).findLast((e) => e.para === usuario("marketing").email);
    const volta = await fetch(email.link_padrao.replace(/^http:\/\/[^/]+/, URL_TESTE), { redirect: "manual" });
    const codigo = new URL(volta.headers.get("location")).searchParams.get("code");
    verdade(codigo, "o link não devolveu code");
    igual((await chamar("/token?grant_type=pkce", { auth_code: codigo, code_verifier: "errado" })).status, 400);
    igual((await (await chamar("/token?grant_type=pkce", { auth_code: codigo, code_verifier: verificador })).json()).user.email, usuario("marketing").email);
  });
  await teste("modo ES256 (HOMOLOG_JWT): getClaims confere sem ir ao servidor, como na produção", async () => {
    process.env.HOMOLOG_JWT = "es256";
    try {
      const c = await entrar("compras");
      igual(bom(await c.auth.getClaims()).header.alg, "ES256");
      verdade(bom(await c.from("profiles").select("id")).length > 0, "o /rest não aceitou o token ES256");
      await comBanco((db) => db.query("delete from auth.sessions where user_id = (select id from auth.users where email = $1)", [usuario("compras").email]), BANCO_TESTE);
      bom(await c.auth.getClaims()); // sessão apagada: o token segue valendo até vencer
      verdade((await c.auth.getUser()).error, "o getUser aceitou uma sessão apagada");
    } finally {
      delete process.env.HOMOLOG_JWT;
    }
  });
  await teste("administração de contas só com a chave de serviço", async () => {
    ruim(await admin.auth.admin.listUsers(), "not_admin", 403);
    const { users } = bom(await servico.auth.admin.listUsers({ perPage: 1000 }));
    igual(users.length, await contar("auth.users"), "contas listadas");
  });

  secao("Papel e RLS");
  const funcionarios = (c) => c.from("employees").select("id, branch_id", { count: "exact" });
  await teste("anon não lê nem grava", async () => {
    igual(bom(await funcionarios(anon)), []);
    igual(bom(await anon.from("branches").select("id")), []);
    ruim(await anon.from("branches").insert({ organization_id: crypto.randomUUID(), codigo: "X", nome: "X" }), "42501", 401);
    ruim(await anon.rpc("conferir_grava"), "42501", 401, "permission denied for function");
  });
  await teste("gerente vê só a própria filial; o de outra filial, só a dele", async () => {
    const dele = bom(await funcionarios(gerente));
    igual([...new Set(dele.map((f) => f.branch_id))], [filiais.F001]);
    igual(dele.length, await contar("employees where branch_id = $1", [filiais.F001]), "funcionários da F001");
    igual([...new Set(bom(await funcionarios(await entrar("gerente_outra"))).map((f) => f.branch_id))], [filiais.F301]);
  });
  await teste("líder vê a filial dele e a extra; coordenador vê a regional", async () => {
    igual(new Set(bom(await funcionarios(await entrar("lider"))).map((f) => f.branch_id)).size, 2, "filiais do líder");
    for (const [nome, regional] of [["coordenador", "Sul"], ["coordenador_tres", "Serra"]]) {
      igual((await funcionarios(await entrar(nome))).count, await contar("employees e join branches b on b.id = e.branch_id where b.regional = $1", [regional]), `funcionários da regional ${regional}`);
    }
  });
  await teste("admin, cargo de diretoria, TI com admin_sistema e RH veem todos; TI comum e usuário, ninguém", async () => {
    const todos = await contar("employees");
    for (const nome of ["admin", "diretor_geral", "ti_admin", "rh"]) igual((await funcionarios(await entrar(nome))).count, todos, nome);
    for (const nome of ["ti", "usuario", "relogio"]) igual((await funcionarios(await entrar(nome))).count, 0, nome);
  });
  await teste("diretor de compras lê pela tela (GET) mas não altera", async () => {
    const c = await entrar("diretor_compras");
    igual((await funcionarios(c)).count, await contar("employees"));
    igual(bom(await c.from("employees").update({ telefone: "1" }).eq("branch_id", filiais.F001).select("id")), []);
  });
  await teste("gerente não altera o próprio cargo nem ficha de outra filial", async () => {
    const { user } = bom(await gerente.auth.getUser());
    await gerente.from("profiles").update({ papel: "admin" }).eq("id", user.id);
    igual(bom(await servico.from("profiles").select("papel").eq("id", user.id).single()).papel, "gerente");
    igual(bom(await gerente.from("employees").update({ telefone: "1" }).eq("branch_id", filiais.F301).select("id")), []);
  });
  await teste("transação recebe claims, cabeçalhos, método e limite de tempo do papel", async () => {
    const c = novoCliente(chaves().anon, { global: { headers: { "x-teste": "conferir" } } });
    bom(await c.auth.signInWithPassword({ email: usuario("admin").email, password: SENHA }));
    const q = bom(await c.rpc("conferir_quem"));
    igual([q.papel, q.email, q.usuario_pg, q.metodo, q.agente, q.limite, q.leitura], ["authenticated", usuario("admin").email, "authenticated", "POST", "conferir", "8s", "on"]);
    igual(bom(await anon.rpc("conferir_quem", {}, { get: true })), { ...q, uid: null, papel: "anon", email: null, usuario_pg: "anon", metodo: "GET", agente: null, limite: "3s" });
  });

  secao("Leitura");
  const linhas = () => servico.from("conferir_linhas");
  await teste("corte de 1.000 linhas com total exato, mesmo pedindo mais", async () => {
    for (const q of [linhas().select("id", { count: "exact" }), linhas().select("id", { count: "exact" }).limit(5000), linhas().select("id", { count: "exact" }).range(0, 4999)]) {
      const r = await q.order("id");
      igual([bom(r).length, r.count, r.status], [1000, 1250, 206]);
    }
    const resto = await linhas().select("id", { count: "exact" }).order("id").range(1000, 1999);
    igual([bom(resto).length, resto.count, resto.data[0].id], [250, 1250, 1001]);
    igual((await linhas().select("*", { count: "exact", head: true })).count, 1250, "HEAD com count");
    ruim(await linhas().select("id", { count: "exact" }).range(2000, 2100), "PGRST103", 416);
    const cru = await fetch(`${URL_TESTE}/rest/v1/conferir_linhas?select=id`, { headers: { apikey: chaves().servico, authorization: `Bearer ${chaves().servico}`, range: "10-14" } });
    igual([cru.headers.get("content-range"), cru.status, (await cru.json()).length], ["10-14/*", 200, 5], "cabeçalho Range");
  });
  await teste("embed nos dois sentidos, aninhado, com dica, !inner, ordem e limite", async () => {
    const f = bom(await servico.from("employees").select("nome, filial:branches!employees_branch_id_fkey(codigo, organizations(nome_fantasia))").eq("nome", "Colaborador 001").single());
    igual(f, { nome: "Colaborador 001", filial: { codigo: "F001", organizations: { nome_fantasia: "VARELA" } } });
    const b = bom(await servico.from("branches").select("codigo, equipe:employees!employees_branch_id_fkey(nome)").eq("codigo", "F001").order("nome", { referencedTable: "equipe" }).limit(2, { referencedTable: "equipe" }).single());
    igual(b, { codigo: "F001", equipe: [{ nome: "Colaborador 001" }, { nome: "Colaborador 002" }] });
    igual(bom(await servico.from("branches").select("codigo, employees!employees_branch_id_fkey(id)").eq("codigo", "F901").single()), { codigo: "F901", employees: [] }, "filial sem equipe");
    const serra = await servico.from("employees").select("id, branches!employees_branch_id_fkey!inner(regional)", { count: "exact" }).eq("branches.regional", "Serra");
    igual(serra.count, await contar("employees e join branches b on b.id = e.branch_id where b.regional = 'Serra'"), "count com !inner");
    igual(bom(await servico.from("employees").select("nome, ...branches!employees_branch_id_fkey(codigo)").eq("nome", "Colaborador 001").single()), { nome: "Colaborador 001", codigo: "F001" }, "spread");
    igual(bom(await servico.from("employees").select("nome").order("branches(codigo)", { ascending: false }).order("nome").limit(1).select("branches!employees_branch_id_fkey(codigo)"))[0].branches.codigo, "F501", "ordem pela relação");
  });
  await teste("muitos-para-muitos pela tabela de ligação", async () => {
    const p = bom(await servico.from("profiles").select("email, extras:branches!user_branch_access(codigo)").eq("email", usuario("lider").email).single());
    igual(p.extras, [{ codigo: "F003" }]);
  });
  await teste("relação ambígua, inexistente e coluna errada dão os erros do PostgREST", async () => {
    const e = ruim(await servico.from("employees").select("branches(codigo)"), "PGRST201", 300);
    verdade(e.details.length >= 2 && e.hint.includes("branches!employees_branch_id_fkey"), "sem as opções no erro");
    ruim(await servico.from("sistema_config").select("employees(id)"), "PGRST200", 400);
    ruim(await servico.from("branches").select("nada"), "42703", 400);
    ruim(await servico.from("tabela_que_nao_existe").select("*"), "PGRST205", 404);
    ruim(await servico.from("branches").select("id").eq("id", "nao-e-uuid"), "22P02", 400);
  });
  await teste("or com aspas, and aninhado, in, not e listas", async () => {
    bom(await linhas().insert([{ id: 2001, nome: 'Silva, "Zé" (matriz)', marcas: ["a", "b"], dados: { tema: "vendas", n: 1 } }, { id: 2002, nome: "50% off_x", marcas: ["b"], dados: { tema: "rh" } }, { id: 2003, nome: "Avulsa", marcas: ["c"], dados: null }, { id: 2004, nome: "Beltrano, Loja (2)", marcas: [], dados: {} }]));
    const ids = async (q) => bom(await q.gte("id", 2000).order("id")).map((l) => l.id);
    igual(await ids(linhas().select("id").or('nome.eq."Silva, \\"Zé\\" (matriz)",nome.eq.Avulsa')), [2001, 2003]);
    igual(await ids(linhas().select("id").or('nome.ilike."%(MATRIZ)%",and(id.gt.2002,dados.is.null)')), [2001, 2003]);
    igual(await ids(linhas().select("id").or('nome.in.("Avulsa","50% off_x"),marcas.cs.{a}')), [2001, 2002, 2003]);
    igual(await ids(linhas().select("id").in("nome", ["Beltrano, Loja (2)", "Avulsa"])), [2003, 2004]);
    igual(await ids(linhas().select("id").not("nome", "in", '("Avulsa")')), [2001, 2002, 2004]);
    igual(await ids(linhas().select("id").contains("marcas", ["b"])), [2001, 2002]);
    igual(await ids(linhas().select("id").overlaps("marcas", ["a", "c"])), [2001, 2003]);
    igual(await ids(linhas().select("id").eq("dados->>tema", "vendas")), [2001]);
    igual(await ids(linhas().select("id").not("dados->tema", "is", null)), [2001, 2002]);
    igual(await ids(linhas().select("id").ilike("nome", "50\\% off\\_x")), [2002]);
    igual(await ids(linhas().select("id").match({ nome: "Avulsa", id: 2003 })), [2003]);
    igual(await ids(linhas().select("id").textSearch("nome", "avulsa", { config: "portuguese" })), [2003]);
    igual(await ids(linhas().select("id").in("id", [])), []);
  });
  await teste("números, datas, JSON, apelido e conversão saem como o Postgres monta", async () => {
    const r = await fetch(`${URL_TESTE}/rest/v1/conferir_linhas?select=valor,dia,criado_em,dados,tema:dados->>tema,n:dados->n,txt:id::text&id=eq.2001`, { headers: { apikey: chaves().servico, authorization: `Bearer ${chaves().servico}` } });
    igual(await r.text(), '[{"valor":9.90,"dia":null,"criado_em":"2026-01-02T03:04:05+00:00","dados":{"n": 1, "tema": "vendas"},"tema":"vendas","n":1,"txt":"2001"}]');
  });
  await teste("single sem linha dá PGRST116; maybeSingle devolve null; várias linhas também falham", async () => {
    const e = ruim(await linhas().select("id").eq("id", -1).single(), "PGRST116", 406);
    igual(e.details, "The result contains 0 rows");
    igual(bom(await linhas().select("id").eq("id", -1).maybeSingle()), null);
    ruim(await linhas().select("id").lt("id", 4).single(), "PGRST116", 406);
  });
  await teste("count estimado e planejado", async () => {
    igual((await linhas().select("id", { count: "estimated" }).lt("id", 11)).count, 10);
    verdade((await linhas().select("id", { count: "planned" })).count > 0, "count planned vazio");
  });

  secao("Gravação");
  await teste("insert, upsert (mescla e ignora), update e delete com retorno", async () => {
    igual(bom(await linhas().insert({ id: 3001, nome: "nova" }).select("id, valor").single()), { id: 3001, valor: 9.9 });
    igual((await linhas().insert({ id: 3002, nome: "sem retorno" })).status, 201);
    const up = await linhas().upsert([{ id: 3001, nome: "trocada" }, { id: 3003, nome: "criada" }]).select("id, nome").order("id");
    igual([up.status, bom(up)], [201, [{ id: 3001, nome: "trocada" }, { id: 3003, nome: "criada" }]]);
    igual((await linhas().upsert({ id: 3001, nome: "de novo" })).status, 200, "upsert que só atualiza");
    igual(bom(await linhas().upsert({ id: 3001, nome: "ignorada" }, { ignoreDuplicates: true }).select("id")), []);
    bom(await linhas().upsert({ id: 3004, nome: "por apelido", apelido: "a1" }, { onConflict: "apelido" }));
    igual(bom(await linhas().upsert({ id: 3004, nome: "por apelido 2", apelido: "a1" }, { onConflict: "apelido" }).select("nome").single()).nome, "por apelido 2");
    igual(bom(await linhas().insert([{ id: 3005, nome: "a", valor: 5 }, { id: 3006, nome: "b" }], { defaultToNull: false }).select("valor").order("id")).map((l) => l.valor), [5, 9.9], "missing=default");
    igual(bom(await linhas().update({ nome: "mudou" }).in("id", [3001, 3002]).select("nome, filial:branches(codigo)")), Array(2).fill({ nome: "mudou", filial: null }));
    igual(bom(await linhas().delete().gte("id", 3000).select("id")).length, 6);
  });
  await teste("chave duplicada, chave estrangeira, coluna errada, obrigatório e RLS", async () => {
    const dup = ruim(await linhas().insert({ id: 1, nome: "x" }), "23505", 409, "duplicate key value");
    igual(dup.details, "Key (id)=(1) already exists.");
    ruim(await linhas().insert({ id: 4001, nome: "x", filial_id: crypto.randomUUID() }), "23503", 409);
    ruim(await linhas().insert({ id: 4001, nome: null }), "23502", 400);
    ruim(await linhas().insert({ id: 4001, nome: "x", inventada: 1 }), "PGRST204", 400);
    ruim(await gerente.from("conferir_linhas").insert({ id: 4001, nome: "x" }), "42501", 403, "row-level security");
  });
  await teste("update/delete sem filtro é recusado e single sem linha desfaz a gravação", async () => {
    ruim(await linhas().delete(), "21000", 400, "DELETE requires a WHERE clause");
    ruim(await linhas().update({ nome: "x" }), "21000", 400);
    ruim(await linhas().update({ nome: "não pode ficar" }).in("id", [1, 2]).select("id").single(), "PGRST116", 406);
    igual((await linhas().select("id", { count: "exact", head: true }).eq("nome", "não pode ficar")).count, 0);
  });

  secao("Funções (rpc)");
  await teste("escalar, parâmetro padrão, sobrecarga, void e setof com embed", async () => {
    igual(bom(await servico.rpc("conferir_soma", { p_a: 2, p_b: 3 })), 5);
    igual(bom(await servico.rpc("conferir_soma", { p_a: 2 })), 12);
    igual(bom(await servico.rpc("conferir_soma", { p_texto: "oi" })), "texto oi");
    const v = await servico.rpc("conferir_vazia");
    igual([v.status, v.data, v.error], [204, null, null]);
    igual(bom(await servico.rpc("conferir_filiais").select("codigo, organizations(nome_fantasia)").eq("codigo", "F301").single()), { codigo: "F301", organizations: { nome_fantasia: "NAZÁRIO" } });
  });
  await teste("tabela com filtro, ordem, limite, total e corte de 1.000", async () => {
    igual(bom(await servico.rpc("conferir_tabela", { p_ate: 20 }).gt("n", 17).order("n", { ascending: false })), [{ n: 20, nome: "item 20" }, { n: 19, nome: "item 19" }, { n: 18, nome: "item 18" }]);
    const r = await servico.rpc("conferir_tabela", { p_ate: 1500 }, { count: "exact" }).order("n").limit(2000);
    igual([bom(r).length, r.count, r.status], [1000, 1500, 206]);
  });
  await teste("exceções: P0001 com dica e detalhe, PTxxx, permissão, divisão por zero e tempo esgotado", async () => {
    const e = ruim(await servico.rpc("conferir_erro", { p_tipo: "regra" }), "P0001", 400, "Mês já travado");
    igual([e.hint, e.details], ["Peça para destravar", "competência 2026-11"]);
    ruim(await servico.rpc("conferir_erro", { p_tipo: "status" }), "PT409", 409, "Conflito de versão");
    ruim(await servico.rpc("conferir_erro", { p_tipo: "permissao" }), "42501", 403);
    ruim(await servico.rpc("conferir_erro", { p_tipo: "outro" }), "22012", 400);
    ruim(await servico.rpc("conferir_lenta"), "57014", 500, "statement timeout");
  });
  await teste("função ou parâmetro que não existe", async () => {
    ruim(await servico.rpc("nao_existe"), "PGRST202", 404);
    ruim(await servico.rpc("conferir_soma", { p_errado: 1 }), "PGRST202", 404);
  });
  await teste("GET é somente leitura, e função STABLE também", async () => {
    ruim(await servico.rpc("conferir_grava", {}, { get: true }), "25006", 405, "read-only transaction");
    ruim(await servico.rpc("conferir_grava_estavel"), "25006", 405);
    igual(bom(await servico.rpc("conferir_grava")), 9001);
  });

  secao("Arquivos (storage)");
  const pdf = new Blob(["%PDF-1.4 conferir"], { type: "application/pdf" });
  const doc = `filial-documentos/${filiais.F001}/conferir ${Date.now()}.pdf`;
  const docs = (c) => c.storage.from("documentos");
  await teste("envio, repetido, substituição e bloqueio por RLS", async () => {
    bom(await docs(admin).upload(doc, pdf));
    ruim(await docs(admin).upload(doc, pdf), "409", null, "already exists");
    bom(await docs(admin).upload(doc, new TextEncoder().encode("%PDF-1.4 trocado"), { contentType: "application/pdf", upsert: true }));
    ruim(await docs(gerente).upload(doc.replace(".pdf", "-b.pdf"), pdf), "403", null, "row-level security");
    ruim(await docs(anon).upload(doc.replace(".pdf", "-c.pdf"), pdf), "403", null, "row-level security");
  });
  await teste("tipo, tamanho e nome fora da regra", async () => {
    ruim(await docs(admin).upload(`${doc}.txt`, new Blob(["oi"], { type: "text/plain" })), "415", null, "mime type text/plain is not supported");
    ruim(await docs(admin).upload(`${doc}-g.pdf`, new Blob([new Uint8Array(21 * 1024 * 1024)], { type: "application/pdf" })), "413", null, "exceeded the maximum allowed size");
    ruim(await docs(admin).upload("filial-documentos/ação.pdf", pdf), "400", null, "Invalid key");
  });
  await teste("URL assinada abre sem login, respeita validade e o caminho", async () => {
    const { signedUrl } = bom(await docs(gerente).createSignedUrl(doc, 60, { download: "contrato.pdf" }));
    const r = await fetch(signedUrl);
    igual([r.status, await r.text(), r.headers.get("content-type")], [200, "%PDF-1.4 trocado", "application/pdf"]);
    verdade(r.headers.get("content-disposition").includes("contrato.pdf"), "sem o nome para baixar");
    igual((await fetch(signedUrl.replace("/conferir", "/outro"))).status, 400, "outro caminho com o mesmo token");
    const curta = bom(await docs(admin).createSignedUrl(doc, 1)).signedUrl;
    await new Promise((ok) => setTimeout(ok, 1600));
    igual((await fetch(curta)).status, 400, "URL vencida");
    const varias = bom(await docs(admin).createSignedUrls([doc, "filial-documentos/nada.pdf"], 60));
    igual(varias.map((v) => !!v.signedUrl), [true, false]);
  });
  await teste("quem não pode ver recebe 'não encontrado', inclusive no download e no apagar", async () => {
    const extrato = `extratos/conferir-${Date.now()}.txt`;
    const cofre = (c) => c.storage.from("conciliacao");
    bom(await cofre(admin).upload(extrato, new Blob(["x"], { type: "text/plain" })));
    ruim(await cofre(gerente).createSignedUrl(extrato, 60), "404", null, "Object not found");
    verdade((await cofre(gerente).download(extrato)).error, "o gerente baixou um arquivo da conciliação");
    igual(bom(await docs(gerente).remove([doc])), [], "apagar sem permissão");
    igual(await bom(await docs(admin).download(doc)).text(), "%PDF-1.4 trocado");
    igual(bom(await docs(admin).list(doc.split("/").slice(0, 2).join("/"))).map((o) => o.name), [doc.split("/").at(-1)]);
    igual(bom(await docs(admin).remove([doc])).length, 1);
    igual(bom(await cofre(servico).remove([extrato])).length, 1);
  });

  await teste("endereço assinado de envio: quem recebe não precisa de permissão, e só vale para aquele arquivo", async () => {
    const entrada = (c) => c.storage.from("entrada");
    const caminho = `pessoa/${crypto.randomUUID()}/${crypto.randomUUID()}`;
    ruim(await entrada(admin).createSignedUploadUrl(caminho), "403", null, "row-level security");
    const { token } = bom(await entrada(servico).createSignedUploadUrl(caminho));
    ruim(await entrada(anon).uploadToSignedUrl(`${caminho}-outro`, token, pdf), "400");
    ruim(await entrada(anon).uploadToSignedUrl(caminho, "token.inventado.x", pdf), "400");
    bom(await entrada(anon).uploadToSignedUrl(caminho, token, pdf, { contentType: "application/pdf" }));
    ruim(await entrada(anon).uploadToSignedUrl(caminho, token, pdf), "409", null, "already exists");
    verdade((await entrada(admin).download(caminho)).error, "o administrador leu a área de chegada pela API");
    const lido = bom(await entrada(servico).download(caminho));
    igual([lido.type, await lido.text()], ["application/pdf", "%PDF-1.4 conferir"]);
    igual(bom(await entrada(servico).remove([caminho])).length, 1);
  });

  secao("Limites da homologação");
  await teste("o que não é coberto responde 501, e net.* nunca sai para a rede", async () => {
    igual((await fetch(`${URL_TESTE}/functions/v1/qualquer`, { method: "POST" })).status, 501);
    ruim(await servico.from("branches").select("id").csv(), "HOMOLOGACAO", 501);
    await comBanco(async (db) => {
      await db.query("select net.http_post(url := 'https://exemplo.invalid/x', body := '{}')");
      igual((await db.query("select method, url from net.http_request_queue")).rows, [{ method: "POST", url: "https://exemplo.invalid/x" }]);
    }, BANCO_TESTE);
  });
  await teste("sem apikey ou com token adulterado não entra", async () => {
    igual((await fetch(`${URL_TESTE}/rest/v1/branches`)).status, 401);
    const r = await fetch(`${URL_TESTE}/rest/v1/branches`, { headers: { apikey: chaves().anon, authorization: `Bearer ${chaves().servico.slice(0, -4)}AAAA` } });
    igual([r.status, (await r.json()).code], [401, "PGRST301"]);
  });
}
