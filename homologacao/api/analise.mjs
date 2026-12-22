// Leitura dos parâmetros da URL com a mesma gramática do PostgREST (QueryParams.hs): select, filtros, or/and, order.
import { ErroApi, naoCoberto } from "./erros.mjs";

const LETRA = /[\p{L}0-9_ $]/u;
const OPERADORES = { neq: "<>", cs: "@>", cd: "<@", ov: "&&", sl: "<<", sr: ">>", nxr: "&<", nxl: "&>", adj: "-|-" };
const COM_QUANTIDADE = { eq: "=", gte: ">=", gt: ">", lte: "<=", lt: "<", like: "like", ilike: "ilike", match: "~", imatch: "~*" };
const BUSCA = { fts: "to_tsquery", plfts: "plainto_tsquery", phfts: "phraseto_tsquery", wfts: "websearch_to_tsquery" };
const TESTES_IS = { null: "NULL", not_null: "NOT NULL", true: "TRUE", false: "FALSE", unknown: "UNKNOWN" };

class Leitor {
  constructor(texto, rotulo) {
    this.t = texto;
    this.i = 0;
    this.rotulo = rotulo;
  }
  get fim() {
    return this.i >= this.t.length;
  }
  ve(s) {
    return this.t.startsWith(s, this.i);
  }
  come(s) {
    if (!this.ve(s)) return false;
    this.i += s.length;
    return true;
  }
  espaco() {
    while (this.t[this.i] === " " || this.t[this.i] === "\t") this.i++;
  }
  /** Tenta ler; se falhar volta para onde estava (o `try` do Parsec). */
  tenta(fn) {
    const i = this.i;
    try {
      return fn();
    } catch (e) {
      if (!(e instanceof ErroApi) || e.code !== "PGRST100") throw e;
      this.i = i;
      return undefined;
    }
  }
  falha(esperado) {
    const achou = this.fim ? "unexpected end of input" : `unexpected ${JSON.stringify(this.t[this.i])}`;
    throw new ErroApi(400, "PGRST100", `"${this.rotulo}" (line 1, column ${this.i + 1})`, `${achou} expecting ${esperado}`);
  }
  exige(s, esperado = JSON.stringify(s)) {
    if (!this.come(s)) this.falha(esperado);
  }
  enquanto(teste) {
    const i = this.i;
    while (!this.fim) {
      const c = String.fromCodePoint(this.t.codePointAt(this.i));
      if (!teste(c)) break;
      this.i += c.length;
    }
    return this.t.slice(i, this.i);
  }

  entreAspas() {
    this.exige('"');
    let v = "";
    while (!this.fim && this.t[this.i] !== '"') {
      if (this.t[this.i] === "\\") this.i++;
      v += this.t[this.i++] ?? "";
    }
    this.exige('"');
    return v;
  }
  identificador() {
    const v = this.enquanto((c) => LETRA.test(c));
    if (!v) this.falha("field name (* or [a..z0..9_$])");
    return v.trim();
  }
  nomeDeCampo() {
    if (this.ve('"')) return this.entreAspas();
    const partes = [this.identificador()];
    while (this.ve("-") && !this.ve("->")) {
      this.i++;
      partes.push(this.identificador());
    }
    return partes.join("-");
  }
  /** Caminho JSON: ->chave, ->>chave, ->0 */
  caminhoJson() {
    const passos = [];
    while (this.ve("->")) {
      const texto = this.come("->>") || (this.come("->"), false);
      const indice = this.tenta(() => {
        const sinal = this.come("-") ? "-" : "";
        const n = this.enquanto((c) => c >= "0" && c <= "9");
        if (!n || !(this.fim || ["->", "::", ".", ",", ")"].some((s) => this.ve(s)))) this.falha("digit");
        return Number(sinal + n);
      });
      if (indice !== undefined) {
        passos.push({ texto, indice });
        continue;
      }
      let chave;
      if (this.ve('"')) chave = this.entreAspas();
      else {
        const parte = () => this.enquanto((c) => !"(-:.,>)".includes(c)).trim() || this.falha("any non reserved character different from: .,>()");
        chave = parte();
        while (this.ve("-") && !this.ve("->")) {
          this.i++;
          chave += "-" + parte();
        }
      }
      passos.push({ texto, chave });
    }
    return passos;
  }
  campo() {
    this.espaco();
    const nome = this.nomeDeCampo();
    const caminho = this.caminhoJson();
    this.espaco();
    return { nome, caminho };
  }
}

