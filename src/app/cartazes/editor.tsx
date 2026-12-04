"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Camera, FileSpreadsheet, Plus, Printer, Search, Trash2 } from "lucide-react";
import { CameraLeitor, type RetornoCamera } from "@/app/(app)/auditoria/estoque/contagem/[id]/camera";
import { SelectNativo } from "@/components/form/campo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CHAMADAS,
  conferirCartaz,
  dataBr,
  ehFormato,
  ehTipo,
  FORMATOS,
  hojeIsoLocal,
  itemVazio,
  lerPreco,
  reais,
  tipoProvavel,
  TIPOS,
  type Ajustes,
  type ItemCartaz,
  advertenciaMip,
} from "@/lib/cartazes/regras";
import { cn } from "cn";
import { buscarProdutoCartaz, lerPlanilhaCartazes, type ProdutoAchado } from "./actions";
import { Cartaz, CSS_CARTAZES, Etiqueta } from "./pecas";

const CHAVE = "fct-cartazes-v1";
type Estado = { itens: ItemCartaz[]; ajustes: Ajustes };
const AJUSTES_PADRAO: Ajustes = { formato: "a4", chamada: "OFERTA", condicao: "", validade: "", mostrarCodigo: true };
const novoId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

/** O que ficou salvo neste navegador (a lista some só quando a pessoa limpa). */
function lerSalvo(): Estado {
  try {
    const j = JSON.parse(localStorage.getItem(CHAVE) ?? "null") as Partial<Estado> | null;
    if (!j || typeof j !== "object") return { itens: [], ajustes: AJUSTES_PADRAO };
    const a = { ...AJUSTES_PADRAO, ...(j.ajustes ?? {}) };
    if (!ehFormato(a.formato)) a.formato = "a4";
    const itens = (Array.isArray(j.itens) ? j.itens : []).slice(0, 500).map((i) => {
      const it = itemVazio(typeof i?.id === "string" ? i.id : novoId(), i ?? {});
      if (!ehTipo(it.tipo)) it.tipo = "receita";
      it.copias = Math.min(50, Math.max(1, Math.round(Number(it.copias) || 1)));
      return it;
    });
    return { itens, ajustes: a };
  } catch {
    return { itens: [], ajustes: AJUSTES_PADRAO };
  }
}

const semInscricao = () => () => {};

/** Só monta no navegador: a lista fica guardada nele (localStorage). */
export function EditorCartazes(props: { base: { produtos: number; atualizadoEm: string | null }; podeTrier: boolean }) {
  const montado = React.useSyncExternalStore(semInscricao, () => true, () => false);
  if (!montado) return <p className="p-6 text-sm text-muted-foreground">Abrindo o criador de cartazes…</p>;
  return <Editor {...props} />;
}

function produtoParaItem(p: ProdutoAchado): ItemCartaz {
  return itemVazio(novoId(), { codigo: p.codigo, ean: p.ean ?? "", nome: p.descricao, preco: p.preco, detentor: p.fabricante ?? "", tipo: tipoProvavel(p.descricao, p.linha) });
}

