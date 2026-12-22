// Dados fictícios da homologação. Aqui fica só a base comum: empresas, filiais, funcionários, usuários e vínculos.
// Cada módulo tem o arquivo dele: homologacao/dados/<modulo>.mjs exportando `export async function semear(db, ctx)`.
// Os arquivos rodam em ordem alfabética, numa transação só, depois da base.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { guardarArquivo } from "./api/storage.mjs";
import { comBanco } from "./banco.mjs";
import { PASTA_SEMEADO, usarPastaPropria } from "./config.mjs";
import { criarUsuarios } from "./usuarios.mjs";

const PASTA_MODULOS = path.join(import.meta.dirname, "dados");
const ORIGEM = "homologacao-fct-v1"; // a semente de tudo: não mude, senão mudam todos os ids e números

/** UUID que depende só do rótulo: o mesmo rótulo dá sempre o mesmo id. */
export function idFixo(rotulo) {
  const h = crypto.createHash("sha1").update(`${ORIGEM}:${rotulo}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Números "aleatórios" que saem sempre iguais para o mesmo rótulo (mulberry32). */
function sorteio(rotulo) {
  let a = parseInt(crypto.createHash("sha1").update(`${ORIGEM}:${rotulo}`).digest("hex").slice(0, 8), 16);
  const proximo = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const inteiro = (min, max) => min + Math.floor(proximo() * (max - min + 1));
  return {
    inteiro,
    /** valor em reais com centavos, entre min e max */
    dinheiro: (min, max) => inteiro(Math.round(min * 100), Math.round(max * 100)) / 100,
    escolher: (lista) => lista[inteiro(0, lista.length - 1)],
    chance: (p) => proximo() < p,
  };
}

/** Hoje em São Paulo. HOMOLOG_HOJE=AAAA-MM-DD fixa outra data para os dados. */
export function hojeDosDados() {
  const fixa = process.env.HOMOLOG_HOJE;
  if (fixa && !/^\d{4}-\d{2}-\d{2}$/.test(fixa)) throw new Error("HOMOLOG_HOJE precisa ser AAAA-MM-DD.");
  return fixa || new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/** CNPJ/CPF fictício com os dígitos verificadores certos. */
function comDigitos(base, pesos) {
  let n = base;
  for (const p of pesos) {
    const resto = [...n].reduce((s, d, i) => s + Number(d) * p[p.length - n.length + i], 0) % 11;
    n += resto < 2 ? 0 : 11 - resto;
  }
  return n;
}
const PESOS_CNPJ = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
export function cnpjFicticio(empresa, estabelecimento) {
  const n = comDigitos(`999999${String(empresa).padStart(2, "0")}${String(estabelecimento).padStart(4, "0")}`, [PESOS_CNPJ, [6, ...PESOS_CNPJ]]);
  return n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
}
const PESOS_CPF = [10, 9, 8, 7, 6, 5, 4, 3, 2];
export function cpfFicticio(numero) {
  return comDigitos(String(numero).padStart(9, "0"), [PESOS_CPF, [11, ...PESOS_CPF]]).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
}

/**
 * O que cada módulo recebe em `ctx`:
 *   hoje, dia(n), mes(n)      "AAAA-MM-DD": hoje, n dias a partir de hoje e o dia 1º do mês n meses a partir deste
 *   id(rotulo)                uuid fixo — ex.: ctx.id("chamado:1")
 *   sorteio(rotulo)           { inteiro(min,max), dinheiro(min,max), escolher(lista), chance(p) }, sempre igual para o mesmo rótulo
 *   empresas                  { VARELA, NAZARIO, TESTE_C } → { id, nome_fantasia, razao_social }
 *   filiais                   { F001: { id, codigo, nome, regional, empresa, ativo } ... }
 *   funcionarios              [{ id, nome, cargo, filial: "F001", branch_id, status, ... }]
 *   usuarios                  { admin: { id, email, nome, papel, filial, branch_id, employee_id } ... } (chaves em usuarios.mjs)
 *   inserir(tabela, linhas)   grava em lote; todas as linhas com as mesmas chaves (coluna ausente fica no padrão do banco)
 *   arquivo({ bucket, caminho, conteudo, tipo, dono })   grava um arquivo no Storage
 *   log(texto)
 */
function criarContexto(db, log) {
  const hoje = hojeDosDados();
  const mover = (fn) => {
    const d = new Date(`${hoje}T12:00:00Z`);
    fn(d);
    return d.toISOString().slice(0, 10);
  };
  return {
    hoje, id: idFixo, sorteio, log,
    dia: (n) => mover((d) => d.setUTCDate(d.getUTCDate() + n)),
    mes: (n) => mover((d) => d.setUTCMonth(d.getUTCMonth() + n, 1)),
    empresas: {}, filiais: {}, funcionarios: [], usuarios: {},
    async inserir(tabela, linhas) {
      if (!linhas.length) return 0;
      const colunas = Object.keys(linhas[0]);
      const diferente = linhas.findIndex((l) => Object.keys(l).length !== colunas.length || !colunas.every((c) => c in l));
      if (diferente >= 0) throw new Error(`inserir(${tabela}): a linha ${diferente} tem chaves diferentes da primeira`);
      const alvo = (tabela.includes(".") ? tabela : `public.${tabela}`).split(".").map((p) => db.escapeIdentifier(p)).join(".");
      const cols = colunas.map((c) => db.escapeIdentifier(c)).join(", ");
      for (let i = 0; i < linhas.length; i += 2000) {
        await db.query(`insert into ${alvo} (${cols}) select ${cols} from jsonb_populate_recordset(null::${alvo}, $1::jsonb)`, [JSON.stringify(linhas.slice(i, i + 2000))]);
      }
      return linhas.length;
    },
    arquivo: (a) => guardarArquivo(db, a),
  };
}

// ---------------------------------------------------------------- base comum

// nome_fantasia é chave no código e no banco (DRE, Omie, caixa): por isso VARELA e NAZÁRIO. O resto é inventado.
const EMPRESAS = [
  { chave: "VARELA", nome_fantasia: "VARELA", razao_social: "Empresa Fictícia A Medicamentos Ltda" },
  { chave: "NAZARIO", nome_fantasia: "NAZÁRIO", razao_social: "Empresa Fictícia B Medicamentos Ltda" },
  { chave: "TESTE_C", nome_fantasia: "EMPRESA C", razao_social: "Empresa Fictícia C Medicamentos Ltda" },
];

// regional também é chave: decide o coordenador e o grupo da DRE (Vale do Itajaí → ITAJAÍ, Blumenau → BLUMENAU). `equipe` = nº de fichas no RH.
const FILIAIS = [
  { codigo: "F001", nome: "Filial 01 – Centro", regional: "Sul", empresa: "VARELA", equipe: 7 },
  { codigo: "F002", nome: "Filial 02 – Beira-Rio", regional: "Sul", empresa: "VARELA", equipe: 5 },
  { codigo: "F003", nome: "Filial 03 – Estação", regional: "Sul", empresa: "VARELA", equipe: 4 },
  { codigo: "F004", nome: "Filial 04 – Jardim", regional: "Sul", empresa: "VARELA", equipe: 3 },
  { codigo: "F005", nome: "Filial 05 – Universitária", regional: "Sul", empresa: "VARELA", equipe: 3 },
  { codigo: "F101", nome: "Filial 101 – Alto da Serra", regional: "Serra", empresa: "VARELA", equipe: 3 },
  { codigo: "F102", nome: "Filial 102 – Praça", regional: "Serra", empresa: "VARELA", equipe: 2 },
  { codigo: "F103", nome: "Filial 103 – Rodoviária", regional: "Serra", empresa: "VARELA", equipe: 2 },
  { codigo: "F201", nome: "Filial 201 – Porto", regional: "Vale do Itajaí", empresa: "VARELA", equipe: 2 },
  { codigo: "F301", nome: "Filial 301 – Avenida", regional: "Oeste", empresa: "NAZARIO", equipe: 4 },
  { codigo: "F302", nome: "Filial 302 – Mercado", regional: "Oeste", empresa: "NAZARIO", equipe: 2 },
  { codigo: "F303", nome: "Filial 303 – Colina", regional: "Oeste", empresa: "NAZARIO", equipe: 1 },
  { codigo: "F501", nome: "Filial 501 – Vila Nova", regional: "Blumenau", empresa: "NAZARIO", equipe: 1 },
  { codigo: "F423", nome: "Escritório – Administrativo", regional: "Administrativo", empresa: "NAZARIO", equipe: 1 },
  { codigo: "F901", nome: "Filial 901 – Fechada", regional: "Sul", empresa: "TESTE_C", equipe: 0, ativo: false },
];

const CARGOS = ["Gerente de loja", "Farmacêutico(a)", "Operador(a) de caixa", "Líder de loja", "Atendente", "Balconista", "Entregador(a)"];

async function semearBase(db, ctx) {
  for (const [i, e] of EMPRESAS.entries()) ctx.empresas[e.chave] = { ...e, id: ctx.id(`empresa:${e.chave}`), cnpj: cnpjFicticio(i + 1, 1) };
  await ctx.inserir("organizations", Object.values(ctx.empresas).map(({ id, razao_social, nome_fantasia, cnpj }) => ({ id, razao_social, nome_fantasia, cnpj })));

  const estabelecimento = {};
  for (const f of FILIAIS) {
    const n = (estabelecimento[f.empresa] = (estabelecimento[f.empresa] ?? 0) + 1);
    const e = ctx.empresas[f.empresa];
    ctx.filiais[f.codigo] = { ativo: true, ...f, id: ctx.id(`filial:${f.codigo}`), organization_id: e.id, cnpj: cnpjFicticio(EMPRESAS.findIndex((x) => x.chave === f.empresa) + 1, n) };
  }
  await ctx.inserir("branches", Object.values(ctx.filiais).map((f, i) => ({
    id: f.id, organization_id: f.organization_id, codigo: f.codigo, nome: f.nome, cnpj: f.cnpj, cidade: `Cidade Teste ${f.regional}`, estado: "SC", regional: f.regional,
    endereco: `Rua Fictícia, ${100 + i}`, telefone: `(48) 3000-${String(i + 1).padStart(4, "0")}`, email: `${f.codigo.toLowerCase()}@homologacao.local`, ativo: f.ativo, razao_social: ctx.empresas[f.empresa].razao_social,
  })));
  await ctx.inserir("departments", Object.values(ctx.filiais).map((f) => ({ id: ctx.id(`setor:${f.codigo}`), branch_id: f.id, nome: "Loja" })));

  const s = ctx.sorteio("funcionarios");
  let n = 0;
  for (const f of Object.values(ctx.filiais)) {
    for (let i = 0; i < f.equipe; i++) {
      const numero = String(++n).padStart(3, "0");
      // situações diferentes para as telas terem o que mostrar, sempre longe das fichas ligadas a login
      const status = numero === "006" ? "ferias" : numero === "019" ? "afastado" : numero === "022" || numero === "031" ? "desligado" : "ativo";
      ctx.funcionarios.push({
        id: ctx.id(`funcionario:${numero}`), nome: `Colaborador ${numero}`, filial: f.codigo, branch_id: f.id, department_id: ctx.id(`setor:${f.codigo}`),
        cargo: f.codigo === "F423" ? "Auxiliar administrativo" : CARGOS[i % CARGOS.length], matricula: String(1000 + n), cpf: cpfFicticio(n), status, tipo_contrato: "clt",
        data_nascimento: `${s.inteiro(1970, 2003)}-${String(s.inteiro(1, 12)).padStart(2, "0")}-${String(s.inteiro(1, 28)).padStart(2, "0")}`,
        data_admissao: ctx.dia(-s.inteiro(120, 2500)), data_desligamento: status === "desligado" ? ctx.dia(-s.inteiro(10, 60)) : null,
        email: `colaborador.${numero}@homologacao.local`, telefone: `(48) 90000-${String(n).padStart(4, "0")}`, horas_mes: 220,
      });
    }
  }
  await ctx.inserir("employees", ctx.funcionarios.map((f) => Object.fromEntries(Object.entries(f).filter(([coluna]) => coluna !== "filial"))));

  // responsável de cada filial = o gerente dela
  for (const g of ctx.funcionarios.filter((f) => f.cargo === "Gerente de loja" && f.status === "ativo")) {
    await db.query("update public.branches set responsavel_employee_id = $2, responsavel_nome = $3 where id = $1", [g.branch_id, g.id, g.nome]);
  }
  ctx.usuarios = await criarUsuarios(db, ctx);
}

// ---------------------------------------------------------------- execução

const modulos = () => (fs.existsSync(PASTA_MODULOS) ? fs.readdirSync(PASTA_MODULOS).filter((f) => f.endsWith(".mjs") && !f.startsWith("_")).sort() : []);

/** Muda quando muda qualquer arquivo de dados: diz se é preciso semear de novo. */
export function hashDosDados() {
  const h = crypto.createHash("sha256");
  const arquivos = [import.meta.filename, path.join(import.meta.dirname, "usuarios.mjs"), ...fs.globSync("**/*", { cwd: PASTA_MODULOS }).sort().map((f) => path.join(PASTA_MODULOS, f))];
  for (const f of arquivos) if (fs.existsSync(f) && fs.statSync(f).isFile()) h.update(path.basename(f)).update(fs.readFileSync(f));
  return h.digest("hex").slice(0, 16);
}

/** Grava a base e todos os módulos (ou só a base). `db` = conexão como `postgres` (fora do RLS). */
export async function semear(db, { log = () => {}, soBase = false } = {}) {
  const ctx = criarContexto(db, log);
  await db.query("begin");
  try {
    await db.query("set local timezone = 'America/Sao_Paulo'");
    await semearBase(db, ctx);
    log(`base: ${EMPRESAS.length} empresas, ${FILIAIS.length} filiais, ${ctx.funcionarios.length} funcionários, ${Object.keys(ctx.usuarios).length} usuários`);
    for (const m of soBase ? [] : modulos()) {
      const t0 = Date.now();
      const { semear: semearModulo } = await import(pathToFileURL(path.join(PASTA_MODULOS, m)).href);
      if (typeof semearModulo !== "function") throw new Error(`homologacao/dados/${m} precisa exportar a função semear(db, ctx).`);
      await semearModulo(db, ctx).catch((e) => {
        throw new Error(`homologacao/dados/${m}: ${e.message}${e.detail ? ` — ${e.detail}` : ""}${e.where ? `\n  em: ${e.where.split("\n")[0]}` : ""}`, { cause: e });
      });
      log(`dados/${m}: ok (${Date.now() - t0} ms)`);
    }
    await db.query("commit");
  } catch (e) {
    await db.query("rollback").catch(() => {});
    throw e;
  }
}

// O iniciar.mjs roda este arquivo num processo à parte (node dados.mjs <banco>): vale sempre o código que está no disco.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  usarPastaPropria(PASTA_SEMEADO);
  await comBanco(async (db) => {
    await semear(db, { log: (t) => console.log(`[homologação] ${t}`) });
    await db.query("analyze");
  }, process.argv[2]).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
