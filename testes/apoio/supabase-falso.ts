// Supabase em memória para testar leituras e Server Actions sem banco: aplica os filtros do PostgREST que o portal usa, corta a
// resposta em 1.000 linhas como o servidor de verdade, grava nas tabelas do teste e deixa simular tabela fora do ar, chave
// repetida e linha que a RLS não deixa alterar. Não substitui os testes com Postgres (RLS, funções SQL e tipos do banco ficam em
// testes/banco).

export type Linha = Record<string, unknown>;
type Condicao = (l: Linha) => boolean;
type Operacao = "ler" | "inserir" | "alterar" | "gravar" | "excluir";
type Consulta = { tabela: string; colunas: string; contagem: boolean; filtros: string[]; operacao: Operacao };
/** O que uma ação mandou gravar, na ordem (para o teste conferir). Só entra aqui o que o banco aceitou. */
export type Gravacao = { tabela: string; operacao: Operacao; valores: Linha[]; filtros: string[]; linhas: number };
type Resposta = { data: unknown; count: number | null; error: { message: string; code: string } | null };

export type Opcoes = {
  tabelas?: Record<string, Linha[]>;
  /** Erro para a consulta: só a mensagem (vira tempo esgotado) ou a mensagem e o código do banco. undefined = responde normalmente. */
  falhar?: (c: Consulta) => string | { message: string; code: string } | undefined;
  /** Contagem que volta sem número e sem erro: é o que a biblioteca faz quando o HEAD dá 404 sem corpo. */
  semNumero?: (c: Consulta) => boolean;
  rpc?: Record<string, (args: Linha) => unknown>;
  /** Teto de linhas por resposta (o do Supabase é 1.000). */
  teto?: number;
  /** Chaves únicas por tabela: repetir uma delas devolve o erro 23505, como no banco. */
  unicos?: Record<string, string[][]>;
  /** Linhas que a RLS esconde da alteração ou da exclusão: nada muda e não vem erro. */
  escondida?: (c: Consulta, linha: Linha) => boolean;
  /** Arquivos do Storage: "bucket/caminho" → conteúdo. O teste confere aqui o que foi enviado e apagado. */
  arquivos?: Record<string, Blob>;
  /** Mensagem de erro para a operação no Storage (ou undefined para responder normalmente). */
  falharArquivo?: (operacao: "upload" | "download" | "remove" | "createSignedUrl" | "list", alvo: string) => string | undefined;
};

const ler = (l: Linha, coluna: string): unknown => coluna.split(/->>|->|\./).reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Linha)[k] : undefined), l);
const nulo = (v: unknown) => v === null || v === undefined;
const comoErro = (falha: string | { message: string; code: string }) => (typeof falha === "string" ? { message: falha, code: "57014" } : falha);
const comparar = (a: unknown, b: unknown) => {
  if (typeof a === "number" || typeof b === "number") return Number(a) - Number(b);
  // instantes em formatos diferentes ("…Z" e "…-03:00") comparam pelo momento
  const [x, y] = [String(a), String(b)];
  if (/^\d{4}-\d{2}-\d{2}T/.test(x) && /^\d{4}-\d{2}-\d{2}T/.test(y)) return Date.parse(x) - Date.parse(y);
  return x < y ? -1 : x > y ? 1 : 0;
};
const padrao = (v: string) => new RegExp(`^${v.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*").replace(/_/g, ".")}$`, "i");

/** Valor nulo nunca casa com comparação (é o que o SQL faz). */
function operador(op: string, coluna: string, valor: unknown): Condicao {
  const com = (f: (v: unknown) => boolean): Condicao => (l) => !nulo(ler(l, coluna)) && f(ler(l, coluna));
  switch (op) {
    case "eq":
      return com((v) => String(v) === String(valor));
    case "neq":
      return com((v) => String(v) !== String(valor));
    case "gt":
      return com((v) => comparar(v, valor) > 0);
    case "gte":
      return com((v) => comparar(v, valor) >= 0);
    case "lt":
      return com((v) => comparar(v, valor) < 0);
    case "lte":
      return com((v) => comparar(v, valor) <= 0);
    case "is":
      return (l) => (valor === null || valor === "null" ? nulo(ler(l, coluna)) : String(ler(l, coluna)) === String(valor));
    case "in": {
      const lista = Array.isArray(valor) ? valor.map(String) : String(valor).replace(/^\(|\)$/g, "").split(",");
      return com((v) => lista.includes(String(v)));
    }
    case "ilike":
    case "like":
      return com((v) => padrao(String(valor)).test(String(v)));
    case "ov":
      return com((v) => Array.isArray(v) && Array.isArray(valor) && v.some((x) => valor.map(String).includes(String(x))));
    default:
      throw new Error(`supabase-falso: operador "${op}" não previsto`);
  }
}

