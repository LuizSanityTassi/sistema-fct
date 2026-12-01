// Auditoria de estoque: leitura do arquivo exportado da Trier (.xlsx, .xls, .ods, .csv, .txt), detecção do cabeçalho e
// das colunas e validação da base (o mesmo do app original). Roda no navegador de quem cria a auditoria.
import { chave, type ProdutoBase } from "@/lib/estoque/motor";

export type Planilhas = Record<string, string[][]>;
export type ArquivoLido = { nome: string; hash: string; planilhas: Planilhas };
export type Colunas = { b: number; d: number; q: number; c: number; s: number };

export type Validacao = {
  produtos: number;
  linhas: number;
  ignoradas: number;
  dupOutro: { ean: string; linha: number; desc: string; dono: string }[];
  dupMesmo: number;
  semBarra: { linha: number; desc: string; code: string }[];
  estoqueInvalido: { linha: number; desc: string; valor: string }[];
  estoqueNeg: { linha: number; desc: string; valor: number }[];
  multiLinha: { linha: number; desc: string; code: string }[];
};

async function hashBuf(buf: ArrayBuffer) {
  try {
    const h = await crypto.subtle.digest("SHA-256", buf);
    return [...new Uint8Array(h)]
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    let h = 0;
    const u = new Uint8Array(buf);
    for (let i = 0; i < u.length; i++) h = (h * 31 + u[i]) | 0;
    return (h >>> 0).toString(16);
  }
}

function celula(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isInteger(v) && Math.abs(v) >= 1e6 ? BigInt(v).toString() : String(v);
  if (v instanceof Date) return v.toLocaleDateString("pt-BR");
  return String(v).trim();
}

function separado(texto: string): string[][] {
  const linhas = texto.split(/\r?\n/).filter((l) => l.trim() !== "");
  const amostra = linhas.slice(0, 30).join("\n");
  const melhor = [";", "\t", "|", ","].map((d) => [d, amostra.split(d).length - 1] as const).sort((a, b) => b[1] - a[1])[0];
  if (!melhor[1]) return linhas.map((l) => l.trim().split(/\s{2,}/));
  const d = melhor[0];
  return linhas.map((l) => {
    const out: string[] = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) {
        if (c === '"') {
          if (l[i + 1] === '"') {
            cur += '"';
            i++;
          } else q = false;
        } else cur += c;
      } else if (c === '"') q = true;
      else if (c === d) {
        out.push(cur.trim());
        cur = "";
      } else cur += c;
    }
    out.push(cur.trim());
    return out;
  });
}

export async function lerArquivo(f: File): Promise<ArquivoLido> {
  const buf = await f.arrayBuffer();
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  const lido: ArquivoLido = { nome: f.name, hash: await hashBuf(buf), planilhas: {} };
  if (["xlsx", "xls", "ods"].includes(ext)) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(buf, { type: "array", cellDates: true, raw: false });
    for (const n of wb.SheetNames) {
      const linhas = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, raw: true, defval: "", blankrows: false });
      lido.planilhas[n] = linhas.map((r) => r.map(celula));
    }
  } else {
    let texto: string;
    try {
      texto = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      texto = new TextDecoder("windows-1252").decode(buf);
    }
    lido.planilhas["Arquivo"] = separado(texto.replace(/^﻿/, ""));
  }
  return lido;
}

/** A planilha com mais linhas (a que normalmente tem os produtos). */
export const maiorPlanilha = (p: Planilhas) => Object.keys(p).reduce((a, b) => (p[b].length > p[a].length ? b : a), Object.keys(p)[0]);

const RX = {
  barcode: /barra|ean|gtin|c[oó]d\.?\s*bar/i,
  desc: /descri|produto|nome|mercadoria/i,
  qty: /estoque|saldo|qtd|quant|qtde|disp/i,
  code: /^c[oó]d(igo)?\.?$|c[oó]d(igo)?\.?\s*(prod|int|reduz|item|trier)|^reduzido|^id$/i,
  setor: /setor|se[cç][aã]o|grupo|categoria|departamento|classe|fam[ií]lia/i,
};

