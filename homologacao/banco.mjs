// Postgres 17 embutido da homologação: liga/desliga, monta o banco-modelo com TODAS as migrações e zera em segundos.
// Uso direto: node homologacao/banco.mjs [--refazer]  → liga, prepara o modelo, mostra o resumo e desliga.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import {
  ARQUIVO_MIGRACOES, BANCO, BANCO_MODELO, BANCO_SEMEADO, HOST, LOG_PG, PASTA, PASTA_MIGRACOES, PASTA_PG, PORTA_BANCO, chaves, garantirPasta,
} from "./config.mjs";

/** Dono do cluster (superusuário, como no Supabase). As migrações rodam como `postgres`, que lá também não é superusuário. */
const SUPER = "supabase_admin";
const BASE_SQL = path.join(import.meta.dirname, "banco", "supabase.sql");

/**
 * Trocas feitas EM MEMÓRIA na hora de aplicar (os arquivos de supabase/migrations nunca são alterados).
 * `tipo`: "ambiente" = a máquina não tem a extensão; "achado" = a migração não roda num banco vazio (ou diverge da produção).
 * `de` precisa existir no arquivo: se a migração mudar e o trecho sumir, a montagem para e avisa.
 */
export const ADAPTACOES = [
  {
    arquivo: "0003_security_hardening.sql",
    tipo: "achado",
    depois: `
do $adaptacao$
declare
  p record;
  troca constant text := '(^|[^a-z_.])(sou_admin|tem_papel|pode_ver_filial|pode_rh_filial|pode_ver_employee|pode_ver_ticket)[(]';
begin
  for p in select * from pg_policies where schemaname = 'public' and concat(qual, with_check) ~ troca loop
    execute format('alter policy %I on public.%I', p.policyname, p.tablename)
      || coalesce(' using (' || regexp_replace(p.qual, troca, '\\1private.\\2(', 'g') || ')', '')
      || coalesce(' with check (' || regexp_replace(p.with_check, troca, '\\1private.\\2(', 'g') || ')', '');
  end loop;
end $adaptacao$;
drop function public.pode_ver_ticket(uuid), public.pode_ver_employee(uuid), public.pode_rh_filial(uuid),
  public.pode_ver_filial(uuid), public.tem_papel(public.app_role[]), public.sou_admin(), public.meu_papel();`,
    motivo: "o arquivo diz, em nota, que as políticas da 0002 foram recriadas com private.* e que as funções de public.* foram removidas, mas não traz esse SQL; sem ele, 32 políticas ficam presas à regra antiga (sem admin_sistema, cargos de diretoria etc.)",
  },
  {
    arquivo: "0105_vendas_hoje.sql",
    tipo: "ambiente",
    de: "create extension if not exists pg_cron;",
    para: "-- [homologação] pg_cron: o esquema cron de mentira já existe",
    motivo: "o Postgres embutido não traz pg_cron; o esquema cron da base só anota a agenda e nunca executa",
  },
  {
    arquivo: "0105_vendas_hoje.sql",
    tipo: "ambiente",
    de: "create extension if not exists pg_net with schema extensions;",
    para: "-- [homologação] pg_net: o esquema net de mentira já existe",
    motivo: "o Postgres embutido não traz pg_net; net.http_* só anota o pedido em tabela e nunca sai para a rede",
  },
  {
    arquivo: "0141_dre_sem_itajai_blumenau.sql",
    tipo: "achado",
    de: "if (select count(*) from public.dre_filiais_bloqueadas) <> 9 then",
    para: "if (select count(*) from public.dre_filiais_bloqueadas) not in (0, 9) then",
    motivo: "correção de dados de produção: exige as 9 filiais F201–F205 e F501–F504 já cadastradas; num banco vazio não há filial nenhuma",
  },
  {
    arquivo: "0142_dre_set_contabilidade_varela.sql",
    tipo: "achado",
    de: "if exists (select 1 from _nova n left join public.branches b on b.codigo = n.codigo",
    para: "if exists (select 1 from public.branches) and exists (select 1 from _nova n left join public.branches b on b.codigo = n.codigo",
    motivo: "correção de dados de produção: exige as 38 filiais da VARELA já cadastradas",
  },
  {
    arquivo: "0150_dre_out_impostos_sinal.sql",
    tipo: "achado",
    de: "if (select count(*) from private.dre_contabil_bkp_2026_11_18_impostos_sinal) <> 2",
    para: "if exists (select 1 from public.branches) and (select count(*) from private.dre_contabil_bkp_2026_11_18_impostos_sinal) <> 2",
    motivo: "correção de dados de produção: exige que os dois lançamentos corrigidos já estejam gravados (a segunda condição, da soma, dá nulo no vazio e não barra)",
  },
];

