// Auditoria de estoque: a contagem calculada a partir dos eventos (o mesmo motor do app que rodava em
// testes.farmaciafct.com.br). Todo lançamento é um "delta" (+/−), então a ordem em que os eventos de cada aparelho
// chegam não muda o total: todos os aparelhos (e o relatório no servidor) chegam ao mesmo resultado.
// Sem nada de navegador aqui: roda no celular e no servidor (impressão).

/** Lançamentos acima disso pedem confirmação. */
export const LIMITE_CONFIRMAR = 20;
export const MOTIVOS_CORRECAO = [
  "Erro de contagem",
  "Leitura em duplicidade",
  "Produto encontrado depois",
  "Caixa/embalagem contada errado",
  "Produto de outro setor",
  "Contado por duas pessoas",
  "Outro",
] as const;

export type Produto = { id: string; code: string; desc: string; setor?: string; barcodes: string[]; expected: number | null };
export type ProdutoBase = Omit<Produto, "expected">;

export type TipoLeitura = "leitura" | "manual" | "ajuste" | "correcao" | "zero" | "naocad";
export type Evento = {
  uid: string;
  n: number;
  dev: string;
  user: string;
  t: number;
  /** hora do servidor (ms) */
  st?: number;
  /** id do evento no servidor */
  _id?: number;
  type: "q" | "undo" | "recStart" | "recEnd" | "finalizar" | "reabrir";
  k?: TipoLeitura;
  pid?: string;
  code?: string;
  name?: string;
  d?: number;
  rec?: boolean;
  round?: number;
  antes?: number | null;
  depois?: number;
  motivo?: string;
  obs?: string;
  ref?: string;
  ids?: string[];
  // marcações locais (não vão para o servidor)
  desfeito?: boolean;
  ignorado?: boolean;
  sent?: boolean;
};

type Recontagem = { round: number; sum: number; active: number };
export type Contagem = {
  counts: Record<string, number>;
  active: Record<string, number>;
  recount: Record<string, Recontagem>;
  recList: string[];
  unknown: Record<string, number>;
  byUser: Record<string, Record<string, number>>;
  log: Evento[];
  byUid: Map<string, Evento>;
  fase: "contagem" | "recontagem";
  finalizada: boolean;
  fim: number | null;
  inicio: number | null;
  equipe: Record<string, { leituras: number; unidades: number; ultimo: number }>;
};

export function novaContagem(): Contagem {
  return { counts: {}, active: {}, recount: {}, recList: [], unknown: {}, byUser: {}, log: [], byUid: new Map(), fase: "contagem", finalizada: false, fim: null, inicio: null, equipe: {} };
}

/** Normaliza código: só dígitos sem zeros à esquerda (EAN-13 = GTIN-14 com 0 na frente). */
export function chave(v: unknown): string {
  const s = String(v ?? "")
    .trim()
    .replace(/\s+/g, "");
  if (!s) return "";
  if (/^\d+(\.0+)?$/.test(s)) return s.replace(/\.0+$/, "").replace(/^0+/, "") || "0";
  if (/^\d+([.,]\d+)?e\+?\d+$/i.test(s)) {
    try {
      return BigInt(Math.round(Number(s.replace(",", ".")))).toString();
    } catch {
      /* segue */
    }
  }
  return s.toUpperCase();
}

export const semAcento = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** A base da auditoria com os índices de busca. */
export class Base {
  readonly produtos: Produto[];
  private idx = new Map<string, number>();
  private byId = new Map<string, number>();

  constructor(produtos: ProdutoBase[], estoque: Record<string, number | null> | null) {
    this.produtos = produtos.map((p) => ({ ...p, barcodes: p.barcodes ?? [], expected: estoque ? (typeof estoque[p.id] === "number" ? estoque[p.id] : null) : null }));
    this.produtos.forEach((p, i) => {
      this.byId.set(p.id, i);
      for (const b of p.barcodes) if (!this.idx.has(b)) this.idx.set(b, i);
    });
    this.produtos.forEach((p, i) => {
      if (p.code) {
        const k = "#" + chave(p.code);
        if (!this.idx.has(k)) this.idx.set(k, i);
      }
    });
  }

  /** Índice do produto pelo código de barras ou pelo código interno; -1 se não existe. */
  achar(code: string): number {
    const k = chave(code);
    if (this.idx.has(k)) return this.idx.get(k)!;
    if (this.idx.has("#" + k)) return this.idx.get("#" + k)!;
    return -1;
  }
  indice(id: string) {
    return this.byId.get(id) ?? -1;
  }
  porId(id: string): Produto | undefined {
    const i = this.byId.get(id);
    return i == null ? undefined : this.produtos[i];
  }