/** Linha do cabeçalho (0 = primeira): a que mais parece ter os títulos das colunas, entre as 30 primeiras. */
export function acharCabecalho(linhas: string[][]): number {
  let melhor = 0;
  let pontos = -1;
  for (let i = 0; i < Math.min(linhas.length, 30); i++) {
    const s = linhas[i].filter((c) => c && Object.values(RX).some((rx) => rx.test(c))).length * 3 + linhas[i].filter((c) => c && isNaN(Number(c.replace(",", ".")))).length * 0.1;
    if (s > pontos) {
      pontos = s;
      melhor = i;
    }
  }
  return melhor;
}

/** Nomes das colunas a partir do cabeçalho. */
export function nomesColunas(linhas: string[][], h: number): string[] {
  const header = linhas[h] || [];
  const ncol = Math.max(header.length, ...linhas.slice(h, h + 50).map((x) => x.length));
  return Array.from({ length: ncol }, (_, i) => header[i] || "Coluna " + (i + 1));
}

/** Descobre sozinho as colunas de código de barras, descrição, estoque, código interno e setor. */
export function detectarColunas(linhas: string[][], h: number): Colunas {
  const nomes = nomesColunas(linhas, h);
  const usadas: number[] = [];
  const pegar = (rx: RegExp) => {
    const i = nomes.findIndex((n, j) => rx.test(n) && !usadas.includes(j));
    if (i >= 0) usadas.push(i);
    return i;
  };
  let b = pegar(RX.barcode);
  if (b < 0) {
    let bb = -1;
    let bs = 0;
    const corpo = linhas.slice(h + 1, h + 200);
    for (let i = 0; i < nomes.length; i++) {
      const s = corpo.filter((x) => /^\d{8,14}$/.test(String(x[i] || "").replace(/\s/g, ""))).length;
      if (s > bs) {
        bs = s;
        bb = i;
      }
    }
    b = bb;
    if (b >= 0) usadas.push(b);
  }
  const c = pegar(RX.code);
  const s = pegar(RX.setor);
  const d = pegar(RX.desc);
  const q = pegar(RX.qty);
  return { b, d, q, c, s };
}

function numero(v: unknown): number | null {
  let s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^-?[\d.,\s]+$/.test(s)) return NaN;
  s = s.replace(/\s/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return isNaN(n) ? NaN : n;
}

export type BaseValidada = { produtos: ProdutoBase[]; estoque: Record<string, number | null>; validacao: Validacao; temEstoque: boolean; temSetor: boolean };