/** Divide "a.eq.1,and(b.eq.2,c.lt.3)" nas vírgulas de fora dos parênteses. */
function partes(texto: string) {
  const out: string[] = [];
  let nivel = 0;
  let atual = "";
  for (const ch of texto) {
    if (ch === "(") nivel++;
    if (ch === ")") nivel--;
    if (ch === "," && nivel === 0) {
      out.push(atual);
      atual = "";
    } else atual += ch;
  }
  if (atual) out.push(atual);
  return out;
}

function expressao(texto: string): Condicao {
  const grupo = /^(and|or)\((.*)\)$/.exec(texto);
  if (grupo) {
    const cs = partes(grupo[2]).map(expressao);
    return grupo[1] === "and" ? (l) => cs.every((c) => c(l)) : (l) => cs.some((c) => c(l));
  }
  const m = /^([\w.]+?)\.(not\.)?(eq|neq|gte|gt|lte|lt|is|in|ilike|like)\.(.*)$/.exec(texto);
  if (!m) throw new Error(`supabase-falso: filtro "${texto}" não previsto`);
  const c = operador(m[3], m[1], m[4]);
  return m[2] ? (l) => !c(l) : c;
}

class ConsultaFalsa implements PromiseLike<Resposta> {
  private condicoes: Condicao[] = [];
  private ordens: { coluna: string; crescente: boolean }[] = [];
  private faixa: [number, number] | null = null;
  private maximo: number | null = null;
  private modo: "lista" | "um" | "talvez" = "lista";
  private sem = false;
  private registro: Consulta;
  private valores: Linha[] = [];
  private conflito: string[] = ["id"];
  private ignorar = false;
  private devolver = false;

