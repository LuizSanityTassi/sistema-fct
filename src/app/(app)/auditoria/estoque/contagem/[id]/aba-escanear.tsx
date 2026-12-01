"use client";

import { useState } from "react";
import { Lock, PackageOpen, RefreshCw, Search, Undo2 } from "lucide-react";
import { Painel } from "@/components/layout/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectNativo } from "@/components/form/campo";
import { acaoDe, auditado, comSinal, contagemFinal, fmt, horaCompleta, LIMITE_CONFIRMAR, ROTULO_ACAO, resumo, valorAtivo, type Evento, type Produto } from "@/lib/estoque/motor";
import { cn } from "@/lib/utils";
import { CameraLeitor, type RetornoCamera } from "./camera";
import type { ContagemLoja, Leitura } from "./loja";
import { bipe, Confirmar, Kpi, Progresso } from "./ui";

type Retorno =
  | { tipo: "idle" }
  | { tipo: "ok"; p: Produto; qtd: number }
  | { tipo: "naocad"; code: string }
  | { tipo: "aviso"; titulo: string; texto: string; desc?: string };

export function AbaEscanear({ loja, mostrarEstoque, relogio, agora: agoraLocal, abrirProduto, abrirNaoCadastrado }: { loja: ContagemLoja; mostrarEstoque: boolean; relogio: string; agora: number; abrirProduto: (i: number) => void; abrirNaoCadastrado: (c: string) => void }) {
  const base = loja.base!;
  const S = loja.S;
  const meta = loja.meta!;
  const s = resumo(base, S);
  const [retorno, setRetorno] = useState<Retorno>({ tipo: "idle" });
  const [manual, setManual] = useState("");
  const [busca, setBusca] = useState("");
  const [setorPend, setSetorPend] = useState("");
  const [confirmar, setConfirmar] = useState<Extract<Leitura, { tipo: "confirmar" }> | null>(null);
  const [caixaEditando, setCaixaEditando] = useState(String(Math.max(loja.caixa, 12)));
  const [confirmarCaixa, setConfirmarCaixa] = useState<number | null>(null);

  const agora = loja.agoraServidor || agoraLocal;
  const conectados = loja.equipe.filter((d) => agora - d.visto < 20000).length;
  const fin = loja.travada;
  const recontagem = S.fase === "recontagem" && !fin;

  /** Retorno da leitura na tela (e o que mostrar sobre a câmera). */
  function tratar(r: Leitura | null): RetornoCamera {
    if (!r) return null;
    switch (r.tipo) {
      case "achou":
        bipe(true);
        setRetorno({ tipo: "ok", p: r.p, qtd: r.ev.d ?? 0 });
        return { ok: true, texto: `✔ ${r.p.desc} · total: ${fmt(valorAtivo(loja.S, r.p))}` };
      case "naocad":
        bipe(false);
        setRetorno({ tipo: "naocad", code: r.code });
        return { ok: false, texto: `✖ Não cadastrado: ${r.code}` };
      case "fora":
        bipe(false);
        setRetorno({ tipo: "aviso", titulo: "FORA DA RECONTAGEM", desc: r.p.desc, texto: "Este produto não está na lista de recontagem. A leitura NÃO foi contada." });
        return { ok: false, texto: `⚠ ${r.p.desc} não está na recontagem` };
      case "travada":
        bipe(false);
        setRetorno({ tipo: "aviso", titulo: "AUDITORIA FINALIZADA", texto: "Quem audita a loja precisa reabrir a auditoria para voltar a contar." });
        return { ok: false, texto: "Auditoria finalizada" };
      case "confirmar":
        bipe(false, true);
        setConfirmar(r);
        return null;
    }
  }

  function lancarManual() {
    const v = manual.trim();
    setManual("");
    if (v) tratar(loja.registrar(v, "manual"));
  }

  function desfazer() {
    const e = loja.desfazerUltima();
    if (!e) {
      setRetorno({ tipo: "aviso", titulo: "NADA PARA DESFAZER", texto: "Nenhuma leitura sua para desfazer." });
      return;
    }
    setRetorno({ tipo: "aviso", titulo: "LEITURA DESFEITA", desc: e.name || e.code, texto: `${comSinal(-(e.d ?? 0))} unidade(s). O registro continua no histórico.` });
  }

  function definirCaixa(n: number) {
    if (n > LIMITE_CONFIRMAR) setConfirmarCaixa(n);
    else loja.definirCaixa(n);
  }

  // últimas leituras, setores e o que falta contar
  const ultimas: Evento[] = [];
  for (let i = S.log.length - 1; i >= 0 && ultimas.length < 40; i--) {
    const e = S.log[i];
    if (e.type === "q" || e.type === "undo") ultimas.push(e);
  }
  const setores = meta.temSetor
    ? [
        ...base.produtos
          .reduce((g, p) => {
            const k = p.setor || "(sem setor)";
            const o = g.get(k) ?? { t: 0, a: 0 };
            o.t++;
            if (auditado(S, p)) o.a++;
            return g.set(k, o);
          }, new Map<string, { t: number; a: number }>())
          .entries(),
      ].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"))
    : [];
  const pendentes = recontagem
    ? S.recList.map((id) => base.porId(id)).filter((p): p is Produto => !!p && !(S.recount[p.id]?.active > 0))
    : base.produtos.filter((p) => !auditado(S, p) && (!setorPend || (p.setor || "(sem setor)") === setorPend));
  const achados = base.pesquisar(busca, 20);

  return (
    <div className="grid gap-4">
      <section className="rounded-xl border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <b>{meta.filial}</b>
          <span className="text-muted-foreground">
            {relogio}
            {S.inicio ? ` · começou às ${new Date(S.inicio).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}
          </span>
          <span className="text-muted-foreground">
            {Math.max(conectados, 1)} conectado(s) · código <b className="font-mono">{meta.codigo}</b>
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
          <Kpi valor={fmt(s.base)} rotulo="produtos na base" />
          <Kpi valor={fmt(s.auditados)} rotulo="produtos contados" tom="info" />
          <Kpi valor={fmt(s.unidades)} rotulo="unidades contadas" />
          <Kpi valor={fmt(s.naoAud)} rotulo="ainda não contados" />
          {s.naoCad > 0 && <Kpi valor={fmt(s.naoCad)} rotulo="códigos não cadastrados" tom="perigo" />}
        </div>
        <div className="mt-3">
          <Progresso pct={s.pct} />
        </div>
      </section>

      {fin ? (
        <p className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-900">
          <Lock className="size-4" aria-hidden /> Auditoria {meta.situacao === "cancelada" ? "cancelada" : "finalizada"}: somente leitura.
        </p>
      ) : recontagem ? (
        <p className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium text-sky-900">
          <RefreshCw className="size-4" aria-hidden /> RECONTAGEM: {fmt(S.recList.length)} produto(s), faltam {fmt(pendentes.length)}. Só os produtos da lista são contados.
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <section className="rounded-xl border bg-card p-4">
            {loja.caixa > 1 && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
                <span>
                  <PackageOpen className="mr-1 inline size-4" aria-hidden /> MODO CAIXA: {loja.caixa} UNIDADES POR BIPE
                </span>
                <Button type="button" size="sm" variant="outline" onClick={() => loja.definirCaixa(1)}>
                  Voltar para 1 unidade
                </Button>
              </div>
            )}
            <CameraLeitor aoLer={(c) => tratar(loja.registrar(c, "camera"))} desabilitado={fin} pausado={!!confirmar} />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={desfazer} disabled={fin}>
                <Undo2 data-icon="inline-start" />
                Desfazer minha última leitura
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
              <b className="text-xs">Modo de leitura:</b>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={loja.caixa <= 1} onChange={() => loja.definirCaixa(1)} className="accent-fct-tinta" /> 1 unidade por leitura
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={loja.caixa > 1} onChange={() => definirCaixa(Number(caixaEditando) || 12)} className="accent-fct-tinta" /> Caixa com
                <Input
                  type="number"
                  min={2}
                  value={caixaEditando}
                  onChange={(e) => setCaixaEditando(e.target.value)}
                  onBlur={() => loja.caixa > 1 && definirCaixa(Number(caixaEditando) || 1)}
                  className="h-7 w-16"
                />
                unidades
              </label>
            </div>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-muted-foreground">Código não lê? Digitar</summary>
              <div className="mt-2 flex gap-2">
                <Input
                  value={manual}
                  onChange={(e) => setManual(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      lancarManual();
                    }
                  }}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Código de barras ou código interno"
                  disabled={fin}
                />
                <Button type="button" onClick={lancarManual} disabled={fin}>
                  OK
                </Button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                <code>12*7891234567890</code> lança 12 unidades (acima de {LIMITE_CONFIRMAR} pede confirmação).
              </p>
            </details>
            <RetornoLeitura r={retorno} loja={loja} mostrarEstoque={mostrarEstoque} abrirProduto={abrirProduto} />
          </section>

          <Painel titulo="Pesquisar produto" icone={Search}>
            <div className="border-t p-4">
              <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Descrição, código de barras ou código da Trier" autoComplete="off" />
              {busca.trim().length >= 2 && (
                <ul className="mt-2 max-h-80 divide-y overflow-y-auto rounded-lg border">
                  {achados.length ? (
                    achados.map((i) => {
                      const p = base.produtos[i];
                      return (
                        <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{p.desc || "(sem descrição)"}</span>
                            <span className="text-xs text-muted-foreground">
                              {p.barcodes[0] || "—"}
                              {p.code ? ` · interno ${p.code}` : ""} · {auditado(S, p) ? `contado: ${fmt(valorAtivo(S, p))}` : "não contado"}
                            </span>
                          </span>
                          <Button type="button" size="sm" disabled={fin} onClick={() => tratar(loja.somar(p, loja.caixa, "manual", "", true))}>
                            +{loja.caixa}
                          </Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => abrirProduto(i)}>
                            Abrir
                          </Button>
                        </li>
                      );
                    })
                  ) : (
                    <li className="px-3 py-2 text-sm text-muted-foreground">Nenhum produto encontrado.</li>
                  )}
                </ul>
              )}
            </div>
          </Painel>
        </div>

        <div className="grid content-start gap-4">
          <Painel titulo="Últimas leituras da equipe">
            <ul className="max-h-96 divide-y overflow-y-auto border-t">
              {ultimas.length ? (
                ultimas.map((e) => {
                  const k = acaoDe(e);
                  return (
                    <li key={e.uid}>
                      <button
                        type="button"
                        className={cn("flex w-full items-start gap-3 px-4 py-2 text-left text-sm hover:bg-muted/50", e.desfeito && "text-muted-foreground line-through")}
                        onClick={() => {
                          const i = e.pid ? base.indice(e.pid) : -1;
                          if (i >= 0) abrirProduto(i);
                          else if (e.code && S.unknown[e.code] != null) abrirNaoCadastrado(e.code);
                        }}
                      >
                        <span className={cn("mt-0.5 w-14 shrink-0 rounded-full border px-1.5 text-center text-xs font-semibold tabular-nums", k === "naocad" ? "border-red-200 bg-red-50 text-red-800" : k === "desfeito" || k === "correcao" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>
                          {k === "correcao" || k === "zero" ? "=" + fmt(e.depois) : comSinal(e.d)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{e.name || (k === "naocad" ? "Não cadastrado " + e.code : e.code)}</span>
                          <span className="text-xs text-muted-foreground">
                            {e.user} · {horaCompleta(e.t)} · {ROTULO_ACAO[k]}
                            {e.rec ? " (recontagem)" : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })
              ) : (
                <li className="px-4 py-3 text-sm text-muted-foreground">Nenhuma leitura ainda.</li>
              )}
            </ul>
          </Painel>

          {setores.length > 0 && !recontagem && (
            <Painel titulo="Setores">
              <ul className="divide-y border-t">
                {setores.map(([k, o]) => {
                  const pct = (o.a / o.t) * 100;
                  return (
                    <li key={k}>
                      <button type="button" className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-muted/50" onClick={() => setSetorPend(k)}>
                        <span className="min-w-0 flex-1 truncate">{k}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {fmt(o.a)}/{fmt(o.t)}
                        </span>
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full bg-primary" style={{ width: `${pct}%` }} />
                        </span>
                        <b className="w-10 text-right text-xs tabular-nums">{Math.floor(pct)}%</b>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Painel>
          )}

          <Painel
            titulo={recontagem ? `Falta recontar (${fmt(pendentes.length)})` : `Ainda não contados (${fmt(pendentes.length)})`}
            acao={
              setores.length > 0 && !recontagem ? (
                <SelectNativo value={setorPend} onChange={(e) => setSetorPend(e.target.value)} className="h-8 text-xs">
                  <option value="">Todos os setores</option>
                  {setores.map(([k]) => (
                    <option key={k}>{k}</option>
                  ))}
                </SelectNativo>
              ) : undefined
            }
          >
            <ul className="max-h-96 divide-y overflow-y-auto border-t">
              {pendentes.slice(0, 60).map((p) => (
                <li key={p.id}>
                  <button type="button" className="w-full px-4 py-2 text-left text-sm hover:bg-muted/50" onClick={() => abrirProduto(base.indice(p.id))}>
                    <span className="block truncate">{p.desc || "(sem descrição)"}</span>
                    <span className="text-xs text-muted-foreground">
                      {p.barcodes[0] || ""}
                      {p.code ? ` · ${p.code}` : ""}
                      {p.setor ? ` · ${p.setor}` : ""}
                    </span>
                  </button>
                </li>
              ))}
              {pendentes.length > 60 && <li className="px-4 py-2 text-xs text-muted-foreground">… e mais {fmt(pendentes.length - 60)}.</li>}
              {!pendentes.length && <li className="px-4 py-3 text-sm text-muted-foreground">{recontagem ? "Recontagem completa! Quem audita encerra em Resultado." : "Tudo contado."}</li>}
            </ul>
          </Painel>
        </div>
      </div>

      <Confirmar
        aberto={!!confirmar}
        titulo="Confirmar quantidade"
        rotulo={`Confirmar ${fmt(Math.abs(confirmar?.qtd ?? 0))}`}
        aoFechar={() => setConfirmar(null)}
        aoConfirmar={() => {
          const c = confirmar;
          setConfirmar(null);
          if (c) tratar(c.seguir());
        }}
      >
        <b className="block text-foreground">{confirmar?.desc}</b>
        Quantidade a {(confirmar?.qtd ?? 0) < 0 ? "remover" : "adicionar"}: <b className="text-2xl text-foreground">{fmt(Math.abs(confirmar?.qtd ?? 0))}</b>
      </Confirmar>
      <Confirmar
        aberto={confirmarCaixa != null}
        titulo={`Modo caixa com ${confirmarCaixa} unidades`}
        rotulo={`Confirmar ${confirmarCaixa} por bipe`}
        aoFechar={() => setConfirmarCaixa(null)}
        aoConfirmar={() => {
          loja.definirCaixa(confirmarCaixa ?? 1);
          setConfirmarCaixa(null);
        }}
      >
        Cada bipe vai somar <b className="text-foreground">{confirmarCaixa} unidades</b>. Confirma?
      </Confirmar>
    </div>
  );
}

function RetornoLeitura({ r, loja, mostrarEstoque, abrirProduto }: { r: Retorno; loja: ContagemLoja; mostrarEstoque: boolean; abrirProduto: (i: number) => void }) {
  const S = loja.S;
  if (r.tipo === "idle")
    return (
      <div className="mt-3 rounded-xl border-2 border-dashed p-4 text-center">
        <p className="font-semibold">Pronto para ler</p>
        <p className="text-sm text-muted-foreground">Ligue a câmera ou digite o código.</p>
      </div>
    );
  if (r.tipo === "ok") {
    const p = r.p;
    const emRec = S.fase === "recontagem";
    const d = p.expected != null ? contagemFinal(S, p) - p.expected : null;
    return (
      <div className="mt-3 rounded-xl border-2 border-emerald-400 bg-emerald-50 p-4 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100">
        <p className="text-xs font-bold tracking-wide text-emerald-700 dark:text-emerald-300">ENCONTRADO{emRec ? " · RECONTAGEM" : ""}</p>
        <p className="text-lg font-semibold">{p.desc || "(sem descrição)"}</p>
        <p className="text-xs opacity-80">
          Código: {p.barcodes[0] || "—"}
          {p.code ? ` · interno ${p.code}` : ""}
        </p>
        <p className="mt-1 text-3xl font-bold tabular-nums">
          {comSinal(r.qtd)} unidade{Math.abs(r.qtd) === 1 ? "" : "s"}
        </p>
        <p className="font-semibold">
          TOTAL {emRec ? "RECONTADO" : "CONTADO"}: {fmt(valorAtivo(S, p))}
        </p>
        {mostrarEstoque && d != null && (
          <p className="mt-1 text-sm">
            Sistema: <b>{fmt(p.expected)}</b> · Diferença: <b>{comSinal(d)}</b> {d === 0 ? "(OK)" : d < 0 ? "(falta)" : "(sobra)"}
          </p>
        )}
        <button type="button" className="mt-1 text-sm font-medium underline" onClick={() => abrirProduto(loja.base!.indice(p.id))}>
          Corrigir este produto
        </button>
      </div>
    );
  }
  if (r.tipo === "naocad")
    return (
      <div className="mt-3 rounded-xl border-2 border-red-400 bg-red-50 p-4 text-red-950 dark:bg-red-950/30 dark:text-red-100">
        <p className="text-xs font-bold tracking-wide text-red-700 dark:text-red-300">PRODUTO NÃO ENCONTRADO</p>
        <p className="font-mono text-lg font-semibold">{r.code}</p>
        <p className="text-sm">
          Não está na base importada. Registrado como <b>não cadastrado</b> ({fmt(S.unknown[r.code] || 0)} un.). Separe o produto para conferência.
        </p>
      </div>
    );
  return (
    <div className="mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
      <p className="text-xs font-bold tracking-wide text-amber-700 dark:text-amber-300">{r.titulo}</p>
      {r.desc && <p className="font-semibold">{r.desc}</p>}
      <p className="text-sm">{r.texto}</p>
    </div>
  );
}