  pesquisar(q: string, limite: number): number[] {
    const nq = semAcento(q).trim();
    if (nq.length < 2) return [];
    const palavras = nq.split(/\s+/);
    const k = chave(q);
    const digitos = /^\d{3,}$/.test(k);
    const out: number[] = [];
    for (let i = 0; i < this.produtos.length && out.length < limite; i++) {
      const p = this.produtos[i];
      if ((digitos && (p.barcodes.some((b) => b.includes(k)) || chave(p.code) === k)) || palavras.every((w) => semAcento(p.desc + " " + p.code).includes(w))) out.push(i);
    }
    return out;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// eventos → contagem
// ---------------------------------------------------------------------------------------------------------------
export function aplicar(S: Contagem, e: Evento): boolean {
  if (S.byUid.has(e.uid)) return false;
  delete e.desfeito;
  delete e.ignorado;
  S.byUid.set(e.uid, e);
  S.log.push(e);
  switch (e.type) {
    case "q":
      aplicarQ(S, e, 1);
      break;
    case "undo": {
      const t = e.ref ? S.byUid.get(e.ref) : undefined;
      if (t && t.type === "q" && !t.desfeito && !t.ignorado) {
        t.desfeito = true;
        aplicarQ(S, t, -1);
      } else e.ignorado = true;
      break;
    }
    case "recStart":
      for (const id of e.ids ?? []) {
        const o = S.recount[id];
        S.recount[id] = { round: (o?.round || 0) + 1, sum: 0, active: 0 };
      }
      S.recList = (e.ids ?? []).slice();
      S.fase = "recontagem";
      break;
    case "recEnd":
      encerrarRecontagem(S);
      break;
    case "finalizar":
      if (S.fase === "recontagem") encerrarRecontagem(S);
      S.finalizada = true;
      S.fim = e.st || e.t;
      break;
    case "reabrir":
      S.finalizada = false;
      S.fim = null;
      break;
  }
  return true;
}

function encerrarRecontagem(S: Contagem) {
  for (const id of S.recList) {
    const r = S.recount[id];
    if (r && !r.active && r.round === 1) delete S.recount[id];
  }
  S.recList = [];
  S.fase = "contagem";
}

function aplicarQ(S: Contagem, e: Evento, sinal: 1 | -1) {
  const d = (e.d ?? 0) * sinal;
  const code = e.code ?? "";
  if (!e.pid) {
    S.unknown[code] = (S.unknown[code] || 0) + d;
    if (S.unknown[code] <= 0) delete S.unknown[code];
  } else if (e.rec) {
    const r = S.recount[e.pid];
    if (!r || r.round !== e.round) {
      if (sinal > 0) e.ignorado = true;
      return;
    }
    r.sum += d;
    r.active += sinal;
  } else {
    S.counts[e.pid] = (S.counts[e.pid] || 0) + d;
    S.active[e.pid] = (S.active[e.pid] || 0) + sinal;
    const bu = S.byUser[e.pid] || (S.byUser[e.pid] = {});
    bu[e.user] = (bu[e.user] || 0) + d;
    if (!bu[e.user]) delete bu[e.user];
  }
  if (sinal > 0 && (!S.inicio || e.t < S.inicio)) S.inicio = e.t;
  const u = S.equipe[e.user] || (S.equipe[e.user] = { leituras: 0, unidades: 0, ultimo: 0 });
  u.leituras += sinal;
  u.unidades += d;
  if (sinal > 0 && e.t > u.ultimo) u.ultimo = e.t;
}

export function montarContagem(eventos: Evento[]): Contagem {
  const S = novaContagem();
  for (const e of eventos) aplicar(S, e);
  return S;
}

// ---------------------------------------------------------------------------------------------------------------
// leitura da contagem
// ---------------------------------------------------------------------------------------------------------------
export type Situacao = "ok" | "falta" | "sobra" | "nao" | "contado" | "naocad";
export const ROTULO_SITUACAO: Record<Situacao, string> = { ok: "OK", falta: "Falta", sobra: "Sobra", nao: "Não contado", contado: "Contado", naocad: "Não cadastrado" };

export const emRecontagem = (S: Contagem, p: Produto) => (S.fase === "recontagem" ? S.recount[p.id] : undefined);
/** Valor que a equipe está contando agora (a recontagem, se o produto está nela). */
export const valorAtivo = (S: Contagem, p: Produto) => {
  const r = emRecontagem(S, p);
  return Math.max(0, r ? r.sum : S.counts[p.id] || 0);
};
/** Físico final: a recontagem, se houve; senão a 1ª contagem. */
export const contagemFinal = (S: Contagem, p: Produto) => {
  const r = S.recount[p.id];
  return Math.max(0, r && r.active > 0 ? r.sum : S.counts[p.id] || 0);
};
export const auditado = (S: Contagem, p: Produto) => (S.active[p.id] || 0) > 0 || (S.recount[p.id]?.active || 0) > 0;
export function situacao(S: Contagem, p: Produto): Situacao {
  if (!auditado(S, p)) return "nao";
  if (p.expected == null) return "contado";
  const d = contagemFinal(S, p) - p.expected;
  return d === 0 ? "ok" : d < 0 ? "falta" : "sobra";
}
export const situacaoContagem = (S: Contagem, p: Produto) => (!auditado(S, p) ? "Não auditado" : contagemFinal(S, p) === 0 ? "Contado como zero" : "Contado");

export const fmt = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 }));
export const comSinal = (n: number | null | undefined) => (n == null ? "—" : (n > 0 ? "+" : "") + fmt(n));

