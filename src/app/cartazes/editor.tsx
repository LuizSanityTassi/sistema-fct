"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Camera, FileSpreadsheet, Plus, Printer, Search, Trash2 } from "lucide-react";
import { CameraLeitor, type RetornoCamera } from "@/app/(app)/auditoria/estoque/contagem/[id]/camera";
import { SelectNativo } from "@/components/form/campo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { campoDaEntrada, escreverReferencia, LIMITE_NO_FORMULARIO } from "@/lib/arquivos/entrada";
import { enviarParaEntrada } from "@/lib/arquivos/enviar";
import { aceitos, erroDoArquivo } from "@/lib/arquivos/regras";
import {
  CHAMADAS,
  conferirCartaz,
  dataBr,
  ehFormato,
  ehModelo,
  ehTema,
  ehTipo,
  FORMATOS,
  MODELOS,
  PLANILHA_CARTAZES,
  ROTULO_CLIENTE,
  TEMAS,
  hojeIsoLocal,
  itemVazio,
  lerPreco,
  reais,
  tipoProvavel,
  TIPOS,
  type Ajustes,
  type ItemCartaz,
  type Modelo,
  advertenciaMip,
} from "@/lib/cartazes/regras";
import { cn } from "cn";
import { buscarProdutoCartaz, listarLaboratoriosCartaz, lerPlanilhaCartazes, produtosDoLaboratorioCartaz, type ProdutoAchado } from "./actions";
import { Cartaz, CSS_CARTAZES, Etiqueta } from "./pecas";

const CHAVE = "fct-cartazes-v1";
type Estado = { itens: ItemCartaz[]; ajustes: Ajustes };
const AJUSTES_PADRAO: Ajustes = { formato: "a4", chamada: "OFERTA", condicao: "", validade: "", mostrarCodigo: true, modelo: "padrao", tema: "vermelho", rotuloCliente: ROTULO_CLIENTE, atacadoQtd: 3, segundaPct: 50, parcelas: 3 };
/** Número inteiro de um campo (vazio = null), dentro dos limites. */
const lerInteiro = (v: string, min: number, max: number) => {
  const n = Math.round(Number(v.replace(",", ".")));
  return v.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};
const textoPreco = (v: number | null) => (v === null ? "" : v.toFixed(2).replace(".", ","));
const novoId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