// ---------------------------------------------------------------- select

/** "id,nome,filial:branches!inner(codigo)" → árvore de campos e relações. */
export function lerSelect(texto) {
  const l = new Leitor(texto, `failed to parse select parameter (${texto})`);
  const itens = lerCampos(l);
  if (!l.fim) l.falha('"," or end of input');
  return itens;
}

function lerCampos(l) {
  const itens = [];
  l.espaco();
  if (l.fim || l.ve(")")) return itens;
  do {
    l.espaco();
    itens.push(l.tenta(() => lerRelacao(l)) ?? lerColuna(l));
    l.espaco();
  } while (l.come(","));
  return itens;
}

function apelido(l) {
  return l.tenta(() => {
    const nome = l.nomeDeCampo();
    l.espaco();
    if (!l.ve(":") || l.ve("::")) l.falha('":"');
    l.i++;
    l.espaco();
    return nome;
  });
}

function lerRelacao(l) {
  const espalhar = l.come("...");
  const alias = espalhar ? undefined : apelido(l);
  const nome = l.nomeDeCampo();
  let dica, juncao;
  while (l.come("!")) {
    const p = l.nomeDeCampo();
    if (p === "inner" || p === "left") juncao ??= p;
    else dica ??= p;
  }
  l.espaco();
  l.exige("(");
  if (nome === "count") l.falha("field name");
  const itens = lerCampos(l);
  l.exige(")", '"," or ")"');
  return { relacao: nome, alias, dica, juncao, espalhar, itens };
}

function lerColuna(l) {
  const fimDoItem = () => l.fim || l.ve(",") || l.ve(")");
  if (l.come("*")) {
    l.espaco();
    if (!fimDoItem()) l.falha('"," or end of input');
    return { coluna: "*", caminho: [] };
  }
  const alias = apelido(l);
  const { nome, caminho } = l.campo();
  const cast = l.come("::") ? l.identificador() : undefined;
  if (l.ve(".") || l.ve("(")) {
    if (/^\.?(sum|avg|count|max|min)?\(\)/.test(l.t.slice(l.i)) || nome === "count") {
      throw new ErroApi(400, "PGRST123", "Use of aggregate functions is not allowed");
    }
  }
  l.espaco();
  if (!fimDoItem()) l.falha('"->", "::", ".", ")", "," or end of input');
  return { coluna: nome, caminho, cast, alias };
}

// ---------------------------------------------------------------- filtros