export function quemContou(S: Contagem, p: Produto) {
  const b = S.byUser[p.id];
  return b
    ? Object.entries(b)
        .filter(([, n]) => n)
        .map(([u, n]) => `${u || "—"} (${fmt(n)})`)
        .join(", ")
    : "";
}

export type Resumo = {
  base: number;
  auditados: number;
  unidades: number;
  naoAud: number;
  ok: number;
  falta: number;
  sobra: number;
  contado: number;
  zero: number;
  naoCad: number;
  unidNaoCad: number;
  diverg: number;
  pct: number;
};
export function resumo(base: Base, S: Contagem): Resumo {
  const s = { base: base.produtos.length, auditados: 0, unidades: 0, naoAud: 0, ok: 0, falta: 0, sobra: 0, contado: 0, zero: 0, naoCad: Object.keys(S.unknown).length, unidNaoCad: 0, diverg: 0, pct: 0 };
  for (const p of base.produtos) {
    if (auditado(S, p)) {
      s.auditados++;
      const fc = contagemFinal(S, p);
      s.unidades += fc;
      if (fc === 0) s.zero++;
    } else s.naoAud++;
    const st = situacao(S, p);
    if (st !== "nao" && st !== "naocad") s[st]++;
  }
  for (const k in S.unknown) s.unidNaoCad += S.unknown[k];
  s.diverg = s.falta + s.sobra;
  s.pct = s.base ? (s.auditados / s.base) * 100 : 0;
  return s;
}

export type LinhaResultado = {
  i: number;
  id: string;
  desc: string;
  code: string;
  barcode: string;
  setor: string;
  expected: number | null;
  fc: number;
  aud: boolean;
  diff: number | null;
  st: Situacao;
  zero: boolean;
  rec: { first: number; second: number | null } | null;
  quem: string;
};
export type FiltroResultado = "todos" | "divergentes" | "zero" | "recontagem" | Situacao;
export type OrdemResultado = "status" | "falta" | "sobra" | "nome" | "codigo" | "nao";

