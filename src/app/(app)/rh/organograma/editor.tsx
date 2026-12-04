"use client";

// Editor do organograma pelo teclado, como uma lista com recuo: Enter cria a caixa de baixo, Tab põe a caixa embaixo
// da de cima, Shift+Tab sobe um nível, Alt+↑/↓ muda a ordem, ↑/↓ anda, Backspace numa caixa vazia apaga, @ vai para o
// campo de pessoa. Nada vai para o banco até "Salvar versão"; enquanto isso o rascunho fica guardado neste navegador.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Eye, IndentDecrease, IndentIncrease, Pencil, Plus, Save, Trash2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fimDaSubarvore, normalizar, novoId, profundidades, validarOrganograma, type NoOrg, type PessoaOrg } from "@/lib/rh/organograma";
import { cn } from "@/lib/utils";
import { salvarOrganograma } from "./actions";
import { CSS_ORGANOGRAMA, GraficoOrganograma } from "./grafico";

export type FuncOrg = { id: string; nome: string; cargo: string | null; filial: string | null };
type Props = { inicial: NoOrg[]; base: number | null; restauradaDe: number | null; funcionarios: FuncOrg[] };
type Foco = { id: string; campo: "titulo" | "pessoa" };

const CHAVE = "fct-organograma-rascunho-v1";
const nada = () => () => {};

// ------------------------------------------------------------------------------------------------ operações (puras)
function inserirIrma(nos: NoOrg[], i: number): [NoOrg[], string] {
  const fim = fimDaSubarvore(nos, i);
  const n: NoOrg = { id: novoId(), pai: nos[i].pai, titulo: "", pessoas: [] };
  return [[...nos.slice(0, fim), n, ...nos.slice(fim)], n.id];
}
function inserirFilha(nos: NoOrg[], i: number): [NoOrg[], string] {
  const n: NoOrg = { id: novoId(), pai: nos[i].id, titulo: "", pessoas: [] };
  return [[...nos.slice(0, i + 1), n, ...nos.slice(i + 1)], n.id];
}
/** Vira filha da irmã de cima (fica por último embaixo dela). */
function indentar(nos: NoOrg[], i: number): NoOrg[] | null {
  const pai = nos[i].pai;
  for (let j = i - 1; j >= 0; j--) {
    if (nos[j].pai === pai) return nos.map((n, k) => (k === i ? { ...n, pai: nos[j].id } : n));
    if (nos[j].id === pai) break;
  }
  return null;
}
/** Sobe um nível: passa a ser irmã da caixa de cima, logo depois dela e de tudo que está embaixo dela. */
function desindentar(nos: NoOrg[], i: number): NoOrg[] | null {
  const n = nos[i];
  if (!n.pai) return null;
  const avo = nos.find((x) => x.id === n.pai)?.pai ?? null;
  const fim = fimDaSubarvore(nos, i);
  const bloco = nos.slice(i, fim).map((x, k) => (k === 0 ? { ...x, pai: avo } : x));
  const resto = [...nos.slice(0, i), ...nos.slice(fim)];
  const p = resto.findIndex((x) => x.id === n.pai);
  const fimP = fimDaSubarvore(resto, p);
  return [...resto.slice(0, fimP), ...bloco, ...resto.slice(fimP)];
}
function mover(nos: NoOrg[], i: number, dir: -1 | 1): NoOrg[] | null {
  const pai = nos[i].pai;
  const fim = fimDaSubarvore(nos, i);
  if (dir === -1) {
    let j = i - 1;
    for (; j >= 0; j--) {
      if (nos[j].pai === pai) break;
      if (nos[j].id === pai) return null;
    }
    if (j < 0) return null;
    return [...nos.slice(0, j), ...nos.slice(i, fim), ...nos.slice(j, i), ...nos.slice(fim)];
  }
  if (fim >= nos.length || nos[fim].pai !== pai) return null;
  const fim2 = fimDaSubarvore(nos, fim);
  return [...nos.slice(0, i), ...nos.slice(fim, fim2), ...nos.slice(i, fim), ...nos.slice(fim2)];
}
/** Apaga a caixa; quem estava embaixo dela sobe para o lugar dela. */
function apagar(nos: NoOrg[], i: number): NoOrg[] {
  const n = nos[i];
  return nos.filter((_, k) => k !== i).map((x) => (x.pai === n.id ? { ...x, pai: n.pai } : x));
}
/** Na hora de salvar: tira as caixas em branco sem ninguém e sem nada embaixo. */
function semVazias(nos: NoOrg[]) {
  const temFilho = new Set(nos.map((n) => n.pai));
  return nos.filter((n) => n.titulo.trim() || n.pessoas.length || temFilho.has(n.id));
}