/**
 * Higiene: as próprias migrações gravam dado real (contas bancárias, nomes de pessoas). Aqui vira valor fictício,
 * logo depois da última migração. Os códigos que o programa usa como chave continuam iguais.
 */
export const HIGIENE = [
  {
    motivo: "contas bancárias da empresa gravadas por migração: apelido, agência, conta e códigos do Omie viram fictícios",
    sql: `with n as (select id, row_number() over (order by id) as i from public.fin_contas_bancarias)
      update public.fin_contas_bancarias c
         set apelido = 'Conta de teste ' || lpad(n.i::text, 2, '0'), agencia = '000' || n.i, conta = '00000-' || n.i, observacao = null,
             omie_varela = case when c.omie_varela is null then null else 9100000000 + n.i end,
             omie_nazario = case when c.omie_nazario is null then null else 9200000000 + n.i end
        from n where n.id = c.id`,
  },
  {
    motivo: "nomes de pessoas da equipe de tele-vendas gravados por migração: viram \"Vendedor de teste 0N\" (o código do vendedor fica)",
    sql: `with n as (select vendedor_codigo, row_number() over (order by vendedor_codigo) as i from public.vendas_televendas_vendedores)
      update public.vendas_televendas_vendedores v set nome = 'Vendedor de teste ' || lpad(n.i::text, 2, '0') from n where n.vendedor_codigo = v.vendedor_codigo`,
  },
  { motivo: "histórico que as correções de dados deixam (cita valores e filiais da produção): apagado", sql: "delete from public.audit_logs" },
];

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const id = (nome) => `"${String(nome).replaceAll('"', '""')}"`;

/** Executáveis do Postgres para este sistema (pacote @embedded-postgres/<plataforma>). */
async function binarios() {
  const so = { win32: "windows", linux: "linux", darwin: "darwin" }[process.platform];
  return import(`@embedded-postgres/${so}-${process.arch}`);
}

/** Conexão direta com o banco (padrão: dono das migrações, que não passa por RLS). */
export function cliente(banco = BANCO, usuario = "postgres", extra = {}) {
  return new pg.Client({ host: HOST, port: PORTA_BANCO, user: usuario, password: chaves().senhaBanco, database: banco, application_name: "homologacao", ...extra });
}

/** Abre a conexão, entrega para a função e fecha no fim. */
export async function comBanco(fn, banco = BANCO, usuario = "postgres") {
  const db = cliente(banco, usuario);
  db.on("error", () => {}); // banco desligado no meio: quem espera a consulta já recebe o erro
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end().catch(() => {});
  }
}

// ---------------------------------------------------------------- processo

function portaAberta() {
  return new Promise((ok) => {
    const s = net.connect({ host: HOST, port: PORTA_BANCO }, () => (s.destroy(), ok(true)));
    s.on("error", () => ok(false));
    s.setTimeout(1000, () => (s.destroy(), ok(false)));
  });
}

/** O processo que está na porta é o NOSSO cluster? (mesma pasta de dados) */
async function nossoNoAr() {
  if (!(await portaAberta())) return false;
  try {
    const pasta = await comBanco(async (db) => (await db.query("show data_directory")).rows[0].data_directory, "postgres", SUPER);
    if (path.resolve(pasta).toLowerCase() === PASTA_PG.toLowerCase()) return true;
  } catch (e) {
    if (["57P03"].includes(e.code)) return false; // ainda ligando
  }
  throw new Error(`A porta ${PORTA_BANCO} já está em uso por outro programa. Feche-o ou use HOMOLOG_PORTA_BANCO.`);
}

async function criarCluster(log) {
  const { initdb } = await binarios();
  log("Criando o Postgres local (só na primeira vez)...");
  const senha = path.join(PASTA, `senha-${process.pid}.tmp`);
  fs.writeFileSync(senha, chaves().senhaBanco + "\n");
  try {
    const r = spawnSync(initdb, [
      `--pgdata=${PASTA_PG}`, `--username=${SUPER}`, `--pwfile=${senha}`, "--auth=scram-sha-256", "--encoding=UTF8",
      "--locale=C", "--locale-provider=builtin", "--builtin-locale=C.UTF-8", "--no-sync",
    ], { encoding: "utf8", windowsHide: true, env: { ...process.env, LC_MESSAGES: "C" } });
    if (r.status !== 0) throw new Error(`initdb falhou (${r.status}): ${r.stderr || r.stdout || r.error?.message}`);
  } finally {
    fs.rmSync(senha, { force: true });
  }
}