export function linhasResultado(base: Base, S: Contagem, o: { filtro?: FiltroResultado; q?: string; ordem?: OrdemResultado } = {}): LinhaResultado[] {
  let rows: LinhaResultado[] = base.produtos.map((p, i) => {
    const a = auditado(S, p);
    const fc = contagemFinal(S, p);
    const r = S.recount[p.id];
    return {
      i,
      id: p.id,
      desc: p.desc,
      code: p.code,
      barcode: p.barcodes.join(" / "),
      setor: p.setor || "",
      expected: p.expected,
      fc,
      aud: a,
      diff: p.expected == null ? null : fc - p.expected,
      st: situacao(S, p),
      zero: a && fc === 0,
      rec: r ? { first: Math.max(0, S.counts[p.id] || 0), second: r.active ? Math.max(0, r.sum) : null } : null,
      quem: quemContou(S, p),
    };
  });
  rows = rows.concat(
    Object.entries(S.unknown).map(([k, n]) => ({ i: -1, id: "?" + k, desc: "(NÃO CADASTRADO NA BASE)", code: "", barcode: k, setor: "", expected: null, fc: n, aud: true, diff: null, st: "naocad" as const, zero: false, rec: null, quem: "" })),
  );
  const f = o.filtro ?? "todos";
  rows = rows.filter((r) => {
    switch (f) {
      case "todos":
        return true;
      case "divergentes":
        return r.st === "falta" || r.st === "sobra";
      case "zero":
        return r.zero;
      case "recontagem":
        return !!r.rec;
      default:
        return r.st === f;
    }
  });
  const q = (o.q ?? "").trim();
  if (q) {
    const nq = semAcento(q);
    const k = chave(q);
    rows = rows.filter((r) => semAcento(r.desc + " " + r.code + " " + r.barcode).includes(nq) || (k && r.barcode.split(" / ").some((b) => b === k)));
  }
  const ord: Record<Situacao, number> = { falta: 0, sobra: 1, naocad: 2, contado: 3, ok: 4, nao: 5 };
  const nm = (a: LinhaResultado, b: LinhaResultado) => (a.desc || "").localeCompare(b.desc || "", "pt-BR");
  const cmp: Record<OrdemResultado, (a: LinhaResultado, b: LinhaResultado) => number> = {
    status: (a, b) => ord[a.st] - ord[b.st] || Math.abs(b.diff || 0) - Math.abs(a.diff || 0) || nm(a, b),
    falta: (a, b) => (a.st === "falta" ? a.diff! : 1e9) - (b.st === "falta" ? b.diff! : 1e9) || nm(a, b),
    sobra: (a, b) => (b.st === "sobra" ? b.diff! : -1e9) - (a.st === "sobra" ? a.diff! : -1e9) || nm(a, b),
    nome: nm,
    codigo: (a, b) => String(a.code || a.barcode).localeCompare(String(b.code || b.barcode), "pt-BR", { numeric: true }),
    nao: (a, b) => Number(a.aud) - Number(b.aud) || nm(a, b),
  };
  rows.sort(cmp[o.ordem ?? "status"] ?? cmp.status);
  return rows;
}

// ---------------------------------------------------------------------------------------------------------------
// histórico
// ---------------------------------------------------------------------------------------------------------------
export type Acao = TipoLeitura | "desfeito" | "evento";
export const ROTULO_ACAO: Record<Acao, string> = { leitura: "Leitura", manual: "Manual", ajuste: "Ajuste", correcao: "Correção", zero: "Zero confirmado", naocad: "Não cadastrado", desfeito: "Desfeito", evento: "Evento" };
export const acaoDe = (e: Evento): Acao => (e.type === "q" ? (e.k ?? "manual") : e.type === "undo" ? "desfeito" : "evento");

export function textoHistorico(e: Evento): string {
  const u = e.user || "—";
  const nm = e.name || e.code || "";
  const q = Math.abs(e.d || 0);
  const un = q === 1 ? "unidade" : "unidades";
  const rec = e.rec ? " (recontagem)" : "";
  switch (acaoDe(e)) {
    case "leitura":
      return `${u} bipou ${q} ${un} de ${nm}${rec}`;
    case "manual":
      return `${u} ${(e.d ?? 0) < 0 ? "removeu" : "lançou"} ${q} ${un} de ${nm} manualmente${rec}`;
    case "ajuste":
      return `${u} ${(e.d ?? 0) < 0 ? "removeu" : "adicionou"} ${q} ${un} de ${nm}${rec}`;
    case "correcao":
      return `${u} corrigiu ${nm} de ${fmt(e.antes ?? 0)} para ${fmt(e.depois)}${rec}`;
    case "zero":
      return `${u} confirmou estoque físico ZERO de ${nm}${rec}`;
    case "naocad":
      return `${u} bipou código não cadastrado ${e.code}${e.d !== 1 ? ` (${comSinal(e.d)})` : ""}`;
    case "desfeito":
      return `${u} desfez a leitura de ${nm} (${comSinal(e.d)})`;
  }
  switch (e.type) {
    case "recStart":
      return `${u} pediu recontagem de ${e.ids?.length ?? 0} produto(s)`;
    case "recEnd":
      return `${u} encerrou a recontagem`;
    case "finalizar":
      return `${u} finalizou a auditoria`;
    case "reabrir":
      return `${u} reabriu a auditoria${e.motivo ? `: ${e.motivo}` : ""}`;
  }
  return "";
}

/** Duração em relógio (00:00:00) e em texto (1h05min). */
export function duracao(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = s % 60;
  const p = (v: number) => String(v).padStart(2, "0");
  return { relogio: `${p(h)}:${p(m)}:${p(x)}`, texto: h ? `${h}h${p(m)}min` : `${m}min` };
}

export const dataHora = (ts: number | null | undefined) => (ts ? new Date(ts).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo" }) : "—");
export const horaMinuto = (ts: number | null | undefined) => (ts ? new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "—");
export const horaCompleta = (ts: number) => new Date(ts).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" });