/** O que ficou salvo neste navegador (a lista some só quando a pessoa limpa). */
function lerSalvo(): Estado {
  try {
    const j = JSON.parse(localStorage.getItem(CHAVE) ?? "null") as Partial<Estado> | null;
    if (!j || typeof j !== "object") return { itens: [], ajustes: AJUSTES_PADRAO };
    const a = { ...AJUSTES_PADRAO, ...(j.ajustes ?? {}) };
    if (!ehFormato(a.formato)) a.formato = "a4";
    if (!ehModelo(a.modelo)) a.modelo = "padrao";
    if (!ehTema(a.tema)) a.tema = "vermelho";
    const itens = (Array.isArray(j.itens) ? j.itens : []).slice(0, 500).map((i) => {
      const it = itemVazio(typeof i?.id === "string" ? i.id : novoId(), i ?? {});
      if (!ehTipo(it.tipo)) it.tipo = "receita";
      if (it.modelo !== null && !ehModelo(it.modelo)) it.modelo = null;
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

  // por laboratório: escolhe o laboratório e entram todos os produtos dele na base de preços (até 200)
  const [laboratorios, setLaboratorios] = React.useState<{ nome: string; produtos: number }[]>([]);
  const [labEscolhido, setLabEscolhido] = React.useState("");
  const [buscandoLab, iniciarLab] = React.useTransition();
  React.useEffect(() => {
    listarLaboratoriosCartaz().then((r) => {
      if (r.erro) return setMsg({ tom: "erro", texto: r.erro });
      setLaboratorios(r.laboratorios);
    });
  }, []);
  const adicionarLaboratorio = () => {
    if (!labEscolhido) return;
    iniciarLab(async () => {
      const r = await produtosDoLaboratorioCartaz(labEscolhido);
      if (r.erro) return setMsg({ tom: "erro", texto: r.erro });
      adicionar(r.itens.map(produtoParaItem));
      setMsg({ tom: r.aviso ? "aviso" : "ok", texto: r.aviso ?? `${r.itens.length} produtos de ${labEscolhido} entraram na lista.` });
    });
  };

  // vários códigos de uma vez: um por um pela mesma busca (base de preços, e o Trier para quem pode)
  const [codigosTexto, setCodigosTexto] = React.useState("");
  const [progressoCodigos, setProgressoCodigos] = React.useState<{ feitos: number; total: number } | null>(null);
  const colarCodigos = async () => {
    const cods = [...new Set(codigosTexto.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
    if (!cods.length) return;
    const entraram: ItemCartaz[] = [];
    const naoAchados: string[] = [];
    for (const [i, c] of cods.entries()) {
      setProgressoCodigos({ feitos: i, total: cods.length });
      const r = await buscarProdutoCartaz(c);
      if (r.itens.length) entraram.push(produtoParaItem(r.itens[0]));
      else naoAchados.push(c);
    }
    setProgressoCodigos(null);
    if (entraram.length) adicionar(entraram);
    setCodigosTexto(naoAchados.join(" "));
    setMsg(
      naoAchados.length
        ? { tom: "aviso", texto: `${entraram.length} entraram na lista. Não achei: ${naoAchados.join(", ")}.` }
        : { tom: "ok", texto: `${entraram.length} produtos entraram na lista.` },
    );
  };

  const [lendo, iniciarLeitura] = React.useTransition();
  const importar = (arq: File | undefined) => {
    if (!arq) return;
    const motivo = erroDoArquivo(arq, PLANILHA_CARTAZES);
    if (motivo) return setMsg({ tom: "erro", texto: motivo });
    iniciarLeitura(async () => {
      // vai direto para a área de chegada (a Vercel recusa pedido acima de 4,5 MB); sem ela, vai junto, até onde cabe
      const fd = new FormData();
      const envio = await enviarParaEntrada(arq);
      if ("caminho" in envio) fd.set(campoDaEntrada("planilha"), escreverReferencia({ caminho: envio.caminho, nome: arq.name }));
      else if ("erro" in envio) return setMsg({ tom: "erro", texto: `${envio.erro} Escolha a planilha de novo.` });
      else if (arq.size <= LIMITE_NO_FORMULARIO) fd.set("planilha", arq);
      else return setMsg({ tom: "erro", texto: "Agora só consigo ler planilha de até 4 MB. Diminua o arquivo ou tente mais tarde." });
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
            <h2 className="pt-1 text-sm font-semibold">Modelo da oferta</h2>
            <div role="radiogroup" aria-label="Modelo da oferta" className="grid grid-cols-2 gap-2">
              {(Object.keys(MODELOS) as Modelo[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={ajustes.modelo === m}
                  onClick={() => mudarAjustes({ modelo: m })}
                  className={cn("rounded-lg border px-3 py-2 text-left text-sm", ajustes.modelo === m ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "bg-card hover:border-primary/40")}
                >
                  <span className="block font-medium">{MODELOS[m].rotulo}</span>
                  <span className="text-xs text-muted-foreground">{MODELOS[m].dica}</span>
                </button>
              ))}
            </div>
            {(ajustes.modelo === "atacado" || itens.some((i) => i.modelo === "atacado")) && (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Leve mais: a partir de quantas unidades (padrão)</span>
                <Input inputMode="numeric" defaultValue={ajustes.atacadoQtd ?? ""} onChange={(e) => mudarAjustes({ atacadoQtd: lerInteiro(e.target.value, 2, 99) })} placeholder="ex.: 3" />
              </label>
            )}
            {(ajustes.modelo === "segunda" || itens.some((i) => i.modelo === "segunda")) && (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">2ª unidade: % de desconto (padrão)</span>
                <Input inputMode="numeric" defaultValue={ajustes.segundaPct ?? ""} onChange={(e) => mudarAjustes({ segundaPct: lerInteiro(e.target.value, 1, 100) })} placeholder="ex.: 50" />
              </label>
            )}
            {(ajustes.modelo === "parcelado" || itens.some((i) => i.modelo === "parcelado")) && (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Parcelado: em quantas vezes sem juros (padrão)</span>
                <Input inputMode="numeric" defaultValue={ajustes.parcelas ?? ""} onChange={(e) => mudarAjustes({ parcelas: lerInteiro(e.target.value, 2, 24) })} placeholder="ex.: 3" />
              </label>
            )}
            {(ajustes.modelo === "cliente" || itens.some((i) => i.modelo === "cliente")) && (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Nome do preço de cliente</span>
                <Input value={ajustes.rotuloCliente} onChange={(e) => mudarAjustes({ rotuloCliente: e.target.value.toUpperCase().slice(0, 30) })} placeholder={ROTULO_CLIENTE} />
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-sm font-semibold">Cor</span>
              {(Object.keys(TEMAS) as (keyof typeof TEMAS)[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={ajustes.tema === t}
                  title={TEMAS[t].dica}
                  onClick={() => mudarAjustes({ tema: t })}
                  className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs", ajustes.tema === t ? "border-primary ring-2 ring-primary/20" : "bg-card")}
                >
                  <span className={cn("size-3.5 rounded-full border", t === "vermelho" ? "bg-[#E30613]" : t === "amarelo" ? "bg-[#F5C518]" : "bg-[#161213]")} aria-hidden />
                  {TEMAS[t].rotulo}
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
                  Mostrar código reduzido e EAN (com código de barras) na etiqueta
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
            <h2 className="text-sm font-semibold">Por laboratório</h2>
            <div className="flex gap-2">
              <select
                value={labEscolhido}
                onChange={(e) => setLabEscolhido(e.target.value)}
                aria-label="Laboratório"
                className="h-8 min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm"
              >
                <option value="">{laboratorios.length ? "Escolha o laboratório" : "Carregando laboratórios…"}</option>
                {laboratorios.map((l) => (
                  <option key={l.nome} value={l.nome}>
                    {l.nome} ({l.produtos})
                  </option>
                ))}
              </select>
              <Button type="button" variant="outline" size="sm" disabled={!labEscolhido || buscandoLab} onClick={adicionarLaboratorio}>
                {buscandoLab ? "Buscando…" : "Adicionar todos"}
              </Button>
            </div>
            {laboratorios.length === 0 && <p className="text-xs text-muted-foreground">Nenhum laboratório na base: os laboratórios aparecem quando o produto da base de preços tem o EAN no Click.</p>}
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Vários códigos de uma vez</h2>
            <textarea
              value={codigosTexto}
              onChange={(e) => setCodigosTexto(e.target.value)}
              placeholder="cole os códigos separados por espaço, vírgula ou linha"
              aria-label="Códigos"
              rows={3}
              className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm"
            />
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" disabled={!codigosTexto.trim() || progressoCodigos !== null} onClick={colarCodigos}>
                {progressoCodigos ? `Buscando ${progressoCodigos.feitos + 1} de ${progressoCodigos.total}…` : "Adicionar códigos"}
              </Button>
              <span className="text-xs text-muted-foreground">os que não forem achados ficam no campo</span>
            </div>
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
                <input
                  type="file"
                  accept={aceitos(PLANILHA_CARTAZES)}
                  className="sr-only"
                  onChange={(e) => {
                    importar(e.target.files?.[0]);
                    e.target.value = ""; // escolher a mesma planilha de novo (já corrigida) também conta
                  }}
                />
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
  const modelo: Modelo = item.modelo ?? ajustes.modelo;
  const usaDe = modelo === "padrao" || modelo === "desconto";
  return (
    <div className={cn("space-y-2 rounded-lg border bg-card p-2.5", conf.bloqueios.length && "border-red-300")}>
      <div className="flex gap-2">
        <Input defaultValue={item.nome} onChange={(e) => mudar({ nome: e.target.value.toUpperCase().slice(0, 120) })} placeholder={remedio ? "nome comercial" : "nome do produto"} aria-label="Nome" className="font-medium uppercase" />
        <Input type="number" min={1} max={50} defaultValue={item.copias} onChange={(e) => mudar({ copias: Math.min(50, Math.max(1, Math.round(Number(e.target.value) || 1))) })} aria-label="Cópias" title="Cópias" className="w-16" />
        <Button type="button" variant="ghost" size="icon-sm" onClick={tirar} aria-label="Tirar da lista" className="text-red-700">
          <Trash2 />
        </Button>
      </div>
      <div className={cn("grid gap-2", usaDe ? "grid-cols-[1fr_6rem_6rem]" : "grid-cols-[1fr_6rem]")}>
        <Input defaultValue={item.complemento} onChange={(e) => mudar({ complemento: e.target.value.slice(0, 80) })} placeholder={remedio ? "apresentação: 500 mg, 20 comprimidos" : "complemento (ex.: 400 ml)"} aria-label="Apresentação ou complemento" />
        <Input inputMode="decimal" defaultValue={textoPreco(item.preco)} onChange={(e) => mudar({ preco: lerPreco(e.target.value) })} placeholder={modelo === "cliente" ? "REGULAR R$" : modelo === "atacado" || modelo === "segunda" ? "UNIDADE R$" : modelo === "parcelado" ? "À VISTA R$" : "POR R$"} aria-label="Preço (por)" />
        {usaDe && <Input inputMode="decimal" defaultValue={textoPreco(item.precoDe)} onChange={(e) => mudar({ precoDe: lerPreco(e.target.value) })} placeholder="DE R$" aria-label="Preço de (riscado)" disabled={item.tipo === "receita"} />}
      </div>
      {item.tipo !== "receita" && modelo === "atacado" && (
        <div className="grid grid-cols-2 gap-2">
          <Input inputMode="numeric" defaultValue={item.atacadoQtd ?? ""} onChange={(e) => mudar({ atacadoQtd: lerInteiro(e.target.value, 2, 99) })} placeholder={`a partir de ${ajustes.atacadoQtd ?? "N"} un.`} aria-label="A partir de quantas unidades" />
          <Input inputMode="decimal" defaultValue={textoPreco(item.atacadoPreco)} onChange={(e) => mudar({ atacadoPreco: lerPreco(e.target.value) })} placeholder="R$ cada (leve mais)" aria-label="Preço de cada a partir da quantidade" />
        </div>
      )}
      {item.tipo !== "receita" && modelo === "cliente" && (
        <Input inputMode="decimal" defaultValue={textoPreco(item.clientePreco)} onChange={(e) => mudar({ clientePreco: lerPreco(e.target.value) })} placeholder={`R$ ${(ajustes.rotuloCliente || ROTULO_CLIENTE).toLowerCase()}`} aria-label="Preço do cliente" />
      )}
      {item.tipo !== "receita" && modelo === "segunda" && (
        <Input inputMode="numeric" defaultValue={item.segundaPct ?? ""} onChange={(e) => mudar({ segundaPct: lerInteiro(e.target.value, 1, 100) })} placeholder={`% na 2ª unidade (padrão ${ajustes.segundaPct ?? "—"}%)`} aria-label="% de desconto na 2ª unidade" />
      )}
      {item.tipo !== "receita" && modelo === "parcelado" && (
        <Input inputMode="numeric" defaultValue={item.parcelas ?? ""} onChange={(e) => mudar({ parcelas: lerInteiro(e.target.value, 2, 24) })} placeholder={`vezes sem juros (padrão ${ajustes.parcelas ?? "—"}x)`} aria-label="Parcelas sem juros" />
      )}
      <div className="grid grid-cols-3 gap-2">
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
        <SelectNativo value={item.modelo ?? "__padrao"} onChange={(e) => mudar({ modelo: e.target.value === "__padrao" ? null : ehModelo(e.target.value) ? e.target.value : null })} aria-label="Modelo deste cartaz" disabled={item.tipo === "receita"}>
          <option value="__padrao">Modelo: {MODELOS[ajustes.modelo].rotulo}</option>
          {(Object.keys(MODELOS) as Modelo[]).map((m) => (
            <option key={m} value={m}>
              {MODELOS[m].rotulo}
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