  constructor(tabela: string, private linhas: Linha[], private o: Opcoes, private gravacoes: Gravacao[] = []) {
    this.registro = { tabela, colunas: "*", contagem: false, filtros: [], operacao: "ler" };
  }
  select(colunas = "*", op: { count?: string; head?: boolean } = {}) {
    this.registro = { ...this.registro, colunas, contagem: this.registro.contagem || !!op.count };
    this.sem = !!op.head;
    this.devolver = true;
    return this;
  }
  private escrever(operacao: Operacao, v: Linha | Linha[], op: { count?: string } = {}) {
    this.registro = { ...this.registro, operacao, contagem: !!op.count };
    this.valores = (Array.isArray(v) ? v : [v]).map((l) => ({ ...l }));
    return this;
  }
  insert = (v: Linha | Linha[], op?: { count?: string }) => this.escrever("inserir", v, op);
  update = (v: Linha, op?: { count?: string }) => this.escrever("alterar", v, op);
  delete = (op?: { count?: string }) => this.escrever("excluir", [], op);
  upsert(v: Linha | Linha[], op: { onConflict?: string; ignoreDuplicates?: boolean; count?: string } = {}) {
    this.conflito = (op.onConflict ?? "id").split(",").map((c) => c.trim());
    this.ignorar = !!op.ignoreDuplicates;
    return this.escrever("gravar", v, op);
  }
  private com(op: string, coluna: string, valor: unknown, negar = false) {
    const c = operador(op, coluna, valor);
    this.condicoes.push(negar ? (l) => !nulo(ler(l, coluna)) === true && !c(l) : c);
    this.registro.filtros.push(`${coluna}.${negar ? "not." : ""}${op}.${String(valor)}`);
    return this;
  }
  eq = (c: string, v: unknown) => this.com("eq", c, v);
  neq = (c: string, v: unknown) => this.com("neq", c, v);
  gt = (c: string, v: unknown) => this.com("gt", c, v);
  gte = (c: string, v: unknown) => this.com("gte", c, v);
  lt = (c: string, v: unknown) => this.com("lt", c, v);
  lte = (c: string, v: unknown) => this.com("lte", c, v);
  in = (c: string, v: unknown[]) => this.com("in", c, v);
  ilike = (c: string, v: string) => this.com("ilike", c, v);
  like = (c: string, v: string) => this.com("like", c, v);
  is = (c: string, v: unknown) => this.com("is", c, v);
  overlaps = (c: string, v: unknown[]) => this.com("ov", c, v);
  match(chave: Linha) {
    for (const [c, v] of Object.entries(chave)) this.com("eq", c, v);
    return this;
  }
  not(coluna: string, op: string, valor: unknown) {
    if (op === "is") {
      this.condicoes.push((l) => !nulo(ler(l, coluna)));
      this.registro.filtros.push(`${coluna}.not.is.${String(valor)}`);
      return this;
    }
    return this.com(op, coluna, valor, true);
  }
  or(texto: string) {
    this.condicoes.push(expressao(`or(${texto})`));
    this.registro.filtros.push(`or(${texto})`);
    return this;
  }
  order(coluna: string, op: { ascending?: boolean } = {}) {
    this.ordens.push({ coluna, crescente: op.ascending !== false });
    return this;
  }
  range(de: number, ate: number) {
    this.faixa = [de, ate];
    return this;
  }
  limit(n: number) {
    this.maximo = n;
    return this;
  }
  single() {
    this.modo = "um";
    return this;
  }
  maybeSingle() {
    this.modo = "talvez";
    return this;
  }
  /** Aplica a gravação na tabela do teste e devolve as linhas mexidas. Um erro desfaz tudo, como no banco. */
  private aplicar(): Linha[] | { message: string; code: string } {
    const { tabela, operacao, filtros } = this.registro;
    const alvo = () => this.linhas.filter((l) => this.condicoes.every((c) => c(l)) && !this.o.escondida?.(this.registro, l));
    const mesma = (a: Linha, b: Linha, chave: string[]) => chave.every((c) => !nulo(a[c]) && String(a[c]) === String(b[c]));
    const antes = this.linhas.map((l) => ({ ...l }));
    let mexidas: Linha[] = [];
    if (operacao === "excluir") {
      mexidas = alvo();
      this.linhas.splice(0, this.linhas.length, ...this.linhas.filter((l) => !mexidas.includes(l)));
    } else if (operacao === "alterar") {
      mexidas = alvo();
      for (const l of mexidas) Object.assign(l, this.valores[0]);
    } else
      for (const v of this.valores) {
        const existe = operacao === "gravar" ? this.linhas.find((l) => mesma(l, v, this.conflito)) : undefined;
        if (existe && this.ignorar) continue;
        if (existe) Object.assign(existe, v);
        else this.linhas.push({ id: `novo-${this.linhas.length + 1}`, ...v });
        mexidas.push(existe ?? this.linhas[this.linhas.length - 1]);
      }
    for (const chave of this.o.unicos?.[tabela] ?? [])
      if (mexidas.some((m) => this.linhas.some((l) => l !== m && mesma(l, m, chave)))) {
        this.linhas.splice(0, this.linhas.length, ...antes);
        return { message: `duplicate key value violates unique constraint "${tabela}_${chave.join("_")}_key"`, code: "23505" };
      }
    this.gravacoes.push({ tabela, operacao, valores: this.valores, filtros, linhas: mexidas.length });
    return mexidas;
  }
  private responder(): Resposta {
    const falha = this.o.falhar?.(this.registro);
    if (falha) return { data: null, count: null, error: comoErro(falha) };
    let r: Linha[];
    if (this.registro.operacao === "ler") r = this.linhas.filter((l) => this.condicoes.every((c) => c(l)));
    else {
      const mexidas = this.aplicar();
      if (!Array.isArray(mexidas)) return { data: null, count: null, error: mexidas };
      if (!this.devolver) return { data: null, count: this.registro.contagem ? mexidas.length : null, error: null };
      r = mexidas;
    }
    const total = r.length;
    if (this.ordens.length)
      r = [...r].sort((a, b) => {
        for (const o of this.ordens) {
          const [x, y] = [ler(a, o.coluna), ler(b, o.coluna)];
          const d = nulo(x) || nulo(y) ? Number(nulo(x)) - Number(nulo(y)) : comparar(x, y);
          if (d) return o.crescente ? d : -d;
        }
        return 0;
      });
    if (this.faixa) r = r.slice(this.faixa[0], this.faixa[1] + 1);
    r = r.slice(0, Math.min(this.maximo ?? Infinity, this.o.teto ?? 1000));
    const count = this.registro.contagem && !this.o.semNumero?.(this.registro) ? total : null;
    if (this.sem) return { data: null, count, error: null };
    r = structuredClone(r); // como na rede: quem leu não vê mudar o que já tem na mão
    if (this.modo === "lista") return { data: r, count, error: null };
    if (r.length === 1) return { data: r[0], count, error: null };
    if (r.length === 0 && this.modo === "talvez") return { data: null, count, error: null };
    return { data: null, count, error: { message: `esperava 1 linha, vieram ${r.length}`, code: "PGRST116" } };
  }
  then<A = Resposta, B = never>(ok?: ((v: Resposta) => A | PromiseLike<A>) | null, erro?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.responder())
      .then(ok, erro);
  }
}

