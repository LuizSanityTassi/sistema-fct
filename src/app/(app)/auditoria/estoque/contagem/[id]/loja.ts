// Auditoria de estoque no aparelho: guarda a auditoria no próprio celular (IndexedDB), lança cada leitura como um
// evento, manda para o servidor e recebe os eventos da equipe a cada 3 segundos. Sem internet, as leituras ficam
// guardadas no aparelho e vão sozinhas quando a conexão volta.
import { createClient } from "@/lib/supabase/client";
import type { Json } from "@/lib/supabase/types";
import { aplicar, Base, chave, emRecontagem, LIMITE_CONFIRMAR, novaContagem, valorAtivo, type Contagem, type Evento, type Produto, type ProdutoBase, type TipoLeitura } from "@/lib/estoque/motor";
import type { Validacao } from "@/lib/estoque/importar";

export type Meta = {
  id: string;
  codigo: string;
  branchId: string;
  filial: string;
  setor: string | null;
  modo: "cega" | "assistida";
  situacao: "em_andamento" | "finalizada" | "cancelada";
  criadoPor: string | null;
  criadoEm: number;
  canceladaMotivo: string | null;
  arquivo: string | null;
  hash: string | null;
  temEstoque: boolean;
  temSetor: boolean;
  validacao: Validacao | null;
  totalProdutos: number;
};
type RespostaAbrir = { meta: Meta; acesso: "gestor" | "equipe"; veEstoque: boolean; estoque: Record<string, number | null> | null; produtos: ProdutoBase[] | null };
type RespostaReceber = { eventos: Evento[]; ultimo: number; fim: boolean; situacao: Meta["situacao"]; equipe: { dev: string; user: string; visto: number }[]; agora: number };
type Local = { v: 1; dev: string; user: string; nseq: number; pending: Evento[]; ultimo: number; caixa: number };

/** Resultado de uma leitura, para a tela dar o retorno certo (som, cor, mensagem). */
export type Leitura =
  | { tipo: "achou"; p: Produto; ev: Evento }
  | { tipo: "naocad"; code: string; ev: Evento }
  | { tipo: "fora"; p: Produto }
  | { tipo: "travada" }
  | { tipo: "confirmar"; qtd: number; desc: string; seguir: () => Leitura };

// ---------------------------------------------------------------------------------------------------------------
// IndexedDB (uma chave por auditoria)
// ---------------------------------------------------------------------------------------------------------------
let dbp: Promise<IDBDatabase> | null = null;
function idb() {
  if (!dbp)
    dbp = new Promise((ok, falha) => {
      const r = indexedDB.open("fct-auditoria-estoque", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => falha(r.error);
    });
  return dbp;
}
async function idbGet<T>(k: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((ok, falha) => {
    const q = db.transaction("kv").objectStore("kv").get(k);
    q.onsuccess = () => ok(q.result as T | undefined);
    q.onerror = () => falha(q.error);
  });
}
async function idbSet(k: string, v: unknown) {
  const db = await idb();
  return new Promise<void>((ok, falha) => {
    const tx = db.transaction("kv", "readwrite");
    const st = tx.objectStore("kv");
    if (v === undefined) st.delete(k);
    else st.put(v, k);
    tx.oncomplete = () => ok();
    tx.onerror = () => falha(tx.error);
    tx.onabort = () => falha(tx.error);
  });
}

function rid(n: number) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return [...a].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}
const limpar = (e: Evento) => {
  const c = { ...e };
  delete c.desfeito;
  delete c.ignorado;
  delete c.sent;
  return c;
};
const NOME_SALVO = "fct-auditoria-estoque-nome";

export class ContagemLoja {
  readonly id: string;
  meta: Meta | null = null;
  acesso: "gestor" | "equipe" = "equipe";
  veEstoque = false;
  base: Base | null = null;
  S: Contagem = novaContagem();
  L: Local | null = null;
  eventos: Evento[] = [];
  online: boolean | null = null;
  equipe: RespostaReceber["equipe"] = [];
  agoraServidor = 0;
  erro: string | null = null;
  carregando = true;
  versao = 0;
  /** a tela recebe os avisos (leitura recusada, sem conexão…) */
  aviso: ((msg: string) => void) | null = null;

