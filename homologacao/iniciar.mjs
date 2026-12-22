// Sobe a homologação (banco + API) e fica no ar até Ctrl+C ou `node homologacao/parar.mjs`.
//   --app      sobe também o portal (next dev) em http://127.0.0.1:3100
//   --limpar   volta banco e arquivos para os dados de teste originais (também funciona com a homologação já no ar)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { iniciarApi } from "./api.mjs";
import { apagarAntigo, copiarBanco, ligarPostgres, marcaDoBanco, marcarBanco, prepararModelo, trocarBanco, vigiar } from "./banco.mjs";
import {
  BANCO, BANCO_MODELO, BANCO_RESERVA, BANCO_SEMEADO, ARQUIVO_EMAILS, ARQUIVO_PROCESSOS, HOST, LOG_API, PASTA, PASTA_ARQUIVOS, PASTA_MODELO_ARQUIVOS, PORTA_APP, RAIZ, URL_API, URL_APP, chaves, exigirLocal, garantirPasta,
} from "./config.mjs";
import { hashDosDados, hojeDosDados } from "./dados.mjs";

const OPCOES = new Set(process.argv.slice(2));
const LOG_APP = path.join(PASTA, "portal.log");
const log = (texto) => console.log(`[homologação] ${texto}`);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- dados

/** Liga o Postgres. Se outro comando (testes, conferir.mjs) o abriu, espera ele terminar: quando ele sair, o banco sai junto. */
async function ligarMeuPostgres() {
  for (let i = 0; ; i++) {
    const banco = await ligarPostgres({ log });
    if (banco.proprio) return { pid: banco.pid, parar: () => banco.parar({ esperar: 30 }) };
    await banco.parar();
    if (i === 0) log("O banco está aberto por outro comando. Esperando terminar...");
    if (i === 300) throw new Error("O banco continua aberto. Se não houver nenhum outro comando rodando: node homologacao/parar.mjs");
    await dormir(1000);
  }
}

/** Garante o banco semeado (migrações + dados de teste), de onde o banco em uso é copiado. */
async function prepararSemeado(hashModelo) {
  const marca = `${hashModelo}.${hashDosDados()}.${hojeDosDados()}`;
  if ((await marcaDoBanco(BANCO_SEMEADO)) === marca && fs.existsSync(PASTA_MODELO_ARQUIVOS)) return marca;
  log("Gravando os dados de teste...");
  await copiarBanco(BANCO_MODELO, BANCO_SEMEADO);
  await new Promise((ok, falha) => {
    const p = spawn(process.execPath, [path.join(import.meta.dirname, "dados.mjs"), BANCO_SEMEADO], { stdio: ["ignore", "inherit", "pipe"], windowsHide: true });
    let erros = "";
    p.stderr.on("data", (t) => (erros += t));
    p.on("error", falha);
    p.on("close", (codigo) => (codigo ? falha(new Error(`Os dados de teste não entraram (o banco em uso ficou como estava).\n${erros.trim()}`)) : ok()));
  });
  await marcarBanco(BANCO_SEMEADO, marca);
  return marca;
}

let reserva = Promise.resolve();
/** Deixa pronta, em segundo plano, a cópia que o próximo --limpar vai usar. */
function prepararReserva() {
  reserva = (async () => {
    await apagarAntigo(BANCO);
    const marca = await marcaDoBanco(BANCO_SEMEADO);
    if (marca && (await marcaDoBanco(BANCO_RESERVA)) !== marca) await copiarBanco(BANCO_SEMEADO, BANCO_RESERVA, marca);
  })().catch(() => {}); // sem reserva (ex.: encerrou no meio), o --limpar copia na hora
}

/** Recria o banco em uso e os arquivos a partir do semeado. */
async function zerar(marca) {
  if ((await marcaDoBanco(BANCO_RESERVA)) !== marca) await copiarBanco(BANCO_SEMEADO, BANCO_RESERVA, marca);
  await trocarBanco(BANCO_RESERVA, BANCO);
  fs.rmSync(PASTA_ARQUIVOS, { recursive: true, force: true });
  fs.cpSync(PASTA_MODELO_ARQUIVOS, PASTA_ARQUIVOS, { recursive: true });
  fs.rmSync(ARQUIVO_EMAILS, { force: true });
}