const rotuloFunc = (f: FuncOrg) => [f.nome, f.filial, f.cargo].filter(Boolean).join(" · ");
const sem = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function EditorOrganograma({ inicial, base, restauradaDe, funcionarios }: Props) {
  const router = useRouter();
  const montado = useSyncExternalStore(nada, () => true, () => false);
  const [nos, setNos] = useState<NoOrg[]>(() => (inicial.length ? inicial : [{ id: novoId(), pai: null, titulo: "Diretoria", pessoas: [] }]));
  const [salvoJson, setSalvoJson] = useState(() => JSON.stringify(inicial));
  const [baseAtual, setBaseAtual] = useState(base);
  const [restaurada, setRestaurada] = useState(restauradaDe);
  const [historico, setHistorico] = useState<NoOrg[][]>([]);
  const [observacao, setObservacao] = useState("");
  const [msg, setMsg] = useState<{ tom: "ok" | "erro"; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [previa, setPrevia] = useState(false);
  const [zoom, setZoom] = useState(0.8);
  const [rascunhoDecidido, setRascunhoDecidido] = useState(false);
  const [rascunhoGuardado] = useState<string | null>(() => (typeof window === "undefined" ? null : window.localStorage.getItem(CHAVE)));
  const titulos = useRef(new Map<string, HTMLInputElement>());
  const pessoasRef = useRef(new Map<string, HTMLInputElement>());
  const foco = useRef<Foco | null>(null);

  const sujo = JSON.stringify(nos) !== salvoJson;
  const prof = useMemo(() => profundidades(nos), [nos]);
  const porLabel = useMemo(() => new Map(funcionarios.map((f) => [rotuloFunc(f), f])), [funcionarios]);
  const ativos = useMemo(() => new Set(funcionarios.map((f) => f.id)), [funcionarios]);
  const onde = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const n of nos) for (const p of n.pessoas) m.set(p.id, [...(m.get(p.id) ?? []), n.id]);
    return m;
  }, [nos]);
  const titulosPorId = useMemo(() => new Map(nos.map((n) => [n.id, n.titulo])), [nos]);
  const foraDoCadastro = useMemo(() => new Set(nos.flatMap((n) => n.pessoas.filter((p) => !ativos.has(p.id)).map((p) => p.id))), [nos, ativos]);

  const rascunho = useMemo(() => {
    if (!rascunhoGuardado) return null;
    try {
      const r = JSON.parse(rascunhoGuardado) as { base: number | null; nos: NoOrg[]; em: string };
      return Array.isArray(r.nos) && r.base === base && JSON.stringify(r.nos) !== JSON.stringify(inicial) ? r : null;
    } catch {
      return null;
    }
  }, [rascunhoGuardado, base, inicial]);

  // foco depois de criar/mover caixa (sem estado: só o DOM)
  useLayoutEffect(() => {
    const f = foco.current;
    if (!f) return;
    foco.current = null;
    const el = (f.campo === "pessoa" ? pessoasRef : titulos).current.get(f.id);
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  });
  // rascunho no navegador enquanto não salva
  useEffect(() => {
    if (!sujo) return;
    const t = setTimeout(() => window.localStorage.setItem(CHAVE, JSON.stringify({ base: baseAtual, nos, em: new Date().toISOString() })), 400);
    return () => clearTimeout(t);
  }, [nos, sujo, baseAtual]);
  useEffect(() => {
    if (!sujo) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [sujo]);

  function mudar(novo: NoOrg[] | null, focar?: Foco) {
    if (!novo) return;
    setHistorico((h) => [...h.slice(-49), nos]);
    setNos(novo);
    setMsg(null);
    if (focar) foco.current = focar;
  }
  const setTitulo = (id: string, titulo: string) => setNos((ns) => ns.map((n) => (n.id === id ? { ...n, titulo } : n)));
  const porPessoa = (id: string, pessoas: (atual: PessoaOrg[]) => PessoaOrg[]) => mudar(nos.map((n) => (n.id === id ? { ...n, pessoas: pessoas(n.pessoas) } : n)));

  function desfazer() {
    const anterior = historico[historico.length - 1];
    if (!anterior) return;
    setHistorico((h) => h.slice(0, -1));
    setNos(anterior);
  }

  function teclaTitulo(e: React.KeyboardEvent<HTMLInputElement>, i: number) {
    const n = nos[i];
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const [novo, id] = e.ctrlKey || e.metaKey ? inserirFilha(nos, i) : inserirIrma(nos, i);
      mudar(novo, { id, campo: "titulo" });
    } else if (e.key === "Tab") {
      e.preventDefault();
      mudar(e.shiftKey ? desindentar(nos, i) : indentar(nos, i), { id: n.id, campo: "titulo" });
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.altKey) {
      e.preventDefault();
      mudar(mover(nos, i, e.key === "ArrowUp" ? -1 : 1), { id: n.id, campo: "titulo" });
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const j = i + (e.key === "ArrowUp" ? -1 : 1);
      if (j >= 0 && j < nos.length) {
        e.preventDefault();
        titulos.current.get(nos[j].id)?.focus();
      }
    } else if (e.key === "Backspace" && n.titulo === "" && nos.length > 1) {
      e.preventDefault();
      const vizinha = nos[i - 1] ?? nos[i + 1];
      mudar(apagar(nos, i), vizinha ? { id: vizinha.id, campo: "titulo" } : undefined);
    } else if (e.key === "@") {
      e.preventDefault();
      pessoasRef.current.get(n.id)?.focus();
    }
  }

  function adicionarPessoa(noId: string, f: FuncOrg, input: HTMLInputElement) {
    input.value = "";
    porPessoa(noId, (ps) => (ps.some((p) => p.id === f.id) ? ps : [...ps, { id: f.id, nome: f.nome, cargo: f.cargo, filial: f.filial }]));
    foco.current = { id: noId, campo: "pessoa" };
  }
  function procurar(valor: string): FuncOrg | null {
    const exato = porLabel.get(valor);
    if (exato) return exato;
    const t = sem(valor.trim());
    if (t.length < 3) return null;
    const achados = funcionarios.filter((f) => sem(rotuloFunc(f)).includes(t));
    return achados.length === 1 ? achados[0] : null;
  }
  function teclaPessoa(e: React.KeyboardEvent<HTMLInputElement>, n: NoOrg) {
    const input = e.currentTarget;
    if (e.key === "Enter") {
      e.preventDefault();
      if (!input.value.trim()) {
        titulos.current.get(n.id)?.focus();
        return;
      }
      const f = procurar(input.value);
      if (f) adicionarPessoa(n.id, f, input);
      else setMsg({ tom: "erro", texto: `Não achei um funcionário só com "${input.value}". Escolha na lista.` });
    } else if (e.key === "Escape") {
      e.preventDefault();
      input.value = "";
      titulos.current.get(n.id)?.focus();
    } else if (e.key === "Backspace" && !input.value && n.pessoas.length) {
      e.preventDefault();
      porPessoa(n.id, (ps) => ps.slice(0, -1));
      foco.current = { id: n.id, campo: "pessoa" };
    }
  }

  async function salvar() {
    const limpos = normalizar(semVazias(nos));
    const problema = validarOrganograma(limpos);
    if (problema) {
      setMsg({ tom: "erro", texto: problema });
      return;
    }
    setSalvando(true);
    setMsg(null);
    try {
      const r = await salvarOrganograma(limpos, observacao, restaurada);
      if (!r.ok) {
        setMsg({ tom: "erro", texto: r.erro });
        return;
      }
      setNos(r.nos);
      setSalvoJson(JSON.stringify(r.nos));
      setBaseAtual(r.versao);
      setRestaurada(null);
      setObservacao("");
      setHistorico([]);
      window.localStorage.removeItem(CHAVE);
      setMsg({ tom: "ok", texto: `Versão ${r.versao} salva.` });
      router.refresh();
    } catch {
      setMsg({ tom: "erro", texto: "Não consegui salvar (sem conexão?). O rascunho continua guardado neste navegador." });
    } finally {
      setSalvando(false);
    }
  }

  const btn = "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30";

  return (
    <div className="space-y-3">
      <style>{CSS_ORGANOGRAMA}</style>
      {montado && rascunho && !rascunhoDecidido && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>Tem um rascunho não salvo deste organograma ({new Date(rascunho.em).toLocaleString("pt-BR")}).</span>
          <span className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                mudar(normalizar(rascunho.nos));
                setRascunhoDecidido(true);
              }}
            >
              Recuperar rascunho
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                window.localStorage.removeItem(CHAVE);
                setRascunhoDecidido(true);
              }}
            >
              Descartar
            </Button>
          </span>
        </div>
      )}

      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2">
        <Button size="sm" variant={previa ? "outline" : "default"} onClick={() => setPrevia(false)} aria-pressed={!previa}>
          <Pencil data-icon="inline-start" /> Editar
        </Button>
        <Button size="sm" variant={previa ? "default" : "outline"} onClick={() => setPrevia(true)} aria-pressed={previa}>
          <Eye data-icon="inline-start" /> Ver como fica
        </Button>
        <Button size="sm" variant="outline" onClick={desfazer} disabled={!historico.length}>
          <Undo2 data-icon="inline-start" /> Desfazer
        </Button>
        {previa && (
          <label className="flex items-center gap-1 text-sm">
            Zoom
            <select className="rounded-md border bg-background px-1 py-1" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
              {[0.5, 0.65, 0.8, 1].map((z) => (
                <option key={z} value={z}>
                  {Math.round(z * 100)}%
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <input
            className="h-8 w-56 rounded-md border bg-background px-2 text-sm"
            placeholder="O que mudou (opcional)"
            maxLength={300}
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
            aria-label="Observação da versão"
          />
          <span className={cn("text-xs", sujo ? "text-amber-700" : "text-muted-foreground")}>{sujo ? "Não salvo" : baseAtual ? `Igual à versão ${baseAtual}` : ""}</span>
          <Button size="sm" onClick={salvar} disabled={salvando || !sujo}>
            <Save data-icon="inline-start" /> {salvando ? "Salvando…" : `Salvar versão ${(baseAtual ?? 0) + 1}`}
          </Button>
        </span>
      </div>
      {restaurada && <p className="text-sm text-muted-foreground">Editando a partir da versão {restaurada}. Ao salvar, ela vira a versão mais nova (as outras continuam no histórico).</p>}
      {msg && (
        <p role={msg.tom === "erro" ? "alert" : "status"} className={cn("rounded-lg border px-3 py-2 text-sm", msg.tom === "erro" ? "border-red-300 bg-red-50 text-red-800" : "border-emerald-300 bg-emerald-50 text-emerald-800")}>
          {msg.texto}
        </p>
      )}

      {previa ? (
        <div className="overflow-auto rounded-xl border bg-white p-4">
          <GraficoOrganograma nos={nos.filter((n) => n.titulo.trim() || n.pessoas.length)} alertas={foraDoCadastro} zoom={zoom} />
        </div>
      ) : (
        <div className="rounded-xl border bg-card">
          <p className="border-b px-4 py-2 text-xs text-muted-foreground">
            <kbd>Enter</kbd> nova caixa · <kbd>Ctrl+Enter</kbd> caixa embaixo · <kbd>Tab</kbd> põe embaixo da de cima · <kbd>Shift+Tab</kbd> sobe um nível · <kbd>Alt+↑↓</kbd> muda a ordem · <kbd>↑↓</kbd> anda · <kbd>@</kbd> põe pessoa · <kbd>Backspace</kbd> na caixa vazia apaga
          </p>
          <datalist id="org-funcionarios">
            {funcionarios.map((f) => (
              <option key={f.id} value={rotuloFunc(f)} />
            ))}
          </datalist>
          <ol className="py-2" aria-label="Caixas do organograma">
            {nos.map((n, i) => {
              const d = prof.get(n.id) ?? 0;
              return (
                <li key={n.id} className="group flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1 hover:bg-muted/40" style={{ paddingLeft: `${0.75 + d * 1.6}rem` }}>
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", d === 0 ? "bg-fct-tinta" : "bg-[#E30613]")} />
                  <input
                    ref={(el) => {
                      if (el) titulos.current.set(n.id, el);
                      else titulos.current.delete(n.id);
                    }}
                    value={n.titulo}
                    onChange={(e) => setTitulo(n.id, e.target.value)}
                    onKeyDown={(e) => teclaTitulo(e, i)}
                    maxLength={120}
                    placeholder="Cargo ou área (ex.: Gerente regional Sul)"
                    aria-label={`Caixa ${i + 1}, nível ${d + 1}`}
                    className={cn("h-8 min-w-[14rem] flex-1 rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold outline-none focus:border-input focus:bg-background", !n.titulo.trim() && "border-dashed border-amber-400")}
                  />
                  {n.pessoas.map((p) => {
                    const repetida = (onde.get(p.id)?.length ?? 0) > 1;
                    const fora = !ativos.has(p.id);
                    return (
                      <span
                        key={p.id}
                        className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs", fora ? "border-red-300 bg-red-50 text-red-800" : repetida ? "border-amber-300 bg-amber-50 text-amber-900" : "bg-background")}
                        title={
                          fora
                            ? "Não está ativo no cadastro do RH"
                            : repetida
                              ? `Também em: ${onde.get(p.id)!.filter((id) => id !== n.id).map((id) => titulosPorId.get(id) || "(sem título)").join(", ")}`
                              : [p.cargo, p.filial].filter(Boolean).join(" · ")
                        }
                      >
                        {p.nome}
                        <button type="button" className="rounded-full hover:bg-muted" aria-label={`Tirar ${p.nome} desta caixa`} onClick={() => porPessoa(n.id, (ps) => ps.filter((x) => x.id !== p.id))}>
                          <X className="size-3" />
                        </button>
                      </span>
                    );
                  })}
                  <input
                    ref={(el) => {
                      if (el) pessoasRef.current.set(n.id, el);
                      else pessoasRef.current.delete(n.id);
                    }}
                    list="org-funcionarios"
                    placeholder="+ pessoa (@)"
                    aria-label={`Pôr pessoa na caixa ${n.titulo || i + 1}`}
                    onChange={(e) => {
                      const f = porLabel.get(e.currentTarget.value);
                      if (f) adicionarPessoa(n.id, f, e.currentTarget);
                    }}
                    onKeyDown={(e) => teclaPessoa(e, n)}
                    className="h-7 w-40 rounded-md border border-dashed bg-transparent px-2 text-xs outline-none focus:w-64 focus:border-solid focus:bg-background"
                  />
                  <span className="ml-auto flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                    <button type="button" className={btn} aria-label="Nova caixa embaixo desta" title="Nova caixa embaixo desta (Ctrl+Enter)" onClick={() => { const [novo, id] = inserirFilha(nos, i); mudar(novo, { id, campo: "titulo" }); }}>
                      <Plus className="size-4" />
                    </button>
                    <button type="button" className={btn} aria-label="Subir um nível" title="Subir um nível (Shift+Tab)" disabled={!n.pai} onClick={() => mudar(desindentar(nos, i), { id: n.id, campo: "titulo" })}>
                      <IndentDecrease className="size-4" />
                    </button>
                    <button type="button" className={btn} aria-label="Pôr embaixo da caixa de cima" title="Pôr embaixo da caixa de cima (Tab)" onClick={() => mudar(indentar(nos, i), { id: n.id, campo: "titulo" })}>
                      <IndentIncrease className="size-4" />
                    </button>
                    <button type="button" className={btn} aria-label="Mover para cima" title="Mover para cima (Alt+↑)" onClick={() => mudar(mover(nos, i, -1), { id: n.id, campo: "titulo" })}>
                      <ArrowUp className="size-4" />
                    </button>
                    <button type="button" className={btn} aria-label="Mover para baixo" title="Mover para baixo (Alt+↓)" onClick={() => mudar(mover(nos, i, 1), { id: n.id, campo: "titulo" })}>
                      <ArrowDown className="size-4" />
                    </button>
                    <button type="button" className={btn} aria-label="Apagar caixa" title="Apagar caixa (quem está embaixo sobe)" disabled={nos.length === 1} onClick={() => mudar(apagar(nos, i))}>
                      <Trash2 className="size-4" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="border-t px-3 py-2">
            <Button size="sm" variant="outline" onClick={() => { const n: NoOrg = { id: novoId(), pai: null, titulo: "", pessoas: [] }; mudar([...nos, n], { id: n.id, campo: "titulo" }); }}>
              <Plus data-icon="inline-start" /> Caixa no topo
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