  private ouvintes = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private salvar: ReturnType<typeof setTimeout> | null = null;
  private eventosSujos = false;
  private sincronizando = false;
  private produtosBase: ProdutoBase[] = [];
  private supabase = createClient();
  private parado = false;

  constructor(id: string) {
    this.id = id;
  }

  subscribe = (fn: () => void) => {
    this.ouvintes.add(fn);
    return () => {
      this.ouvintes.delete(fn);
    };
  };
  getVersao = () => this.versao;
  avisar() {
    this.versao++;
    for (const fn of this.ouvintes) fn();
  }

  definirAviso(fn: ((msg: string) => void) | null) {
    this.aviso = fn;
  }

  get gestor() {
    return this.acesso === "gestor";
  }
  /** finalizada ou cancelada: ninguém lança mais nada */
  get travada() {
    return this.S.finalizada || this.meta?.situacao === "cancelada";
  }
  get caixa() {
    return this.L && this.L.caixa > 1 ? this.L.caixa : 1;
  }
  get naoEnviados() {
    return this.L ? this.L.pending.filter((e) => !e.sent).length : 0;
  }

  private async abrir(comProdutos: boolean): Promise<RespostaAbrir> {
    const { data, error } = await this.supabase.rpc("aud_estoque_abrir", { p_id: this.id, p_com_produtos: comProdutos });
    if (error) throw new Error(error.message);
    return data as unknown as RespostaAbrir;
  }

  async iniciar(nomePadrao: string) {
    this.parado = false;
    try {
      const [est, produtosCache] = await Promise.all([idbGet<Local>(`${this.id}:estado`).catch(() => undefined), idbGet<ProdutoBase[]>(`${this.id}:produtos`).catch(() => undefined)]);
      let r = await this.abrir(!produtosCache);
      let produtos = produtosCache;
      if (!produtos) {
        if (!r.produtos) r = await this.abrir(true);
        produtos = r.produtos ?? [];
        idbSet(`${this.id}:produtos`, produtos).catch(() => {});
      }
      this.meta = r.meta;
      this.acesso = r.acesso;
      this.veEstoque = r.veEstoque;
      this.produtosBase = produtos;
      this.base = new Base(produtos, r.estoque);
      let nome = nomePadrao;
      try {
        nome = localStorage.getItem(NOME_SALVO) || nomePadrao;
      } catch {
        /* sem armazenamento */
      }
      if (est?.dev) {
        this.L = est;
        this.eventos = (await idbGet<Evento[]>(`${this.id}:eventos`).catch(() => undefined)) ?? [];
        // sem os eventos guardados, recomeça a leitura do zero (os não enviados continuam em pending)
        if (!this.eventos.length) this.L.ultimo = 0;
      } else {
        this.L = { v: 1, dev: rid(12), user: nome, nseq: 0, pending: [], ultimo: 0, caixa: 0 };
      }
      this.reconstruir();
      this.carregando = false;
      this.eventosSujos = true;
      this.persistir();
      this.avisar();
      if (this.parado) return;
      void this.sync();
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(() => {
        if (!document.hidden) void this.sync();
      }, 3000);
      window.addEventListener("online", this.aoVoltar);
      document.addEventListener("visibilitychange", this.aoTrocarAba);
    } catch (e) {
      this.erro = e instanceof Error ? e.message : String(e);
      this.carregando = false;
      this.avisar();
    }
  }

  parar() {
    this.parado = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    window.removeEventListener("online", this.aoVoltar);
    document.removeEventListener("visibilitychange", this.aoTrocarAba);
    void this.gravar();
  }

  private aoVoltar = () => void this.sync();
  private aoTrocarAba = () => {
    if (document.hidden) void this.gravar();
    else void this.sync();
  };

  // ---- guardar no aparelho ----
  private persistir() {
    if (this.salvar) clearTimeout(this.salvar);
    this.salvar = setTimeout(() => void this.gravar(), 200);
  }
  private async gravar() {
    if (this.salvar) clearTimeout(this.salvar);
    this.salvar = null;
    if (!this.L) return;
    try {
      await idbSet(`${this.id}:estado`, this.L);
      if (this.eventosSujos) {
        await idbSet(`${this.id}:eventos`, this.eventos);
        this.eventosSujos = false;
      }
    } catch {
      this.aviso?.("Não consegui guardar neste aparelho. Exporte o Excel por segurança.");
    }
  }