/** Deixa o banco em uso pronto. Refaz sozinho quando as migrações ou os dados de teste mudaram. */
async function prepararBanco({ limpar }) {
  await reserva;
  const { hash } = await prepararModelo({ log });
  const atual = await marcaDoBanco(BANCO);
  const semData = (m) => m?.split(".").slice(0, 2).join(".");
  const esperada = `${hash}.${hashDosDados()}`;
  if (!limpar && semData(atual) === esperada) {
    const dia = atual.split(".")[2];
    if (dia !== hojeDosDados()) log(`Os dados de teste são do dia ${dia}. Para trazer para hoje: node homologacao/iniciar.mjs --limpar`);
    return prepararReserva();
  }
  if (atual && !limpar) log("As migrações ou os dados de teste mudaram: recriando o banco.");
  await zerar(await prepararSemeado(hash));
  log("Banco pronto, com os dados de teste originais.");
  prepararReserva();
}

// ---------------------------------------------------------------- portal

const INTEGRACOES = ["TRIER_URL", "TRIER_USUARIO", "TRIER_SENHA", "OMIE_URL", "BUNKER_AUTH_CODE", "ANTHROPIC_API_KEY", "GOOGLE_MAPS_API_KEY", "IA_MODELO"];

/** Nomes definidos em arquivos .env* da pasta do portal (só os nomes: os valores não são usados nem mostrados). */
function nomesNosArquivosEnv() {
  return [".env", ".env.local", ".env.development", ".env.development.local"].flatMap((arquivo) => {
    const caminho = path.join(RAIZ, arquivo);
    if (!fs.existsSync(caminho)) return [];
    const nomes = [...fs.readFileSync(caminho, "utf8").matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((m) => m[1]);
    log(`${arquivo} encontrado: ${nomes.length} variáveis ignoradas (a homologação só usa valores locais).`);
    return nomes;
  });
}

/** Ambiente do portal: só valores desta máquina. */
function ambienteDoPortal() {
  const k = chaves();
  const env = { ...process.env };
  for (const nome of Object.keys(env)) if (/^(TRIER|OMIE|BUNKER|ANTHROPIC|GOOGLE|SUPABASE|VERCEL|NEXT_PUBLIC|IA)_|^(CRON_SECRET|NODE_ENV)$/.test(nome)) delete env[nome];
  // vazio, e não ausente: assim o Next não deixa um .env.local esquecido na pasta preencher o valor
  for (const nome of [...INTEGRACOES, ...nomesNosArquivosEnv()]) env[nome] = "";
  Object.assign(env, {
    NEXT_PUBLIC_SUPABASE_URL: URL_API, NEXT_PUBLIC_SUPABASE_ANON_KEY: k.anon, SUPABASE_SERVICE_ROLE_KEY: k.servico, NEXT_PUBLIC_SITE_URL: URL_APP, CRON_SECRET: k.cron,
    NEXT_TELEMETRY_DISABLED: "1",
    // cinto de segurança: chamada para fora da máquina cai numa porta fechada (vale para o fetch/https do Node e para o Turbopack)
    HTTP_PROXY: "http://127.0.0.1:9", HTTPS_PROXY: "http://127.0.0.1:9", ALL_PROXY: "http://127.0.0.1:9", NO_PROXY: "127.0.0.1,localhost", NODE_USE_ENV_PROXY: "1",
  });
  exigirLocal(env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL");
  return env;
}

const matarArvore = (pid) => (process.platform === "win32" ? ["taskkill", "/PID", String(pid), "/T", "/F"] : ["kill", "-TERM", String(pid)]);

async function subirPortal() {
  if (await fetch(URL_APP, { redirect: "manual", signal: AbortSignal.timeout(3000) }).then(() => true, (e) => e.name === "TimeoutError")) throw new Error(`A porta ${PORTA_APP} já está em uso por outro programa. Escolha outra com HOMOLOG_PORTA_APP.`);
  const saida = fs.openSync(LOG_APP, "w");
  const next = path.join(RAIZ, "node_modules", "next", "dist", "bin", "next");
  const processo = spawn(process.execPath, [next, "dev", "-p", String(PORTA_APP), "-H", HOST], { cwd: RAIZ, env: ambienteDoPortal(), stdio: ["ignore", saida, saida], windowsHide: true });
  fs.closeSync(saida);
  let caiu = false;
  processo.on("exit", () => (caiu = true));
  processo.on("error", () => (caiu = true));
  const vigia = vigiar("portal", matarArvore(processo.pid));
  const parar = async () => {
    const [programa, ...args] = matarArvore(processo.pid);
    if (!caiu) spawnSync(programa, args, { windowsHide: true, stdio: "ignore" });
    for (let i = 0; i < 50 && !caiu; i++) await dormir(100);
    vigia.dispensar();
  };
  for (const limite = Date.now() + 240_000; ; await dormir(500)) {
    if (caiu || Date.now() > limite) {
      await parar();
      throw new Error(`O portal ${caiu ? "fechou sozinho" : "não respondeu em 4 minutos"}. Fim de ${LOG_APP}:\n${fs.readFileSync(LOG_APP, "utf8").split("\n").slice(-15).join("\n")}`);
    }
    if (await fetch(`${URL_APP}/login`, { redirect: "manual", signal: AbortSignal.timeout(120_000) }).then((r) => r.status < 500, () => false)) return { pid: processo.pid, parar };
  }
}

// ---------------------------------------------------------------- execução

/** Homologação já no ar? Devolve { pid } ou null. */
const noAr = () => fetch(`${URL_API}/homologacao/saude`, { signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null), () => null);

async function principal() {
  const desconhecida = [...OPCOES].find((o) => !["--app", "--limpar"].includes(o));
  if (desconhecida) throw new Error(`Opção desconhecida: ${desconhecida}. Use --app e/ou --limpar.`);
  // trava: nunca com a produção
  exigirLocal(URL_API, "URL da API");
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) exigirLocal(process.env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL deste terminal");
  garantirPasta();

  const outra = await noAr();
  if (outra) {
    if (OPCOES.has("--app")) throw new Error(`A homologação já está no ar (PID ${outra.pid}). Para subir com o portal, rode antes: node homologacao/parar.mjs`);
    if (OPCOES.has("--limpar")) {
      const r = await fetch(`${URL_API}/homologacao/limpar`, { method: "POST", headers: { "x-controle": chaves().controle } });
      if (!r.ok) throw new Error(`Não consegui limpar: ${await r.text()}`);
      log("Banco e arquivos voltaram para os dados de teste originais.");
    }
    return console.log(`HOMOLOGAÇÃO PRONTA (já estava no ar, PID ${outra.pid})`);
  }

  const abertos = [];
  let saindo = null;
  const encerrar = (codigo = 0) => (saindo ??= (async () => {
    log("Encerrando...");
    for (const a of abertos.reverse()) await a.parar().catch((e) => console.error(`[homologação] ${e.message}`));
    fs.rmSync(ARQUIVO_PROCESSOS, { force: true });
    log("Encerrada.");
    process.exit(codigo);
  })());
  for (const sinal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(sinal, () => encerrar(0));

  try {
    const banco = await ligarMeuPostgres();
    abertos.push(banco);
    await prepararBanco({ limpar: OPCOES.has("--limpar") });
    const api = await iniciarApi({ parar: () => encerrar(0), limpar: () => prepararBanco({ limpar: true }) });
    abertos.push(api);
    const processos = { pid: process.pid, postgres: banco.pid ?? null, portal: null, desde: new Date().toISOString() };
    fs.writeFileSync(ARQUIVO_PROCESSOS, JSON.stringify(processos, null, 2));
    if (OPCOES.has("--app")) {
      log("Subindo o portal (a primeira compilação demora)...");
      const portal = await subirPortal();
      abertos.push(portal);
      fs.writeFileSync(ARQUIVO_PROCESSOS, JSON.stringify({ ...processos, portal: portal.pid }, null, 2));
    }
    console.log(`\nHOMOLOGAÇÃO PRONTA
  API (faz o papel do Supabase)  ${URL_API}
  ${OPCOES.has("--app") ? `Portal                         ${URL_APP}` : "Portal                         não subiu (use --app)"}
  Entrar com                     admin@homologacao.local, gerente@homologacao.local... (lista e senha em homologacao/usuarios.mjs)
  Pedidos e erros da API         ${LOG_API}
  Encerrar                       Ctrl+C aqui, ou: node homologacao/parar.mjs\n`);
  } catch (e) {
    console.error(`[homologação] ${e.message}`);
    await encerrar(1);
  }
}

await principal().catch((e) => {
  console.error(`[homologação] ${e.message}`);
  process.exitCode = 1;
});