/** Configuração enxuta: pouca memória, sem gravação garantida em disco (os dados são descartáveis), hora em UTC como no Supabase. */
const PARAMETROS = {
  listen_addresses: HOST, max_connections: 50, shared_buffers: "64MB", work_mem: "8MB", maintenance_work_mem: "64MB",
  max_worker_processes: 4, max_parallel_workers_per_gather: 0, wal_level: "minimal", max_wal_senders: 0, max_wal_size: "512MB",
  fsync: "off", synchronous_commit: "off", full_page_writes: "off", jit: "off", timezone: "UTC", log_timezone: "UTC",
  search_path: '"$user", public, extensions', "password_encryption": "scram-sha-256", log_min_messages: "warning", lc_messages: "C",
};

/** Quem usa o Postgres segura esta trava (compartilhada). Quem o ligou só desliga quando todos soltam. */
const TRAVA_USO = 7422;

/** Usa o Postgres que outro comando ligou. Devolve null se ele está justamente desligando. */
async function pegarEmprestado() {
  const db = cliente("postgres", SUPER);
  db.on("error", () => {});
  try {
    await db.connect();
    await db.query("select pg_advisory_lock_shared($1)", [TRAVA_USO]);
  } catch {
    return null;
  }
  const { stream } = db.connection;
  stream.unref(); // esquecer o parar() não pode prender o processo
  return { proprio: false, parar: () => (stream.ref(), db.end().catch(() => {})) };
}

/** Há um Postgres vivo na pasta de dados? (pode estar terminando de desligar) */
function pastaEmUso() {
  try {
    return process.kill(Number(fs.readFileSync(path.join(PASTA_PG, "postmaster.pid"), "utf8").split("\n")[0]), 0);
  } catch {
    return false;
  }
}

/**
 * Liga o Postgres, ou pega emprestado o que outro comando já ligou. Vários comandos podem usar o mesmo ao mesmo tempo.
 * `parar()` solta o emprestado; no que esta chamada ligou, espera os outros terminarem (até `esperar` segundos) e desliga.
 * Se o Node morrer sem avisar, o vigia (vigia.mjs) desliga o banco.
 */
export async function ligarPostgres({ log = () => {} } = {}) {
  garantirPasta();
  while (await nossoNoAr()) {
    const emprestado = await pegarEmprestado();
    if (emprestado) return emprestado;
    await dormir(300);
  }
  for (let i = 0; i < 100 && pastaEmUso(); i++) await dormir(200);
  const { postgres, pg_ctl } = await binarios();
  if (!fs.existsSync(path.join(PASTA_PG, "PG_VERSION"))) await criarCluster(log);

  const opcoes = Object.entries(PARAMETROS).flatMap(([k, v]) => ["-c", `${k}=${v}`]);
  const saida = fs.openSync(LOG_PG, "w");
  let caiu = null;
  const processo = spawn(postgres, ["-D", PASTA_PG, "-p", String(PORTA_BANCO), ...opcoes], { stdio: ["ignore", saida, saida], windowsHide: true, env: { ...process.env, LC_MESSAGES: "C" } });
  processo.on("exit", (codigo) => (caiu = codigo ?? -1));
  processo.on("error", (e) => (caiu = e.message));
  fs.closeSync(saida);

  const limite = Date.now() + 60_000;
  for (;;) {
    if (caiu !== null) throw new Error(`O Postgres não ligou (${caiu}). Veja ${LOG_PG}:\n${fs.readFileSync(LOG_PG, "utf8").split("\n").slice(-6).join("\n")}`);
    if (await nossoNoAr().catch(() => false)) break;
    if (Date.now() > limite) throw new Error(`O Postgres não respondeu em 60 s. Veja ${LOG_PG}.`);
    await dormir(150);
  }

  const vigia = vigiar("postgres", [pg_ctl, "stop", "-D", PASTA_PG, "-m", "fast", "-t", "20"]);
  let parando = null;
  const desligar = async () => {
    if (caiu === null) spawnSync(pg_ctl, ["stop", "-D", PASTA_PG, "-m", "fast", "-w", "-t", "30"], { windowsHide: true, stdio: "ignore" });
    for (let i = 0; i < 40 && caiu === null; i++) await dormir(100);
    if (caiu === null) processo.kill();
  };
  const parar = ({ esperar = 600 } = {}) => (parando ??= (async () => {
    // com a trava só para ele, ninguém novo entra enquanto o banco desliga
    if (caiu === null) await comBanco(async (db) => {
      if (!(await db.query("select pg_try_advisory_lock($1) as livre", [TRAVA_USO])).rows[0].livre) {
        log("Outro comando ainda usa o banco. Desligo quando ele terminar...");
        await db.query(`set lock_timeout = '${esperar}s'`);
        await db.query("select pg_advisory_lock($1)", [TRAVA_USO]).catch(() => log("Cansei de esperar: desligando assim mesmo."));
      }
      await desligar();
    }, "postgres", SUPER).catch(() => {});
    await desligar();
    vigia.dispensar();
  })());
  await criarPapeis();
  return { proprio: true, pid: processo.pid, parar };
}