  reconstruir() {
    this.S = novaContagem();
    for (const e of this.eventos) aplicar(this.S, e);
    for (const e of this.L?.pending ?? []) aplicar(this.S, e);
  }

  // ---- servidor ----
  async sync() {
    if (this.sincronizando || !this.L || !this.meta) return;
    this.sincronizando = true;
    const L = this.L;
    try {
      const enviar = L.pending.filter((e) => !e.sent);
      for (let i = 0; i < enviar.length; i += 500) {
        const { data, error } = await this.supabase.rpc("aud_estoque_enviar", { p_id: this.id, p_dev: L.dev, p_nome: L.user, p_eventos: enviar.slice(i, i + 500).map(limpar) as unknown as Json });
        if (error) throw new Error(error.message);
        const r = data as unknown as { aceitos: string[]; recusados: { uid: string; motivo: string }[] };
        const aceitos = new Set(r.aceitos);
        for (const e of L.pending) if (aceitos.has(e.uid)) e.sent = true;
        if (r.recusados.length) {
          const rej = new Set(r.recusados.map((x) => x.uid));
          L.pending = L.pending.filter((e) => !rej.has(e.uid));
          this.reconstruir();
          this.aviso?.(r.recusados[0].motivo + (r.recusados.length > 1 ? ` (${r.recusados.length} lançamentos recusados)` : ""));
        }
        this.persistir();
      }
      let fim = false;
      while (!fim) {
        const { data, error } = await this.supabase.rpc("aud_estoque_receber", { p_id: this.id, p_desde: L.ultimo, p_dev: L.dev });
        if (error) throw new Error(error.message);
        const r = data as unknown as RespostaReceber;
        if (r.eventos.length) {
          const chegaram = new Set<string>();
          for (const e of r.eventos) {
            this.eventos.push(e);
            chegaram.add(e.uid);
            aplicar(this.S, e);
          }
          L.pending = L.pending.filter((e) => !chegaram.has(e.uid));
          this.eventosSujos = true;
        }
        L.ultimo = r.ultimo;
        fim = r.fim;
        this.equipe = r.equipe ?? [];
        this.agoraServidor = r.agora || Date.now();
        if (r.situacao !== this.meta.situacao) await this.atualizarMeta();
      }
      this.online = true;
      this.persistir();
    } catch (e) {
      this.online = false;
      const msg = e instanceof Error ? e.message : "";
      if (/não tem acesso/i.test(msg)) this.erro = msg;
    } finally {
      this.sincronizando = false;
      this.avisar();
    }
  }

  /** A situação mudou (finalizada, reaberta, cancelada): relê os dados e, se agora pode, o estoque da Trier. */
  private async atualizarMeta() {
    const r = await this.abrir(false);
    this.meta = r.meta;
    this.acesso = r.acesso;
    this.veEstoque = r.veEstoque;
    this.base = new Base(this.produtosBase, r.estoque);
  }

  private emitir(ev: Partial<Evento> & Pick<Evento, "type">): Evento {
    const L = this.L!;
    const e = ev as Evento;
    L.nseq++;
    e.uid = `${L.dev}-${L.nseq}`;
    e.n = L.nseq;
    e.dev = L.dev;
    e.user = L.user;
    e.t = Date.now();
    L.pending.push(e);
    aplicar(this.S, e);
    this.persistir();
    setTimeout(() => void this.sync(), 250);
    this.avisar();
    return e;
  }

  // ---- contagem ----
  /** Grava o novo total do produto (a diferença vira o evento). */
  definirValor(p: Produto, novo: number, k: TipoLeitura, o: { code?: string; motivo?: string; obs?: string } = {}): Evento | null {
    if (this.travada) {
      this.aviso?.("Auditoria finalizada: quem audita a loja precisa reabrir.");
      return null;
    }
    novo = Math.max(0, novo);
    const r = emRecontagem(this.S, p);
    const antes = r ? (r.active ? Math.max(0, r.sum) : null) : Math.max(0, this.S.counts[p.id] || 0);
    return this.emitir({ type: "q", k, pid: p.id, code: o.code || p.barcodes[0] || p.code || "", name: p.desc, d: novo - (antes || 0), rec: !!r, round: r ? r.round : 0, antes, depois: novo, motivo: o.motivo || "", obs: o.obs || "" });
  }