/** Um bucket do Storage em memória, com as respostas que o portal usa. */
function bucketFalso(bucket: string, arquivos: Record<string, Blob>, falhar: NonNullable<Opcoes["falharArquivo"]>) {
  const erro = (message: string) => ({ data: null, error: { message, name: "StorageApiError" } });
  const chave = (caminho: string) => `${bucket}/${caminho}`;
  const operar = async <T>(op: Parameters<typeof falhar>[0], alvo: string, fn: () => T | { falta: string }) => {
    const f = falhar(op, chave(alvo));
    if (f) return erro(f);
    const r = fn();
    return r && typeof r === "object" && "falta" in r ? erro(r.falta) : { data: r as T, error: null };
  };
  return {
    upload: (caminho: string, corpo: Blob | ArrayBuffer | Uint8Array<ArrayBuffer>, op: { upsert?: boolean; contentType?: string } = {}) =>
      operar("upload", caminho, () => {
        if (chave(caminho) in arquivos && !op.upsert) return { falta: "The resource already exists" };
        arquivos[chave(caminho)] = corpo instanceof Blob ? corpo : new Blob([corpo], { type: op.contentType });
        return { path: caminho };
      }),
    download: (caminho: string) => operar("download", caminho, () => arquivos[chave(caminho)] ?? { falta: "Object not found" }),
    remove: (caminhos: string[]) =>
      operar("remove", caminhos[0] ?? "", () => {
        const achados = caminhos.filter((c) => chave(c) in arquivos);
        for (const c of achados) delete arquivos[chave(c)];
        return achados.map((name) => ({ name }));
      }),
    createSignedUrl: (caminho: string) => operar("createSignedUrl", caminho, () => (chave(caminho) in arquivos ? { signedUrl: `https://arquivo.local/${chave(caminho)}` } : { falta: "Object not found" })),
    list: (pasta = "") => operar("list", pasta, () => Object.keys(arquivos).filter((c) => c.startsWith(`${chave(pasta)}/`)).map((c) => ({ name: c.slice(chave(pasta).length + 1), created_at: "2026-01-01T00:00:00Z" }))),
  };
}

export function supabaseFalso(o: Opcoes) {
  const tabelas = (o.tabelas ??= {});
  const gravacoes: Gravacao[] = [];
  const arquivos = (o.arquivos ??= {});
  return {
    gravacoes,
    arquivos,
    storage: { from: (bucket: string) => bucketFalso(bucket, arquivos, o.falharArquivo ?? (() => undefined)) },
    from: (tabela: string) => new ConsultaFalsa(tabela, (tabelas[tabela] ??= []), o, gravacoes),
    rpc: (nome: string, args: Linha = {}, op: { count?: string } = {}) => {
      const r = o.rpc?.[nome]?.(args);
      const linhas = Array.isArray(r) ? (r as Linha[]) : [];
      const c = new ConsultaFalsa(`rpc:${nome}`, linhas, o).select("*", op);
      if (Array.isArray(r)) return c;
      return Promise.resolve(o.falhar?.({ tabela: `rpc:${nome}`, colunas: "*", contagem: false, filtros: [], operacao: "ler" })).then((m) => (m ? { data: null, count: null, error: comoErro(m) } : { data: r ?? null, count: null, error: null }));
    },
  };
}