/** Monta a base: um produto por código interno (com todos os EAN dele), o estoque da 1ª linha e a lista de problemas. */
export function validarBase(linhas: string[][], h: number, c: Colunas): BaseValidada | null {
  type P = ProdutoBase & { expected: number | null; linha: number };
  const produtos: P[] = [];
  const porCodigo = new Map<string, P>();
  const dono = new Map<string, P>();
  const val: Validacao = { produtos: 0, linhas: 0, ignoradas: 0, dupOutro: [], dupMesmo: 0, semBarra: [], estoqueInvalido: [], estoqueNeg: [], multiLinha: [] };
  const multi = new Set<P>();
  linhas.slice(h + 1).forEach((x, li) => {
    const linha = h + 2 + li;
    const bc = c.b >= 0 ? chave(x[c.b]) : "";
    const code = c.c >= 0 ? String(x[c.c] ?? "").trim() : "";
    const desc = c.d >= 0 ? String(x[c.d] ?? "").trim() : "";
    const setor = c.s >= 0 ? String(x[c.s] ?? "").trim() : "";
    if (!bc && !code) {
      val.ignoradas++;
      return;
    }
    val.linhas++;
    let expected: number | null = null;
    if (c.q >= 0) {
      const rv = String(x[c.q] ?? "").trim();
      const n = numero(rv);
      if (rv !== "" && Number.isNaN(n)) val.estoqueInvalido.push({ linha, desc, valor: rv });
      else if (n != null) {
        expected = n;
        if (n < 0) val.estoqueNeg.push({ linha, desc, valor: n });
      }
    }
    let p = code ? porCodigo.get(code) : undefined;
    if (p && !multi.has(p)) {
      multi.add(p);
      val.multiLinha.push({ linha, desc: p.desc, code });
    }
    if (!p) {
      // o EAN já é de outro produto e esta linha não tem código interno: não dá para saber de quem é
      if (bc && !code && dono.has(bc)) {
        val.dupOutro.push({ ean: bc, linha, desc, dono: dono.get(bc)!.desc });
        return;
      }
      p = { id: "", code, desc, setor, expected, barcodes: [], linha };
      produtos.push(p);
      if (code) porCodigo.set(code, p);
    }
    if (bc) {
      const o = dono.get(bc);
      if (!o) {
        dono.set(bc, p);
        p.barcodes.push(bc);
      } else if (o === p) val.dupMesmo++;
      else val.dupOutro.push({ ean: bc, linha, desc, dono: o.desc });
    }
  });
  if (!produtos.length) return null;
  const estoque: Record<string, number | null> = {};
  const base: ProdutoBase[] = produtos.map((p) => {
    if (!p.barcodes.length) val.semBarra.push({ linha: p.linha, desc: p.desc, code: p.code });
    const id = p.barcodes[0] || "#" + chave(p.code);
    estoque[id] = p.expected;
    return { id, code: p.code, desc: p.desc, ...(p.setor ? { setor: p.setor } : {}), barcodes: p.barcodes };
  });
  val.produtos = base.length;
  return { produtos: base, estoque, validacao: val, temEstoque: c.q >= 0, temSetor: c.s >= 0 };
}

export const problemasValidacao = (v: Validacao) => v.dupOutro.length + v.semBarra.length + v.estoqueInvalido.length + v.estoqueNeg.length + v.multiLinha.length;

/** As linhas de resumo da validação (para a tela e para os dados da auditoria). */
export function resumoValidacao(v: Validacao | null | undefined): { tom: "ok" | "aviso" | "info"; texto: string }[] {
  if (!v) return [];
  const f = (n: number) => n.toLocaleString("pt-BR");
  const out: { tom: "ok" | "aviso" | "info"; texto: string }[] = [{ tom: "ok", texto: `${f(v.produtos)} produtos importados (${f(v.linhas)} linhas lidas)` }];
  if (v.dupOutro.length) out.push({ tom: "aviso", texto: `${f(v.dupOutro.length)} código(s) de barras repetido(s) em produtos diferentes: ficou valendo o primeiro` });
  if (v.semBarra.length) out.push({ tom: "aviso", texto: `${f(v.semBarra.length)} produto(s) sem código de barras: só dá para achar pela pesquisa ou pelo código interno` });
  if (v.estoqueInvalido.length) out.push({ tom: "aviso", texto: `${f(v.estoqueInvalido.length)} estoque(s) inválido(s): ficaram sem o estoque do sistema` });
  if (v.estoqueNeg.length) out.push({ tom: "aviso", texto: `${f(v.estoqueNeg.length)} produto(s) com estoque negativo na Trier` });
  if (v.multiLinha.length) out.push({ tom: "aviso", texto: `${f(v.multiLinha.length)} produto(s) em mais de uma linha (vários EAN ou lotes): vale o estoque da 1ª linha` });
  if (v.ignoradas) out.push({ tom: "info", texto: `${f(v.ignoradas)} linha(s) sem código ignorada(s) (títulos, totais)` });
  return out;
}