  /** Soma uma quantidade ao produto (leitura, lançamento manual). Acima de 20 pede confirmação. */
  somar(p: Produto, qtd: number, k: TipoLeitura, code = "", confirmar = false): Leitura {
    if (this.travada) return { tipo: "travada" };
    if (this.S.fase === "recontagem" && !this.S.recount[p.id]) return { tipo: "fora", p };
    const seguir = (): Leitura => {
      const ev = this.definirValor(p, valorAtivo(this.S, p) + qtd, k, { code });
      return ev ? { tipo: "achou", p, ev } : { tipo: "travada" };
    };
    if (confirmar && Math.abs(qtd) > LIMITE_CONFIRMAR) return { tipo: "confirmar", qtd, desc: p.desc, seguir };
    return seguir();
  }

  /** Código lido pela câmera ou digitado ("12*7891234567890" lança 12 unidades). */
  registrar(entrada: string, via: "camera" | "manual"): Leitura | null {
    if (this.travada) return { tipo: "travada" };
    if (!this.base) return null;
    let qtd = this.caixa;
    let code = String(entrada).trim();
    let digitada = false;
    const m = code.match(/^(-?\d{1,5})\s*[*xX]\s*(.{4,})$/);
    if (m) {
      qtd = parseInt(m[1], 10);
      code = m[2].trim();
      digitada = true;
    }
    if (!qtd || !code) return null;
    const i = this.base.achar(code);
    if (i < 0) {
      const k = chave(code);
      const seguir = (): Leitura => ({ tipo: "naocad", code: k, ev: this.emitir({ type: "q", k: "naocad", code: k, name: "", d: qtd }) });
      if (digitada && Math.abs(qtd) > LIMITE_CONFIRMAR) return { tipo: "confirmar", qtd, desc: "Código não cadastrado " + k, seguir };
      return seguir();
    }
    return this.somar(this.base.produtos[i], qtd, via === "camera" ? "leitura" : "manual", code, digitada);
  }

  /** Corrige a quantidade de um código não cadastrado. */
  corrigirNaoCadastrado(code: string, novo: number, motivo: string) {
    if (this.travada) return;
    const atual = this.S.unknown[code] || 0;
    this.emitir({ type: "q", k: "correcao", code, name: "(não cadastrado) " + code, d: Math.max(0, novo) - atual, antes: atual, depois: Math.max(0, novo), motivo });
  }

  /** Desfaz a última leitura DESTE aparelho (o registro fica riscado no histórico). */
  desfazerUltima(): Evento | null {
    if (this.travada || !this.L) return null;
    const log = this.S.log;
    for (let i = log.length - 1; i >= 0; i--) {
      const e = log[i];
      if (e.dev !== this.L.dev || e.type !== "q" || e.desfeito || e.ignorado || !["leitura", "manual", "ajuste", "naocad"].includes(e.k ?? "")) continue;
      this.emitir({ type: "undo", ref: e.uid, pid: e.pid, code: e.code, name: e.name, d: -(e.d ?? 0), rec: e.rec });
      return e;
    }
    return null;
  }

  definirCaixa(n: number) {
    if (!this.L) return;
    this.L.caixa = n > 1 ? n : 0;
    this.persistir();
    this.avisar();
  }

  definirNome(nome: string) {
    if (!this.L || !nome.trim()) return;
    this.L.user = nome.trim().slice(0, 60);
    try {
      localStorage.setItem(NOME_SALVO, this.L.user);
    } catch {
      /* sem armazenamento */
    }
    this.persistir();
    this.avisar();
  }

  // ---- ações de quem audita (o servidor confere) ----
  pedirRecontagem(ids: string[]) {
    const validos = ids.filter((id) => this.base?.porId(id));
    if (validos.length) this.emitir({ type: "recStart", ids: validos });
  }
  encerrarRecontagem() {
    this.emitir({ type: "recEnd" });
  }
  finalizar() {
    this.emitir({ type: "finalizar" });
  }
  reabrir(motivo: string) {
    this.emitir({ type: "reabrir", motivo });
  }
}