/** Desliga o cluster da pasta de dados, ligado por quem for (usado pelo parar.mjs quando o processo dono já morreu). */
export async function desligarPelaPasta() {
  if (!fs.existsSync(path.join(PASTA_PG, "postmaster.pid"))) return false;
  const { pg_ctl } = await binarios();
  return spawnSync(pg_ctl, ["stop", "-D", PASTA_PG, "-m", "fast", "-w", "-t", "30"], { windowsHide: true, stdio: "ignore" }).status === 0;
}

let processoVigia = null;
/**
 * Registra algo aberto por este processo. Se o Node morrer sem avisar (taskkill, janela fechada), o vigia roda o comando.
 * `dispensar()` tira da lista, para quem já fechou direito.
 */
export function vigiar(id, comando) {
  if (!processoVigia) {
    processoVigia = spawn(process.execPath, ["--max-old-space-size=32", path.join(import.meta.dirname, "vigia.mjs")], { stdio: ["pipe", "ignore", "ignore"], detached: true, windowsHide: true });
    processoVigia.on("error", () => {});
    processoVigia.stdin.on("error", () => {});
    processoVigia.unref();
    processoVigia.stdin.unref?.();
  }
  const enviar = (msg) => processoVigia.stdin.write(JSON.stringify(msg) + "\n");
  enviar({ id, comando });
  return { dispensar: () => enviar({ id }) };
}

// ---------------------------------------------------------------- papéis (valem para o cluster todo)

async function criarPapeis() {
  await comBanco(async (db) => {
    if ((await db.query("select 1 from pg_roles where rolname = 'authenticator'")).rowCount) return;
    const senha = db.escapeLiteral(chaves().senhaBanco);
    await db.query(`
      create role postgres login createdb createrole bypassrls replication password ${senha};
      create role anon nologin noinherit;
      create role authenticated nologin noinherit;
      create role service_role nologin noinherit bypassrls;
      create role authenticator login noinherit password ${senha};
      create role supabase_auth_admin login noinherit createrole password ${senha};
      create role supabase_storage_admin login noinherit createrole password ${senha};
      create role dashboard_user nologin createdb createrole replication;
      grant anon, authenticated, service_role to authenticator;
      grant anon, authenticated, service_role to postgres with admin option;
      grant anon, authenticated, service_role to supabase_storage_admin;
      grant authenticator to postgres;
      grant supabase_storage_admin, supabase_auth_admin to postgres;
      grant pg_monitor, pg_read_all_data, pg_signal_backend to postgres;
      alter role anon set statement_timeout = '3s';
      alter role authenticated set statement_timeout = '8s';
      alter role authenticator set statement_timeout = '8s';
      alter role authenticator set lock_timeout = '8s';
      alter role supabase_auth_admin set search_path = 'auth';
      alter role supabase_storage_admin set search_path = 'storage';
    `);
  }, "postgres", SUPER);
}

// ---------------------------------------------------------------- modelo

/** Todas as migrações, em ordem. Com HOMOLOG_MIGRACOES_ATE=0229 o banco para nessa: serve para testar o código novo com o banco ainda sem as últimas. */
export function arquivosDeMigracao() {
  const ate = process.env.HOMOLOG_MIGRACOES_ATE;
  return fs.readdirSync(PASTA_MIGRACOES).filter((f) => f.endsWith(".sql") && (!ate || f.slice(0, 4) <= ate)).sort();
}