/** Operação do filtro: "not.eq.5", "in.(a,b)", "is.null"... `valor` lê o resto (muda dentro de or=/and=). */
function lerOperacao(l, valor) {
  const nao = !!l.tenta(() => (l.exige("not"), l.exige("."), true));
  const prefixo = (s) => l.tenta(() => (l.exige(s), l.exige("."), true));
  if (prefixo("in")) return { nao, op: "in", valores: lerLista(l) };
  if (prefixo("is")) {
    const resto = l.t.slice(l.i).toLowerCase();
    const chave = Object.keys(TESTES_IS).find((k) => resto.startsWith(k));
    if (!chave) l.falha("isVal: (null, not_null, true, false, unknown)");
    l.i += chave.length;
    return { nao, op: "is", teste: TESTES_IS[chave] };
  }
  if (prefixo("isdistinct")) return { nao, op: "isdistinct", valor: valor(l) };
  for (const [nome, funcao] of Object.entries(BUSCA)) {
    const r = l.tenta(() => {
      l.exige(nome);
      let lingua;
      if (l.come("(")) {
        lingua = l.enquanto((c) => /[\p{L}0-9_]/u.test(c));
        l.exige(")");
      }
      l.exige(".");
      return { nao, op: "fts", funcao, lingua };
    });
    if (r) return { ...r, valor: valor(l) };
  }
  for (const [nome, sql] of Object.entries(OPERADORES)) if (prefixo(nome)) return { nao, op: "simples", sql, valor: valor(l) };
  for (const [nome, sql] of Object.entries(COM_QUANTIDADE)) {
    const r = l.tenta(() => {
      l.exige(nome);
      const quantidade = l.come("(any)") ? "ANY" : l.come("(all)") ? "ALL" : null;
      l.exige(".");
      return { nao, op: "comparar", nome, sql, quantidade };
    });
    if (r) return { ...r, valor: valor(l) };
  }
  return l.falha("operator (eq, gt, ...)");
}

/** Lista do in: aspas protegem vírgula e parêntese; sem aspas, o valor termina neles (como no PostgREST). */
function lerLista(l) {
  l.espaco();
  l.exige("(");
  l.espaco();
  const valores = [];
  do {
    const comAspas = l.ve('"') && l.tenta(() => {
      const v = l.entreAspas();
      if (!l.fim && !l.ve(",") && !l.ve(")")) l.falha('"," or ")"');
      return v;
    });
    valores.push(typeof comAspas === "string" ? comAspas : l.enquanto((c) => c !== "," && c !== ")"));
  } while (l.come(","));
  l.espaco();
  l.exige(")", '"," or ")"');
  return valores;
}

const valorInteiro = (l) => {
  const v = l.t.slice(l.i);
  l.i = l.t.length;
  return v;
};

/** Valor dentro de or=(...)/and=(...): com aspas, {lista}, ou até a próxima vírgula/parêntese. */
const valorEmLogica = (l) => {
  if (l.ve('"')) {
    const v = l.tenta(() => {
      const x = l.entreAspas();
      if (!l.fim && !l.ve(",") && !l.ve(")")) l.falha('"," or ")"');
      return x;
    });
    if (v !== undefined) return v;
  }
  const lista = /^\{[^{}]*\}/.exec(l.t.slice(l.i));
  if (lista) {
    l.i += lista[0].length;
    return lista[0];
  }
  return l.enquanto((c) => c !== "," && c !== ")");
};

/** Chave do filtro: "relacao.relacao.coluna->json" */
export function lerCaminho(chave) {
  const l = new Leitor(chave, `failed to parse tree path (${chave})`);
  const partes = [l.nomeDeCampo()];
  while (l.come(".")) partes.push(l.nomeDeCampo());
  const caminho = l.caminhoJson();
  if (!l.fim) l.falha('"." or end of input');
  return { relacoes: partes.slice(0, -1), campo: { nome: partes.at(-1), caminho } };
}

export function lerFiltro(chave, valor) {
  const { relacoes, campo } = lerCaminho(chave);
  return { relacoes, no: { campo, ...lerOperacao(new Leitor(valor, `failed to parse filter (${valor})`), valorInteiro) } };
}

/** O valor parece um filtro ("eq.1")? Serve para separar filtro de parâmetro no RPC por GET. */
export function pareceFiltro(valor) {
  try {
    lerOperacao(new Leitor(valor, ""), valorInteiro);
    return true;
  } catch {
    return false;
  }
}

/** or=(...), and=(...), not.or=(...), relacao.or=(...) */
export function lerLogica(chave, valor) {
  const partes = chave.split(".");
  const op = partes.pop();
  const nao = partes.at(-1) === "not" ? !!partes.pop() : false;
  const l = new Leitor(op + valor, `failed to parse logic tree (${valor})`);
  const no = lerNoLogico(l);
  // o PostgREST ignora o que sobra depois do parêntese final; o aviso ajuda a achar busca com ")" sem aspas
  const sobra = l.t.slice(l.i);
  return { relacoes: partes.map((p) => p.replaceAll('"', "")), no: nao ? { ...no, nao: !no.nao } : no, sobra };
}