function Editor({ base, podeTrier }: { base: { produtos: number; atualizadoEm: string | null }; podeTrier: boolean }) {
  const [estado, setEstado] = React.useState<Estado>(lerSalvo);
  const { itens, ajustes } = estado;
  React.useEffect(() => {
    localStorage.setItem(CHAVE, JSON.stringify(estado));
  }, [estado]);

  const mudarItem = (id: string, parcial: Partial<ItemCartaz>) => setEstado((e) => ({ ...e, itens: e.itens.map((i) => (i.id === id ? { ...i, ...parcial } : i)) }));
  const tirarItem = (id: string) => setEstado((e) => ({ ...e, itens: e.itens.filter((i) => i.id !== id) }));
  const adicionar = (novos: ItemCartaz[]) => setEstado((e) => ({ ...e, itens: [...novos, ...e.itens].slice(0, 500) }));
  const mudarAjustes = (parcial: Partial<Ajustes>) => setEstado((e) => ({ ...e, ajustes: { ...e.ajustes, ...parcial } }));

  // busca: bipar (leitor USB digita e dá Enter), digitar código/EAN/nome ou a câmera do celular
  const [termo, setTermo] = React.useState("");
  const [achados, setAchados] = React.useState<ProdutoAchado[]>([]);
  const [msg, setMsg] = React.useState<{ tom: "erro" | "aviso" | "ok"; texto: string } | null>(null);
  const [buscando, iniciarBusca] = React.useTransition();
  const [camera, setCamera] = React.useState(false);
  const campo = React.useRef<HTMLInputElement>(null);

  const buscar = (t: string) => {
    const q = t.trim();
    if (!q) return;
    iniciarBusca(async () => {
      const r = await buscarProdutoCartaz(q);
      if (r.erro) {
        setMsg({ tom: "erro", texto: r.erro });
        setAchados([]);
        return;
      }
      if (r.itens.length === 1 && (/^\d+$/.test(q) || r.itens[0].origem === "trier")) {
        adicionar([produtoParaItem(r.itens[0])]);
        setMsg({ tom: "ok", texto: `${r.itens[0].descricao} entrou na lista (${reais(r.itens[0].preco)}${r.itens[0].origem === "trier" ? ", do Trier" : ""}).` });
        setAchados([]);
        setTermo("");
      } else {
        setAchados(r.itens);
        setMsg(r.itens.length ? null : { tom: "aviso", texto: r.aviso ?? "Nada achado na base de preços." });
      }
      campo.current?.focus();
    });
  };
  const lerCamera = (codigo: string): RetornoCamera => {
    setTermo(codigo);
    buscar(codigo);
    return { ok: true, texto: `Lido: ${codigo}` };
  };
  const aMao = () => {
    const q = termo.trim();
    adicionar([itemVazio(novoId(), /^\d+$/.test(q) ? (q.length >= 8 ? { ean: q } : { codigo: q }) : { nome: q.toUpperCase(), tipo: tipoProvavel(q) })]);
    setTermo("");
    setAchados([]);
    setMsg(null);
  };

  const [lendo, iniciarLeitura] = React.useTransition();
  const importar = (arq: File | undefined) => {
    if (!arq) return;
    const fd = new FormData();
    fd.set("planilha", arq);
    iniciarLeitura(async () => {
      const r = await lerPlanilhaCartazes(fd);
      if (r.erro) return setMsg({ tom: "erro", texto: r.erro });
      adicionar(r.itens.map(produtoParaItem));
      setMsg({ tom: r.aviso ? "aviso" : "ok", texto: r.aviso ?? `${r.itens.length} produtos da planilha entraram na lista.` });
    });
  };

  const conferencias = new Map(itens.map((i) => [i.id, conferirCartaz(i, ajustes)]));
  const prontos = itens.filter((i) => !conferencias.get(i.id)!.bloqueios.length);
  const copias = prontos.flatMap((i) => Array.from({ length: i.copias }, (_, k) => ({ item: i, chave: `${i.id}-${k}` })));
  const porFolha = FORMATOS[ajustes.formato].porFolha;
  const folhas: (typeof copias)[] = [];
  for (let i = 0; i < copias.length; i += porFolha) folhas.push(copias.slice(i, i + porFolha));
  const barrados = itens.length - prontos.length;
  const [zoom, setZoom] = React.useState(0.6);
  const hoje = hojeIsoLocal();

  return (
    <div className="min-h-dvh bg-muted/40 print:bg-white">
      <style>{CSS_CARTAZES}</style>
      <header className="nao-imprimir sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b bg-background px-4 py-2.5">
        <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          Portal
        </Link>
        <h1 className="font-heading text-lg">Cartazes e etiquetas</h1>
        <span className="text-xs text-muted-foreground">
          Base de preços: {base.produtos ? `${base.produtos.toLocaleString("pt-BR")} produtos${base.atualizadoEm ? `, de ${dataBr(base.atualizadoEm.slice(0, 10))}` : ""}` : "vazia (o financeiro carrega em Auditoria → Precificação)"}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <SelectNativo aria-label="Tamanho na tela" value={String(zoom)} onChange={(e) => setZoom(Number(e.target.value))} className="w-28">
            {[0.4, 0.6, 0.8, 1].map((z) => (
              <option key={z} value={z}>
                Tela {Math.round(z * 100)}%
              </option>
            ))}
          </SelectNativo>
          <Button type="button" onClick={() => window.print()} disabled={!folhas.length}>
            <Printer data-icon="inline-start" />
            Imprimir {folhas.length ? `${folhas.length} folha${folhas.length > 1 ? "s" : ""}` : ""}
          </Button>
        </div>
      </header>

      <div className="flex flex-col lg:flex-row">
        <aside className="nao-imprimir w-full shrink-0 space-y-4 border-b bg-background p-4 lg:sticky lg:top-[53px] lg:h-[calc(100dvh-53px)] lg:w-[460px] lg:overflow-y-auto lg:border-r lg:border-b-0">
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Formato</h2>
            <div role="radiogroup" aria-label="Formato" className="grid grid-cols-2 gap-2">
              {(Object.keys(FORMATOS) as (keyof typeof FORMATOS)[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={ajustes.formato === f}
                  onClick={() => mudarAjustes({ formato: f })}
                  className={cn("rounded-lg border px-3 py-2 text-left text-sm", ajustes.formato === f ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "bg-card hover:border-primary/40")}
                >
                  <span className="block font-medium">{FORMATOS[f].rotulo}</span>
                  <span className="text-xs text-muted-foreground">{FORMATOS[f].dica}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Chamada</span>
                <Input list="chamadas-fct" value={ajustes.chamada} onChange={(e) => mudarAjustes({ chamada: e.target.value.toUpperCase().slice(0, 40) })} placeholder="sem chamada" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Oferta válida até</span>
                <Input type="date" min={hoje} value={ajustes.validade} onChange={(e) => mudarAjustes({ validade: e.target.value })} />
              </label>
              <label className="col-span-2 grid gap-1 text-sm">
                <span className="font-medium">Condição (opcional)</span>
                <Input list="condicoes-fct" value={ajustes.condicao} onChange={(e) => mudarAjustes({ condicao: e.target.value.slice(0, 60) })} placeholder="ex.: PIX, DÉBITO E DINHEIRO" />
              </label>
              {ajustes.formato === "etiqueta" && (
                <label className="col-span-2 flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={ajustes.mostrarCodigo} onChange={(e) => mudarAjustes({ mostrarCodigo: e.target.checked })} className="accent-primary" />
                  Mostrar código reduzido e EAN na etiqueta
                </label>
              )}
            </div>
            <datalist id="chamadas-fct">
              {CHAMADAS.filter(Boolean).map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <datalist id="condicoes-fct">
              <option value="PIX, DÉBITO E DINHEIRO" />
              <option value="À VISTA" />
            </datalist>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Adicionar produto</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                buscar(termo);
              }}
              className="flex gap-2"
            >
              <Input ref={campo} autoFocus value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="bipe, ou digite código, EAN ou nome" aria-label="Código, EAN ou nome" />
              <Button type="submit" variant="outline" disabled={buscando} aria-label="Buscar">
                <Search />
              </Button>
            </form>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={aMao}>
                <Plus data-icon="inline-start" />
                {termo.trim() ? "Adicionar à mão" : "Cartaz em branco"}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setCamera((c) => !c)}>
                <Camera data-icon="inline-start" />
                {camera ? "Fechar câmera" : "Câmera do celular"}
              </Button>
              <label className={cn("inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-sm hover:bg-muted", lendo && "pointer-events-none opacity-60")}>
                <FileSpreadsheet className="size-4" aria-hidden />
                {lendo ? "Lendo…" : "Planilha"}
                <input type="file" accept=".xlsx,.xls,.csv,.txt" className="sr-only" onChange={(e) => importar(e.target.files?.[0] ?? undefined)} />
              </label>
            </div>
            {camera && <CameraLeitor aoLer={lerCamera} pausado={buscando} />}
            {buscando && <p className="text-xs text-muted-foreground">Buscando{podeTrier && /^\d+$/.test(termo.trim()) ? " (na base e, se não achar, no Trier: pode levar uns segundos)" : ""}…</p>}
            {msg && <p className={cn("rounded-md px-2.5 py-1.5 text-xs", msg.tom === "erro" ? "bg-red-50 text-red-800" : msg.tom === "aviso" ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800")}>{msg.texto}</p>}
            {achados.length > 0 && (
              <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border">
                {achados.map((p) => (
                  <li key={`${p.codigo}-${p.origem}`} className="flex items-center gap-2 px-2.5 py-1.5 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.descricao}</span>
                      <span className="text-xs text-muted-foreground">
                        cód. {p.codigo}
                        {p.ean ? ` · EAN ${p.ean}` : ""} · {reais(p.preco)}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        adicionar([produtoParaItem(p)]);
                        setAchados((a) => a.filter((x) => x !== p));
                      }}
                    >
                      Adicionar
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                Na lista: {itens.length}
                {barrados > 0 && <span className="ml-1.5 font-normal text-red-700">({barrados} não sai{barrados > 1 ? "em" : ""} até corrigir)</span>}
              </h2>
              {itens.length > 0 && (
                <button
                  type="button"
                  className="text-xs text-muted-foreground underline"
                  onClick={() => {
                    if (window.confirm(`Tirar os ${itens.length} produtos da lista?`)) setEstado((e) => ({ ...e, itens: [] }));
                  }}
                >
                  limpar a lista
                </button>
              )}
            </div>
            {itens.length === 0 && <p className="text-sm text-muted-foreground">Bipe um produto, busque pelo nome, importe uma planilha (código, descrição, preço) ou comece um cartaz em branco.</p>}
            {itens.map((i) => (
              <ItemEditor key={i.id} item={i} ajustes={ajustes} conf={conferencias.get(i.id)!} mudar={(p) => mudarItem(i.id, p)} tirar={() => tirarItem(i.id)} />
            ))}
          </section>
          <p className="text-[11px] leading-snug text-muted-foreground">
            Medicamento segue a RDC 96/2008 da ANVISA: com receita, só etiqueta de preço; sem receita, o cartaz leva substância, registro, detentor e a advertência com 35% da maior letra. Na dúvida, a farmacêutica responsável (RT) confere antes de expor. O preço tem que ser o do sistema na loja.
          </p>
        </aside>

        <main className="min-w-0 flex-1 overflow-x-auto">
          {folhas.length === 0 ? (
            <p className="nao-imprimir p-8 text-center text-sm text-muted-foreground">A pré-visualização aparece aqui.</p>
          ) : (
            <div className="folhas" style={{ ["--zoom" as string]: zoom }}>
              {folhas.map((f, n) => (
                <div key={n} className={`folha folha-${ajustes.formato}`}>
                  {f.map(({ item, chave }) => (
                    <div key={chave} className="celula">
                      {ajustes.formato === "etiqueta" ? <Etiqueta item={item} ajustes={ajustes} /> : <Cartaz item={item} ajustes={ajustes} hoje={hoje} />}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function ItemEditor({ item, ajustes, conf, mudar, tirar }: { item: ItemCartaz; ajustes: Ajustes; conf: { bloqueios: string[]; avisos: string[] }; mudar: (p: Partial<ItemCartaz>) => void; tirar: () => void }) {
  const remedio = item.tipo !== "comum";
  const chamadaValor = item.chamada === null ? "__padrao" : item.chamada;
  return (
    <div className={cn("space-y-2 rounded-lg border bg-card p-2.5", conf.bloqueios.length && "border-red-300")}>
      <div className="flex gap-2">
        <Input defaultValue={item.nome} onChange={(e) => mudar({ nome: e.target.value.toUpperCase().slice(0, 120) })} placeholder={remedio ? "nome comercial" : "nome do produto"} aria-label="Nome" className="font-medium uppercase" />
        <Input type="number" min={1} max={50} defaultValue={item.copias} onChange={(e) => mudar({ copias: Math.min(50, Math.max(1, Math.round(Number(e.target.value) || 1))) })} aria-label="Cópias" title="Cópias" className="w-16" />
        <Button type="button" variant="ghost" size="icon-sm" onClick={tirar} aria-label="Tirar da lista" className="text-red-700">
          <Trash2 />
        </Button>
      </div>
      <div className="grid grid-cols-[1fr_6rem_6rem] gap-2">
        <Input defaultValue={item.complemento} onChange={(e) => mudar({ complemento: e.target.value.slice(0, 80) })} placeholder={remedio ? "apresentação: 500 mg, 20 comprimidos" : "complemento (ex.: 400 ml)"} aria-label="Apresentação ou complemento" />
        <Input inputMode="decimal" defaultValue={item.preco === null ? "" : item.preco.toFixed(2).replace(".", ",")} onChange={(e) => mudar({ preco: lerPreco(e.target.value) })} placeholder="POR R$" aria-label="Preço (por)" />
        <Input inputMode="decimal" defaultValue={item.precoDe === null ? "" : item.precoDe.toFixed(2).replace(".", ",")} onChange={(e) => mudar({ precoDe: lerPreco(e.target.value) })} placeholder="DE R$" aria-label="Preço de (riscado)" disabled={item.tipo === "receita"} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <SelectNativo value={item.tipo} onChange={(e) => ehTipo(e.target.value) && mudar({ tipo: e.target.value })} aria-label="Tipo de produto" title={TIPOS[item.tipo].dica}>
          {(Object.keys(TIPOS) as (keyof typeof TIPOS)[]).map((t) => (
            <option key={t} value={t}>
              {TIPOS[t].rotulo}
            </option>
          ))}
        </SelectNativo>
        <SelectNativo value={chamadaValor} onChange={(e) => mudar({ chamada: e.target.value === "__padrao" ? null : e.target.value })} aria-label="Chamada deste cartaz" disabled={item.tipo === "receita"}>
          <option value="__padrao">Chamada: {ajustes.chamada || "nenhuma"}</option>
          <option value="">Sem chamada</option>
          {[...new Set([...CHAMADAS.filter(Boolean), ...(item.chamada ? [item.chamada] : [])])].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </SelectNativo>
      </div>
      {remedio && (
        <div className="grid grid-cols-3 gap-2">
          <Input defaultValue={item.substancia} onChange={(e) => mudar({ substancia: e.target.value.toUpperCase().slice(0, 120) })} placeholder="substância (DCB)" aria-label="Substância ativa" />
          <Input defaultValue={item.registro} onChange={(e) => mudar({ registro: e.target.value.slice(0, 30) })} placeholder="registro MS nº" aria-label="Número de registro na ANVISA" />
          <Input defaultValue={item.detentor} onChange={(e) => mudar({ detentor: e.target.value.toUpperCase().slice(0, 80) })} placeholder="laboratório (detentor)" aria-label="Detentor do registro" />
        </div>
      )}
      {item.tipo === "mip" && ajustes.formato !== "etiqueta" && (
        <textarea
          defaultValue={item.advertencia ?? ""}
          onChange={(e) => mudar({ advertencia: e.target.value.trim() ? e.target.value.toUpperCase().slice(0, 300) : null })}
          placeholder={`Advertência (padrão): ${advertenciaMip(item.nome)}`}
          aria-label="Advertência"
          rows={2}
          className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-xs uppercase"
        />
      )}
      {(item.codigo || item.ean) && (
        <p className="text-[11px] text-muted-foreground">
          {item.codigo && `cód. ${item.codigo}`}
          {item.codigo && item.ean && " · "}
          {item.ean && `EAN ${item.ean}`}
        </p>
      )}
      {conf.bloqueios.map((b) => (
        <p key={b} className="rounded bg-red-50 px-2 py-1 text-xs font-medium text-red-800">
          {b}
        </p>
      ))}
      {conf.avisos.map((a) => (
        <p key={a} className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">
          {a}
        </p>
      ))}
    </div>
  );
}
