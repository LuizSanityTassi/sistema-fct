// Monta o SQL do mesmo jeito que o PostgREST (Plan.hs e QueryBuilder.hs): relações por LATERAL, corpo em JSON feito no Postgres.
import { ErroApi, naoCoberto } from "./erros.mjs";

export const MAX_LINHAS = 1000;

export const id = (n) => `"${String(n).replaceAll('"', '""')}"`;
export const texto = (s) => `'${String(s).replaceAll("'", "''")}'`;

/** Junta os parâmetros ($1, $2...) de uma consulta. */
export class Parametros {
  valores = [];
  p(v) {
    this.valores.push(v);
    return `$${this.valores.length}`;
  }
}

const listaPg = (valores) => `{${valores.map((v) => `"${v.replaceAll("\0", "").replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`).join(",")}}`;

// ---------------------------------------------------------------- relações

function sugestao(nome, opcoes) {
  const dist = (a, b) => {
    let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const linha = [i];
      for (let j = 1; j <= b.length; j++) linha[j] = Math.min(ant[j] + 1, linha[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      ant = linha;
    }
    return ant[b.length];
  };
  let melhor = null;
  for (const o of opcoes) {
    const d = dist(nome, o);
    if (d <= Math.max(2, Math.floor(nome.length / 3)) && (!melhor || d < melhor.d)) melhor = { o, d };
  }
  return melhor?.o ?? null;
}

export function tabelaOuErro(esquema, nome) {
  const t = esquema.tabelas.get(nome);
  if (t) return t;
  const perto = sugestao(nome, esquema.tabelas.keys());
  throw new ErroApi(404, "PGRST205", `Could not find the table 'public.${nome}' in the schema cache`, null, perto ? `Perhaps you meant the table 'public.${perto}'` : null);
}

/** Acha a relação pedida no select. Mesmas regras de nome, dica (!fk, !coluna, !ligação) e desempate do PostgREST. */
function acharRelacao(esquema, origem, alvo, dica) {
  const porNome = (r, n) => r.nome === n;
  const porColuna = (r, n) => r.colunas?.length === 1 && r.colunas[0][0] === n;
  const porColunaAlvo = (r, n) => r.colunas?.length === 1 && r.colunas[0][1] === n;
  const todas = esquema.relacoes.get(origem) ?? [];
  const achadas = todas.filter((r) => {
    if (r.propria && r.tipo !== "M2M") {
      if (dica === undefined) return (r.tipo === "O2M" && r.alvo === alvo) || (r.tipo !== "O2M" && (porNome(r, alvo) || porColuna(r, alvo)));
      return r.alvo === alvo && ((r.tipo === "O2M" && porNome(r, dica)) || (r.tipo !== "O2M" && porColuna(r, dica)));
    }
    if (dica === undefined) return r.alvo === alvo || (r.tipo !== "M2M" && (porNome(r, alvo) || (r.tipo !== "O2M" && porColuna(r, alvo))));
    return r.alvo === alvo && (r.tipo === "M2M" ? r.ligacao.tabela === dica : porNome(r, dica) || porColuna(r, dica) || porColunaAlvo(r, dica));
  });
  if (achadas.length === 1) return achadas[0];
  if (achadas.length === 0) {
    const vistas = [origem, alvo].filter((n) => esquema.tabelas.get(n)?.view);
    if (vistas.length) throw naoCoberto(`embed com a view ${vistas.join(", ")} (${origem} → ${alvo})`);
    const comDica = dica === undefined ? "" : ` using the hint '${dica}'`;
    const perto = sugestao(alvo, new Set(todas.map((r) => r.alvo)));
    throw new ErroApi(400, "PGRST200", `Could not find a relationship between '${origem}' and '${alvo}' in the schema cache`,
      `Searched for a foreign key relationship between '${origem}' and '${alvo}'${comDica} in the schema 'public', but no matches were found.`,
      perto && perto !== alvo ? `Perhaps you meant '${perto}' instead of '${alvo}'.` : null);
  }
  const cardinalidade = { O2O: "one-to-one", M2O: "many-to-one", O2M: "one-to-many", M2M: "many-to-many" };
  const cols = (pares, i) => pares.map((c) => c[i]).join(", ");
  const opcoes = achadas.map((r) => `'${alvo}!${r.tipo === "M2M" ? r.ligacao.tabela : r.nome}'`);
  throw new ErroApi(300, "PGRST201", `Could not embed because more than one relationship was found for '${origem}' and '${alvo}'`,
    achadas.map((r) => ({
      cardinality: cardinalidade[r.tipo],
      embedding: `${r.origem} with ${r.alvo}`,
      relationship: r.tipo === "M2M"
        ? `${r.ligacao.tabela} using ${r.ligacao.nome1}(${cols(r.ligacao.colunas1, 1)}) and ${r.ligacao.nome2}(${cols(r.ligacao.colunas2, 1)})`
        : `${r.nome} using ${r.origem}(${cols(r.colunas, 0)}) and ${r.alvo}(${cols(r.colunas, 1)})`,
    })),
    `Try changing '${alvo}' to one of the following: ${opcoes.join(", ")}. Find the desired relationship in the 'details' key.`);
}

// ---------------------------------------------------------------- plano de leitura

const CAMPO_TUDO = { coluna: "*", caminho: [] };

/** Árvore de leitura a partir do pedido. `raiz`: de onde a tabela principal é lida (tabela, ou pgrst_source em gravação/função). */
export function planejarLeitura(esquema, tabela, pedido, { de = `"public".${id(tabela)}`, nome = `"public".${id(tabela)}`, maximo = MAX_LINHAS } = {}) {
  const montar = (itens, no, profundidade) => {
    no.campos = itens.filter((i) => i.coluna !== undefined);
    no.filhos = itens.filter((i) => i.relacao !== undefined).map((i) => {
      const rel = acharRelacao(esquema, no.tabela, i.relacao, i.dica);
      const alias = `${rel.alvo}_${profundidade}`;
      const filho = {
        tabela: rel.alvo, de: `"public".${id(rel.alvo)} AS ${id(alias)}`, nome: id(alias), rel, relacao: i.relacao, alias: i.alias, juncao: i.juncao, espalhar: i.espalhar,
        agg: [i.relacao, i.alias, profundidade].filter((x) => x !== undefined).join("_"), paraUm: rel.tipo === "M2O" || rel.tipo === "O2O", filtros: [], ordens: [], maximo,
      };
      if (i.espalhar && !filho.paraUm) throw naoCoberto(`spread (...) de relação para-muitos (${i.relacao})`);
      return montar(i.itens, filho, profundidade + 1);
    });
    return no;
  };
  const raiz = montar(pedido.select ?? [CAMPO_TUDO], { tabela, de, nome, tabelaSql: `"public".${id(tabela)}`, filtros: [], ordens: [], maximo }, 1);

  const achar = (relacoes) => relacoes.reduce((no, r) => {
    const f = no.filhos.find((x) => x.relacao === r || x.alias === r);
    if (!f) throw new ErroApi(400, "PGRST108", `'${r}' is not an embedded resource in this request`, null, `Verify that '${r}' is included in the 'select' query parameter.`);
    return f;
  }, raiz);
  for (const f of pedido.filtros) achar(f.relacoes).filtros.push(f.no);
  for (const o of pedido.ordens) achar(o.relacoes).ordens.push(...o.termos);
  for (const l of pedido.limites) Object.assign(achar(l.relacoes), l.limite === undefined ? { salto: l.salto } : { limite: l.limite });
  return raiz;
}

function campoSql(esquema, no, campo) {
  let sql = `${no.nome}.${id(campo.nome)}`;
  if (!campo.caminho?.length) return sql;
  const col = esquema.tabelas.get(no.tabela)?.colunas.get(campo.nome);
  if (col && !col.json) sql = `to_jsonb(${sql})`;
  for (const p of campo.caminho) sql += (p.texto ? "->>" : "->") + (p.indice === undefined ? texto(p.chave) : `${p.indice}`);
  return sql;
}

function itemSql(esquema, no, c) {
  if (c.coluna === "*") return `${no.nome}.*`;
  let sql = campoSql(esquema, no, { nome: c.coluna, caminho: c.caminho });
  if (c.cast) sql = `CAST( ${sql} AS ${c.cast} )`;
  const ultimaChave = [...c.caminho].reverse().find((p) => p.chave !== undefined)?.chave;
  const alias = c.alias ?? (c.caminho.length ? ultimaChave ?? c.coluna : undefined);
  return alias === undefined ? sql : `${sql} AS ${id(alias)}`;
}

function filtroSql(esquema, no, f, par, existe) {
  if (f.filhos) {
    const s = f.filhos.map((x) => filtroSql(esquema, no, x, par, existe)).join(` ${f.logica} `);
    return `${f.nao ? "NOT " : ""}(${s})`;
  }
  // relacao=is.null / not.is.null: testa a relação embutida
  if (f.op === "is" && f.teste === "NULL" && !f.campo.caminho.length) {
    const filho = no.filhos?.find((x) => x.relacao === f.campo.nome || x.alias === f.campo.nome);
    if (filho) return existe ? existe(filho, f.nao) : `${id(filho.agg)} IS ${f.nao ? "" : "NOT "}DISTINCT FROM NULL`;
  }
  const campo = campoSql(esquema, no, f.campo);
  const nao = f.nao ? "NOT " : "";
  switch (f.op) {
    case "is":
      return `${nao}${campo} IS ${f.teste}`;
    case "isdistinct":
      return `${nao}${campo} IS DISTINCT FROM ${par.p(f.valor)}`;
    case "in":
      return `${nao}${campo} = ANY (${f.valores.length === 1 && f.valores[0] === "" ? "'{}'" : par.p(listaPg(f.valores))})`;
    case "fts": {
      const col = esquema.tabelas.get(no.tabela)?.colunas.get(f.campo.nome);
      const lingua = f.lingua ? `${texto(f.lingua)}, ` : "";
      const alvo = col && !col.tsv ? `to_tsvector(${lingua}${campo})` : campo;
      return `${nao}${alvo} @@ ${f.funcao}(${lingua}${par.p(f.valor)})`;
    }
    case "comparar": {
      const valor = f.nome === "like" || f.nome === "ilike" ? f.valor.replaceAll("*", "%") : f.valor;
      const p = par.p(valor);
      return `${nao}${campo} ${f.sql} ${f.quantidade ? `${f.quantidade}(${p})` : p}`;
    }
    default:
      return `${nao}${campo} ${f.sql} ${par.p(f.valor)}`;
  }
}

/** Tabelas extras e condições que ligam a relação à linha de cima. */
function ligacaoSql(pai, no) {
  if (!no.rel) return { extra: "", condicoes: [] };
  if (no.rel.tipo !== "M2M") return { extra: "", condicoes: no.rel.colunas.map(([a, b]) => `${no.nome}.${id(b)} = ${pai.nome}.${id(a)}`) };
  const l = no.rel.ligacao;
  const junta = `"public".${id(l.tabela)}`;
  return {
    extra: `, ${junta}`,
    condicoes: [
      ...l.colunas1.map(([alvo, col]) => `${junta}.${id(col)} = ${pai.nome}.${id(alvo)}`),
      ...l.colunas2.map(([alvo, col]) => `${junta}.${id(col)} = ${no.nome}.${id(alvo)}`),
    ],
  };
}

/** SELECT de um nó da árvore (e dos filhos, por LATERAL). */
export function leituraSql(esquema, no, par, pai = null) {
  const saida = no.campos.map((c) => itemSql(esquema, no, c));
  const juncoes = [];
  for (const f of no.filhos) {
    const agg = id(f.agg);
    const vazio = !f.campos.length && !f.filhos.length;
    const tipo = f.juncao === "inner" ? "INNER" : "LEFT";
    let sub = leituraSql(esquema, vazio ? { ...f, campos: [{ coluna: "*", caminho: [] }] } : f, par, no);
    let cond = "TRUE";
    if (f.espalhar) {
      for (const c of f.campos) {
        if (c.coluna === "*") saida.push(`${agg}.*`);
        else saida.push(`${agg}.${id(c.alias ?? [...c.caminho].reverse().find((p) => p.chave)?.chave ?? c.coluna)}`);
      }
      for (const n of f.filhos) saida.push(`${agg}.${id(n.alias ?? n.relacao)}`);
    } else if (f.paraUm) {
      if (!vazio) saida.push(`row_to_json(${agg}.*)::jsonb AS ${id(f.alias ?? f.relacao)}`);
    } else {
      sub = `SELECT json_agg(${agg})::jsonb AS ${agg} FROM (${sub}) AS ${agg}`;
      if (f.juncao === "inner") cond = `${agg} IS NOT NULL`;
      if (!vazio) saida.push(`COALESCE(${agg}.${agg}, '[]') AS ${id(f.alias ?? f.relacao)}`);
    }
    juncoes.push(` ${tipo} JOIN LATERAL (${sub}) AS ${agg} ON ${cond}`);
  }
  const { extra, condicoes } = ligacaoSql(pai, no);
  const onde = [...condicoes, ...no.filtros.map((f) => filtroSql(esquema, no, f, par))];
  const limite = Math.min(no.limite ?? Infinity, no.maximo);
  return `SELECT ${saida.join(", ")} FROM ${no.de}${extra}${juncoes.join("")}${onde.length ? ` WHERE ${onde.join(" AND ")}` : ""}${ordemSql(esquema, no)}` +
    `${Number.isFinite(limite) ? ` LIMIT ${limite}` : ""}${no.salto ? ` OFFSET ${no.salto}` : ""}`;
}

function ordemSql(esquema, no) {
  if (!no.ordens.length) return "";
  return " ORDER BY " + no.ordens.map((o) => {
    let campo;
    if (o.relacao === undefined) campo = campoSql(esquema, no, o.campo);
    else {
      const f = no.filhos.find((x) => x.relacao === o.relacao || x.alias === o.relacao);
      if (!f) throw new ErroApi(400, "PGRST108", `'${o.relacao}' is not an embedded resource in this request`, null, `Verify that '${o.relacao}' is included in the 'select' query parameter.`);
      if (!f.paraUm) throw new ErroApi(400, "PGRST118", `A related order on '${o.relacao}' is not possible`, `'${no.tabela}' and '${o.relacao}' do not form a many-to-one or one-to-one relationship`);
      campo = campoSql(esquema, { tabela: f.tabela, nome: id(f.agg) }, o.campo);
    }
    return [campo, o.sentido, o.nulos].filter(Boolean).join(" ");
  }).join(", ");
}

/** Contagem exata: só filtros e relações !inner, sem limite nem ordem. */
export function contagemSql(esquema, no, par, pai = null) {
  const { extra, condicoes } = ligacaoSql(pai, no);
  const existe = (f, sim) => `${sim ? "" : "NOT "}EXISTS (${contagemSql(esquema, f, par, no)})`;
  const onde = [
    ...no.filtros.map((f) => filtroSql(esquema, no, f, par, existe)), ...condicoes,
    ...no.filhos.filter((f) => f.juncao === "inner").map((f) => `EXISTS (${contagemSql(esquema, f, par, no)})`),
  ];
  return `SELECT 1 FROM ${no.de}${extra}${onde.length ? ` WHERE ${onde.join(" AND ")}` : ""}`;
}

/** Colunas que o RETURNING precisa devolver: as pedidas, as chaves dos embeds e a chave primária. */
function colunasDeRetorno(esquema, plano) {
  if (plano.campos.some((c) => c.coluna === "*")) return `RETURNING ${plano.tabelaSql}.*`;
  const nomes = new Set(plano.campos.map((c) => c.coluna));
  for (const f of plano.filhos) for (const [a] of f.rel.tipo === "M2M" ? f.rel.ligacao.colunas1 : f.rel.colunas) nomes.add(a);
  for (const c of esquema.tabelas.get(plano.tabela)?.pk ?? []) nomes.add(c);
  return `RETURNING ${[...nomes].map((n) => `${plano.tabelaSql}.${id(n)}`).join(", ")}`;
}

// ---------------------------------------------------------------- gravação

/** Colunas do corpo conferidas contra a tabela (coluna desconhecida = PGRST204, como na produção). */
function colunasDoCorpo(tabela, nomes) {
  return nomes.map((n) => {
    const c = tabela.colunas.get(n);
    if (!c) throw new ErroApi(400, "PGRST204", `Could not find the '${n}' column of '${tabela.nome}' in the schema cache`);
    return c;
  });
}

export const ehObjeto = (corpo) => /^\s*\{/.test(corpo);

/** "FROM (SELECT $1::json ...) ..., LATERAL (SELECT ... FROM json_to_recordset(...))": linhas tipadas a partir do corpo. */
function corpoSql(corpo, colunas, par, { comSelect = false, umaLinha = false, padroes = false } = {}) {
  const objeto = ehObjeto(corpo);
  const nomes = colunas.map((c) => id(c.nome)).join(", ");
  const valor = `(SELECT ${par.p(corpo)}::${padroes ? "jsonb" : "json"} AS json_data) pgrst_payload`;
  let base = "pgrst_payload.json_data";
  let extra = "";
  if (padroes) {
    const objetoPadrao = `jsonb_build_object(${colunas.filter((c) => c.padrao).map((c) => `${texto(c.nome)}, ${c.padrao}`).join(", ")})`;
    extra = objeto
      ? `, LATERAL (SELECT ${objetoPadrao} || pgrst_payload.json_data AS val) pgrst_json_defs`
      : `, LATERAL (SELECT jsonb_agg(${objetoPadrao} || elem) AS val FROM jsonb_array_elements(pgrst_payload.json_data) elem) pgrst_json_defs`;
    base = "pgrst_json_defs.val";
  }
  const j = padroes ? "jsonb" : "json";
  const linhas = colunas.length
    ? `${j}_to_${objeto ? "record" : "recordset"}(${base}) AS _(${colunas.map((c) => `${id(c.nome)} ${c.tipo}`).join(", ")})`
    : objeto ? "(VALUES(1)) _" : `${j}_array_elements(${base}) _`;
  return `${comSelect ? `SELECT ${colunas.map((c) => `pgrst_body.${id(c.nome)}`).join(", ")} ` : ""}FROM ${valor}${extra}, LATERAL (SELECT ${nomes} FROM ${linhas}${umaLinha ? " LIMIT 1" : ""}) pgrst_body`;
}

/** Chaves do corpo quando a URL não traz `columns`. */
export function chavesDoCorpo(corpo) {
  let v;
  try {
    v = JSON.parse(corpo === "" ? "{}" : corpo);
  } catch (e) {
    throw new ErroApi(400, "PGRST102", "Empty or invalid json", String(e.message));
  }
  if (Array.isArray(v)) {
    if (!v.length) return [];
    if (typeof v[0] !== "object" || v[0] === null) throw new ErroApi(400, "PGRST102", "All object keys must match");
    const chaves = Object.keys(v[0]);
    const iguais = v.every((o) => o && typeof o === "object" && Object.keys(o).length === chaves.length && chaves.every((k) => k in o));
    if (!iguais) throw new ErroApi(400, "PGRST102", "All object keys must match");
    return chaves;
  }
  return v && typeof v === "object" ? Object.keys(v) : [];
}

export function insercaoSql(esquema, plano, corpo, { colunas, conflito, resolucao, padroes, devolver }, par) {
  const tabela = tabelaOuErro(esquema, plano.tabela);
  const cols = colunasDoCorpo(tabela, colunas);
  const alvo = conflito ?? tabela.pk;
  const mescla = resolucao === "merge-duplicates";
  let sql = `INSERT INTO ${plano.tabelaSql}${cols.length ? `(${cols.map((c) => id(c.nome)).join(", ")})` : ""} ${corpoSql(corpo, cols, par, { comSelect: true, padroes })}`;
  if (resolucao && alvo.length) {
    // conta quantas linhas são novas, para responder 201 ou 200 como o PostgREST
    if (mescla) sql += ` WHERE set_config('pgrst.inserted', (coalesce(nullif(current_setting('pgrst.inserted', true), '')::int, 0) + 1)::text, true) <> '0'`;
    sql += ` ON CONFLICT(${alvo.map(id).join(", ")}) `;
    sql += mescla && cols.length
      ? `DO UPDATE SET ${cols.map((c) => `${id(c.nome)} = EXCLUDED.${id(c.nome)}`).join(", ")} WHERE set_config('pgrst.inserted', (coalesce(nullif(current_setting('pgrst.inserted', true), '')::int, 0) - 1)::text, true) <> '-1'`
      : "DO NOTHING";
  }
  return `${sql} ${devolver ? colunasDeRetorno(esquema, plano) : "RETURNING 1"}`;
}

function ondeSql(esquema, plano, par) {
  const no = { ...plano, nome: plano.tabelaSql };
  return plano.filtros.length ? ` WHERE ${plano.filtros.map((f) => filtroSql(esquema, no, f, par)).join(" AND ")}` : "";
}

/** No Supabase o `authenticator` carrega o safeupdate: UPDATE/DELETE sem filtro é recusado. */
const semFiltro = (comando) => new ErroApi(400, "21000", `${comando} requires a WHERE clause`);

export function atualizacaoSql(esquema, plano, corpo, { colunas, padroes, devolver }, par) {
  const cols = colunasDoCorpo(tabelaOuErro(esquema, plano.tabela), colunas);
  const retorno = devolver ? colunasDeRetorno(esquema, plano) : "RETURNING 1";
  if (!cols.length) return `SELECT ${devolver ? retorno.replace(/^RETURNING /, "") : "1"} FROM ${plano.tabelaSql} WHERE false`;
  if (!plano.filtros.length) throw semFiltro("UPDATE");
  return `UPDATE ${plano.tabelaSql} SET ${cols.map((c) => `${id(c.nome)} = pgrst_body.${id(c.nome)}`).join(", ")} ${corpoSql(corpo, cols, par, { umaLinha: true, padroes })}${ondeSql(esquema, plano, par)} ${retorno}`;
}

export function exclusaoSql(esquema, plano, { devolver }, par) {
  if (!plano.filtros.length) throw semFiltro("DELETE");
  return `DELETE FROM ${plano.tabelaSql}${ondeSql(esquema, plano, par)} ${devolver ? colunasDeRetorno(esquema, plano) : "RETURNING 1"}`;
}

// ---------------------------------------------------------------- funções

/** Escolhe a função pelos nomes dos argumentos (sobrecarga), como o findProc do PostgREST. */
export function acharFuncao(esquema, nome, argumentos, { post, tipoCorpo }) {
  const todas = esquema.funcoes.get(nome) ?? [];
  const args = new Set(argumentos);
  const serve = (f) => {
    if (!f.parametros.length) return !args.size && !(post && tipoCorpo !== "json");
    const nomes = new Set(f.parametros.map((p) => p.nome));
    return [...args].every((a) => nomes.has(a)) && f.parametros.every((p) => !p.obrigatorio || args.has(p.nome));
  };
  const umSemNome = (f) => post && f.parametros.length === 1 && f.parametros[0].nome === "" && ["json", "jsonb"].includes(f.parametros[0].tipo) && tipoCorpo === "json";
  const boas = todas.filter(serve);
  if (boas.length === 1) return { funcao: boas[0], corpoInteiro: false };
  const assinatura = (f) => `public.${f.nome}(${f.parametros.map((p) => `${p.nome} => ${p.tipo}`).join(", ")})`;
  const ambigua = (l) => new ErroApi(300, "PGRST203", `Could not choose the best candidate function between: ${l.map(assinatura).join(", ")}`, null, "Try renaming the parameters or the function itself in the database so function overloading can be resolved");
  if (boas.length > 1) throw ambigua(boas);
  const reservas = todas.filter((f) => !serve(f) && umSemNome(f));
  if (reservas.length === 1) return { funcao: reservas[0], corpoInteiro: true };
  if (reservas.length > 1) throw ambigua(reservas);
  const lista = [...args].join(", ");
  const perto = todas.length ? nome : sugestao(nome, esquema.funcoes.keys());
  const dica = !perto ? null : `Perhaps you meant to call the function public.${perto}${todas.length ? `(${todas[0].parametros.map((p) => p.nome).join(", ")})` : ""}`;
  throw new ErroApi(404, "PGRST202", `Could not find the function public.${nome}${args.size ? `(${lista})` : " without parameters"} in the schema cache`,
    `Searched for the function public.${nome} ${args.size ? `with parameter${args.size > 1 ? "s" : ""} ${lista}` : "without parameters"}${post ? " or with a single unnamed json/jsonb parameter" : ""}, but no matches were found in the schema cache.`, dica);
}

/** Chamada da função. `corpo` = JSON do POST; `pares` = argumentos da URL no GET. */
export function chamadaSql(f, { corpo, pares, usados, corpoInteiro }, par) {
  const nome = `"public".${id(f.nome)}`;
  const chamar = (args) => (f.ret_composto ? `${nome}(${args}) pgrst_call` : `(SELECT ${nome}(${args}) pgrst_scalar) pgrst_call`);
  const saida = f.ret_composto ? "pgrst_call.*" : "pgrst_call.pgrst_scalar";
  if (corpoInteiro) return `SELECT ${saida} FROM ${chamar(`${par.p(corpo)}::${f.parametros[0].tipo}`)}`;
  const params = f.parametros.filter((p) => usados.has(p.nome));
  if (!params.length) return `SELECT ${saida} FROM ${chamar("")}`;
  if (pares) {
    const args = params.map((p) => {
      const valores = pares.filter(([k]) => k === p.nome).map(([, v]) => v);
      return `${p.variadico ? "VARIADIC " : ""}${id(p.nome)} := ${par.p(p.variadico ? listaPg(valores) : valores.at(-1))}::${p.tipo}`;
    });
    return `SELECT ${saida} FROM ${chamar(args.join(", "))}`;
  }
  const args = params.map((p) => `${p.variadico ? "VARIADIC " : ""}${id(p.nome)} := pgrst_body.${id(p.nome)}`);
  return `SELECT ${saida} ${corpoSql(corpo, params, par, { umaLinha: true })}, LATERAL ${chamar(args.join(", "))}`;
}