function lerNoLogico(l) {
  const filtro = l.tenta(() => {
    const campo = l.campo();
    l.exige(".");
    return { campo, ...lerOperacao(l, valorEmLogica) };
  });
  if (filtro) return filtro;
  const nao = !!l.tenta(() => (l.exige("not"), l.exige("."), true));
  const e = l.come("and") ? "AND" : l.come("or") ? "OR" : l.falha("logic operator (and, or)");
  l.espaco();
  l.exige("(");
  const filhos = [];
  do {
    l.espaco();
    filhos.push(lerNoLogico(l));
    l.espaco();
  } while (l.come(","));
  l.exige(")", '"," or ")"');
  l.espaco();
  return { logica: e, nao, filhos };
}

// ---------------------------------------------------------------- order, limite

/** "nome.asc.nullslast,employees(nome).desc" */
export function lerOrdem(texto) {
  const l = new Leitor(texto, `failed to parse order (${texto})`);
  const termos = [];
  do {
    const relacionada = l.tenta(() => {
      l.espaco();
      const relacao = l.nomeDeCampo();
      l.exige("(");
      const campo = l.campo();
      l.exige(")");
      return { relacao, campo };
    });
    const termo = relacionada ?? { campo: l.campo() };
    if (l.come(".asc")) termo.sentido = "ASC";
    else if (l.come(".desc")) termo.sentido = "DESC";
    if (l.come(".nullsfirst")) termo.nulos = "NULLS FIRST";
    else if (l.come(".nullslast")) termo.nulos = "NULLS LAST";
    l.espaco();
    if (!l.fim && !l.ve(",")) l.falha('"," or end of input');
    termos.push(termo);
  } while (l.come(","));
  return termos;
}

/** columns="a","b" */
export function lerColunas(texto) {
  const l = new Leitor(texto, `failed to parse columns parameter (${texto})`);
  const nomes = [];
  do {
    l.espaco();
    nomes.push(l.nomeDeCampo());
    l.espaco();
  } while (l.come(","));
  if (!l.fim) l.falha('"," or end of input');
  return nomes;
}

const RESERVADOS = new Set(["select", "columns", "on_conflict", "order", "limit", "offset"]);

/**
 * Separa a query string: select, filtros, lógica, ordem e limites (inclusive os de relação, "employees.order=...").
 * `rpcGet`: chaves sem operador viram parâmetros da função.
 */
export function lerPedido(params, { rpcGet = false } = {}) {
  const p = { filtros: [], ordens: [], limites: [], argumentos: [] };
  for (const [chave, valor] of params) {
    const fim = chave.slice(chave.lastIndexOf(".") + 1);
    if (chave === "select") p.select = lerSelect(valor);
    else if (chave === "columns") p.colunas = lerColunas(valor);
    else if (chave === "on_conflict") p.conflito = lerColunas(valor);
    else if (fim === "order") p.ordens.push({ relacoes: chave.split(".").slice(0, -1), termos: lerOrdem(valor) });
    else if (fim === "limit" || fim === "offset") {
      const n = Number(valor);
      if (valor === "" || !Number.isInteger(n)) continue; // valor inválido é ignorado, como no PostgREST
      p.limites.push({ relacoes: chave.split(".").slice(0, -1), [fim === "limit" ? "limite" : "salto"]: n });
    } else if (fim === "and" || fim === "or") p.filtros.push(lerLogica(chave, valor));
    else if (RESERVADOS.has(chave)) throw naoCoberto(`o parâmetro ${chave}`);
    else if (rpcGet && !chave.includes(".") && !pareceFiltro(valor)) p.argumentos.push([chave, valor]);
    else p.filtros.push(lerFiltro(chave, valor));
  }
  return p;
}