/** Muda quando muda qualquer migração, a base do Supabase ou uma adaptação. */
export function hashDoModelo() {
  const h = crypto.createHash("sha256").update("v1").update(fs.readFileSync(BASE_SQL)).update(JSON.stringify([ADAPTACOES, HIGIENE]));
  for (const f of arquivosDeMigracao()) h.update(f).update(fs.readFileSync(path.join(PASTA_MIGRACOES, f)));
  return h.digest("hex").slice(0, 24);
}

/** SQL de uma migração já com as trocas em memória. */
export function sqlDaMigracao(arquivo) {
  let sql = fs.readFileSync(path.join(PASTA_MIGRACOES, arquivo), "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const trocas = ADAPTACOES.filter((a) => a.arquivo === arquivo);
  for (const t of trocas) {
    if (t.antes) sql = `${t.antes}\n${sql}`;
    if (t.depois) sql = `${sql}\n${t.depois}`;
    if (t.de === undefined) continue;
    if (!sql.includes(t.de)) throw new Error(`Adaptação sem efeito em ${arquivo}: o trecho "${t.de.slice(0, 80)}" não existe mais. Revise ADAPTACOES em homologacao/banco.mjs.`);
    sql = sql.replace(t.de, () => t.para);
  }
  return { sql, trocas };
}

export class ErroDeMigracao extends Error {
  constructor(arquivo, linha, erro) {
    super(`A migração ${arquivo} falhou${linha ? ` na linha ${linha}` : ""}: ${erro.message} (${erro.code ?? "sem código"})${erro.detail ? ` — ${erro.detail}` : ""}${erro.where ? `\n  em: ${erro.where.split("\n")[0]}` : ""}`);
    Object.assign(this, { arquivo, linha, codigo: erro.code, original: erro.message });
  }
}

async function comentario(db, banco) {
  return (await db.query("select shobj_description(oid, 'pg_database') as c from pg_database where datname = $1", [banco])).rows[0]?.c ?? null;
}

async function apagarBanco(db, banco) {
  const existe = (await db.query("select datistemplate from pg_database where datname = $1", [banco])).rows[0];
  if (!existe) return;
  if (existe.datistemplate) await db.query(`alter database ${id(banco)} is_template false`);
  await db.query(`drop database ${id(banco)} with (force)`);
}

/** Aplica a base do Supabase e todas as migrações num banco vazio. */
async function montar(banco, log) {
  await comBanco(async (db) => {
    await db.query("begin");
    await db.query(fs.readFileSync(BASE_SQL, "utf8"));
    await db.query("insert into homologacao.config values ('chave_cofre', $1)", [chaves().chaveCofre]);
    await db.query("commit");
  }, banco, SUPER);
  const resultado = await aplicarMigracoes(banco, arquivosDeMigracao());
  await comBanco(async (db) => {
    for (const h of HIGIENE) await db.query(h.sql);
  }, banco);
  log(`${resultado.length} migrações aplicadas (${resultado.filter((r) => r.adaptada.length).length} com adaptação em memória).`);
  return resultado;
}

/** Aplica estes arquivos de migração num banco que já existe. Cada um em uma transação, como o `apply_migration`. */
export async function aplicarMigracoes(banco, arquivos) {
  const resultado = [];
  const db = cliente(banco);
  await db.connect();
  try {
    for (const arquivo of arquivos) {
      const { sql, trocas } = sqlDaMigracao(arquivo);
      const t0 = performance.now();
      try {
        await db.query("begin");
        await db.query(sql);
        await db.query("commit");
      } catch (e) {
        await db.query("rollback").catch(() => {});
        throw new ErroDeMigracao(arquivo, e.position ? sql.slice(0, Number(e.position)).split("\n").length : null, e);
      }
      // `set` de sessão de uma migração não pode vazar para a próxima
      await db.query("reset all");
      resultado.push({ arquivo, ms: Math.round(performance.now() - t0), adaptada: trocas.map((t) => ({ tipo: t.tipo, motivo: t.motivo })) });
    }
  } finally {
    await db.end().catch(() => {});
  }
  return resultado;
}

/** Garante o banco-modelo com as migrações de agora. Só refaz quando o conteúdo delas muda. */
export async function prepararModelo({ log = () => {}, refazer = false } = {}) {
  return comBanco(async (db) => {
    await db.query("select pg_advisory_lock(7421)"); // dois comandos ao mesmo tempo: o segundo espera e aproveita o modelo do primeiro
    const hash = hashDoModelo();
    if (!refazer && (await comentario(db, BANCO_MODELO)) === hash) return { hash, refeito: false };
    log("Montando o banco-modelo com as migrações...");
    const novo = `${BANCO_MODELO}_novo`;
    await apagarBanco(db, novo);
    await db.query(`create database ${id(novo)} owner postgres template template0 encoding 'UTF8' locale_provider builtin builtin_locale 'C.UTF-8' lc_collate 'C' lc_ctype 'C'`);
    const migracoes = await montar(novo, log);
    if (hashDoModelo() !== hash) throw new Error("Uma migração mudou enquanto o banco-modelo era montado. Rode de novo.");
    await apagarBanco(db, BANCO_MODELO);
    await db.query(`alter database ${id(novo)} rename to ${id(BANCO_MODELO)}`);
    await db.query(`alter database ${id(BANCO_MODELO)} is_template true`);
    await db.query(`comment on database ${id(BANCO_MODELO)} is '${hash}'`);
    fs.writeFileSync(ARQUIVO_MIGRACOES, JSON.stringify({ hash, em: new Date().toISOString(), total: migracoes.length, migracoes }, null, 2));
    return { hash, refeito: true, migracoes };
  }, "postgres", SUPER);
}

/** Recria um banco a partir de outro (cópia de arquivos: poucos segundos). `marca` fica no comentário do banco. */
export async function copiarBanco(origem, destino, marca = "") {
  await comBanco(async (db) => {
    await apagarBanco(db, destino);
    // CREATE DATABASE não aceita ninguém conectado na origem
    await db.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()", [origem]);
    // file_copy: no Windows cai de ~20 s para ~7 s, porque não passa bloco a bloco pelo WAL
    await db.query(`create database ${id(destino)} owner postgres template ${id(origem)} strategy file_copy`);
    await db.query(`comment on database ${id(destino)} is ${db.escapeLiteral(marca)}`);
  }, "postgres", SUPER);
}

/** Põe o banco `novo` no lugar do `alvo`. Renomear é instantâneo; o antigo é apagado depois, por `apagarAntigo`. */
export async function trocarBanco(novo, alvo) {
  await comBanco(async (db) => {
    const antigo = `${alvo}_antigo`;
    await apagarBanco(db, antigo);
    if ((await db.query("select 1 from pg_database where datname = $1", [alvo])).rowCount) {
      await db.query(`alter database ${id(alvo)} with allow_connections false`);
      await db.query("select pg_terminate_backend(pid, 5000) from pg_stat_activity where datname = $1", [alvo]);
      await db.query(`alter database ${id(alvo)} rename to ${id(antigo)}`);
    }
    await db.query(`alter database ${id(novo)} rename to ${id(alvo)}`);
  }, "postgres", SUPER);
}

/** Apaga o banco que o `trocarBanco` tirou do lugar. */
export const apagarAntigo = (alvo) => comBanco((db) => apagarBanco(db, `${alvo}_antigo`), "postgres", SUPER);

/** Troca a marca (comentário) de um banco. */
export async function marcarBanco(banco, marca) {
  await comBanco((db) => db.query(`comment on database ${id(banco)} is ${db.escapeLiteral(marca)}`), "postgres", SUPER);
}

/** Marca (comentário) de um banco, ou null se ele não existe. */
export async function marcaDoBanco(banco) {
  return comBanco((db) => comentario(db, banco), "postgres", SUPER);
}

export { BANCO, BANCO_MODELO, BANCO_SEMEADO };

// ---------------------------------------------------------------- execução direta

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const t0 = Date.now();
  let pgLocal;
  try {
    pgLocal = await ligarPostgres({ log: console.log });
    const r = await prepararModelo({ log: console.log, refazer: process.argv.includes("--refazer") });
    console.log(r.refeito ? "Modelo refeito." : "Modelo já estava em dia.", `(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    if (r.refeito) for (const m of r.migracoes.filter((x) => x.adaptada.length)) console.log(`  adaptada: ${m.arquivo} — ${m.adaptada.map((a) => a.motivo).join("; ")}`);
  } catch (e) {
    console.error(e instanceof ErroDeMigracao ? e.message : e);
    process.exitCode = 1;
  } finally {
    await pgLocal?.parar();
  }
}
