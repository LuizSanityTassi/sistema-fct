"use client";

import { useState } from "react";
import Link from "next/link";
import { FileDown, FileText, Lock, LockOpen, RefreshCw } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { Status } from "@/components/layout/status";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { comSinal, dataHora, duracao, fmt, linhasResultado, resumo, type FiltroResultado, type OrdemResultado } from "@/lib/estoque/motor";
import { cn } from "@/lib/utils";
import { exportarExcel } from "./exportar";
import type { ContagemLoja } from "./loja";
import { Confirmar, SeloSituacao } from "./ui";

export function AbaResultado({ loja, agora, abrirProduto, abrirNaoCadastrado }: { loja: ContagemLoja; agora: number; abrirProduto: (i: number) => void; abrirNaoCadastrado: (c: string) => void }) {
  const base = loja.base!;
  const S = loja.S;
  const meta = loja.meta!;
  const s = resumo(base, S);
  const temE = meta.temEstoque && loja.veEstoque;
  const fin = loja.travada;
  const gestor = loja.gestor;
  const [filtro, setFiltro] = useState<FiltroResultado>("todos");
  const [q, setQ] = useState("");
  const [ordem, setOrdem] = useState<OrdemResultado>("status");
  const [limite, setLimite] = useState(300);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dialogo, setDialogo] = useState<null | "recStart" | "recEnd" | "finalizar" | "reabrir">(null);
  const [motivoReabrir, setMotivoReabrir] = useState("");
  const [exportando, setExportando] = useState(false);

  const pendRec = S.recList.filter((id) => !(S.recount[id]?.active > 0)).length;
  const lista = linhasResultado(base, S, { filtro, q, ordem });
  const temRec = Object.keys(S.recount).length > 0;
  const podeSelecionar = gestor && temE && !fin && S.fase !== "recontagem";
  const filtros = (
    [
      ["todos", "Todos", s.base + s.naoCad],
      ["ok", "Corretos", s.ok],
      ["falta", "Faltas", s.falta],
      ["sobra", "Sobras", s.sobra],
      ["nao", "Não contados", s.naoAud],
      ["zero", "Contados como zero", s.zero],
      ["naocad", "Não cadastrados", s.naoCad],
      ["recontagem", "Recontagem", Object.keys(S.recount).length],
    ] as const
  ).filter(([k]) => temE || !["ok", "falta", "sobra"].includes(k));

  function alternar(id: string) {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setSel(n);
  }

  return (
    <div className="grid gap-4">
      <section className="rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              Resultado da auditoria {fin ? <Status tom={meta.situacao === "cancelada" ? "neutro" : "sucesso"}>{meta.situacao === "cancelada" ? "Cancelada" : "Finalizada"}</Status> : <Status tom="info">Em andamento</Status>}
            </h2>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm">
              <dt className="text-muted-foreground">Filial</dt>
              <dd>{meta.filial}</dd>
              <dt className="text-muted-foreground">Responsável</dt>
              <dd>{meta.criadoPor ?? "—"}</dd>
              <dt className="text-muted-foreground">Auditores</dt>
              <dd>{Object.keys(S.equipe).join(", ") || "—"}</dd>
              {meta.setor && (
                <>
                  <dt className="text-muted-foreground">Setor</dt>
                  <dd>{meta.setor}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Tipo</dt>
              <dd>{meta.modo === "cega" ? "Auditoria cega" : "Auditoria assistida"}</dd>
              <dt className="text-muted-foreground">Início</dt>
              <dd>{dataHora(S.inicio)}</dd>
              <dt className="text-muted-foreground">Final</dt>
              <dd>{S.fim ? dataHora(S.fim) : "—"}</dd>
              <dt className="text-muted-foreground">Duração</dt>
              <dd>{S.inicio ? duracao((S.fim || agora) - S.inicio).texto : "—"}</dd>
            </dl>
          </div>
          <table className="min-w-64 text-sm">
            <tbody className="[&_td]:py-0.5 [&_td:last-child]:pl-4 [&_td:last-child]:text-right [&_td:last-child]:font-semibold [&_td:last-child]:tabular-nums">
              <tr>
                <td>Produtos na base</td>
                <td>{fmt(s.base)}</td>
              </tr>
              <tr>
                <td>Produtos contados</td>
                <td>{fmt(s.auditados)}</td>
              </tr>
              {temE && (
                <>
                  <tr>
                    <td>Sem divergência</td>
                    <td className="text-emerald-700">{fmt(s.ok)}</td>
                  </tr>
                  <tr>
                    <td>Com divergência</td>
                    <td className="text-red-700">{fmt(s.diverg)}</td>
                  </tr>
                </>
              )}
              <tr>
                <td>Não contados</td>
                <td>{fmt(s.naoAud)}</td>
              </tr>
              <tr>
                <td>Contados como zero</td>
                <td>{fmt(s.zero)}</td>
              </tr>
              <tr>
                <td>Não cadastrados</td>
                <td className={cn(s.naoCad > 0 && "text-red-700")}>{fmt(s.naoCad)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {gestor && meta.situacao !== "cancelada" &&
            (S.finalizada ? (
              <Button type="button" variant="outline" onClick={() => setDialogo("reabrir")}>
                <LockOpen data-icon="inline-start" />
                Reabrir auditoria
              </Button>
            ) : (
              <Button type="button" onClick={() => setDialogo("finalizar")}>
                <Lock data-icon="inline-start" />
                Finalizar auditoria
              </Button>
            ))}
          <Link href={`/imprimir/estoque/${meta.id}`} target="_blank" className={buttonVariants({ variant: "outline" })}>
            <FileText data-icon="inline-start" />
            Relatório em PDF
          </Link>
          <Button
            type="button"
            variant="outline"
            disabled={exportando}
            onClick={async () => {
              setExportando(true);
              try {
                await exportarExcel(meta, base, S, temE);
              } finally {
                setExportando(false);
              }
            }}
          >
            <FileDown data-icon="inline-start" />
            {exportando ? "Gerando…" : "Excel"}
          </Button>
        </div>
      </section>

      {gestor && temE && !fin && (
        <section className="rounded-xl border bg-card p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <RefreshCw className="size-4 text-muted-foreground" aria-hidden />
            {S.fase === "recontagem" ? "Recontagem em andamento" : "Recontagem"}
          </h2>
          {S.fase === "recontagem" ? (
            <>
              <p className="mt-1 text-sm">
                {fmt(S.recList.length - pendRec)} de {fmt(S.recList.length)} produtos recontados.{pendRec ? " Os que não forem recontados ficam com a 1ª contagem." : ""}
              </p>
              <Button type="button" variant="outline" className="mt-3" onClick={() => setDialogo("recEnd")}>
                Encerrar recontagem
              </Button>
            </>
          ) : (
            <>
              <p className="mt-1 text-xs text-muted-foreground">Marque na tabela os produtos que precisam ser recontados (ou use o atalho). Todos os aparelhos passam a aceitar só essa lista, sem ver o estoque do sistema.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setSel(new Set(linhasResultado(base, S, { filtro: "divergentes" }).map((r) => r.id)))}>
                  Marcar todas as divergências ({fmt(s.diverg)})
                </Button>
                <Button type="button" disabled={!sel.size} onClick={() => setDialogo("recStart")}>
                  Pedir recontagem ({fmt(sel.size)})
                </Button>
                {sel.size > 0 && (
                  <Button type="button" variant="ghost" onClick={() => setSel(new Set())}>
                    Limpar marcação
                  </Button>
                )}
              </div>
            </>
          )}
        </section>
      )}

      <section className="min-w-0 rounded-xl border bg-card">
        <div className="grid gap-3 p-4">
          <div className="flex flex-wrap gap-3">
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setLimite(300);
              }}
              placeholder="Buscar descrição, código ou código de barras"
              className="max-w-sm"
            />
            <SelectNativo value={ordem} onChange={(e) => setOrdem(e.target.value as OrdemResultado)} className="w-auto">
              <option value="status">Divergências primeiro</option>
              <option value="falta">Maior falta</option>
              <option value="sobra">Maior sobra</option>
              <option value="nome">Nome</option>
              <option value="codigo">Código</option>
              <option value="nao">Não contados primeiro</option>
            </SelectNativo>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {filtros.map(([k, rotulo, n]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setFiltro(k);
                  setLimite(300);
                }}
                className={cn("rounded-full border px-3 py-1 text-xs", filtro === k ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40")}
              >
                {rotulo} <span className="opacity-70">{fmt(n)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto border-t">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs">
              <tr>
                {podeSelecionar && <th className="w-8 px-3 py-2" />}
                <th className="px-3 py-2">Produto</th>
                <th className="hidden px-3 py-2 md:table-cell">Cód. barras</th>
                <th className="hidden px-3 py-2 md:table-cell">Cód.</th>
                {temE && <th className="px-3 py-2 text-right">Trier</th>}
                {temRec && (
                  <>
                    <th className="hidden px-3 py-2 text-right md:table-cell">1ª cont.</th>
                    <th className="hidden px-3 py-2 text-right md:table-cell">Recont.</th>
                  </>
                )}
                <th className="px-3 py-2 text-right">Físico</th>
                {temE && <th className="px-3 py-2 text-right">Diferença</th>}
                <th className="px-3 py-2">Situação</th>
                <th className="hidden px-3 py-2 lg:table-cell">Contado por</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {lista.slice(0, limite).map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-muted/40" onClick={() => (r.i >= 0 ? abrirProduto(r.i) : abrirNaoCadastrado(r.barcode))}>
                  {podeSelecionar && (
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      {r.i >= 0 && <input type="checkbox" checked={sel.has(r.id)} onChange={() => alternar(r.id)} className="size-4 accent-fct-tinta" aria-label="Marcar para recontagem" />}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    {r.desc || "—"}
                    {r.setor && <span className="block text-xs text-muted-foreground">{r.setor}</span>}
                  </td>
                  <td className="hidden px-3 py-2 font-mono text-xs md:table-cell">{r.barcode}</td>
                  <td className="hidden px-3 py-2 text-xs md:table-cell">{r.code}</td>
                  {temE && <td className="px-3 py-2 text-right tabular-nums">{fmt(r.expected)}</td>}
                  {temRec && (
                    <>
                      <td className="hidden px-3 py-2 text-right tabular-nums md:table-cell">{r.rec ? fmt(r.rec.first) : ""}</td>
                      <td className="hidden px-3 py-2 text-right tabular-nums md:table-cell">{r.rec ? (r.rec.second == null ? <span className="text-muted-foreground">pend.</span> : fmt(r.rec.second)) : ""}</td>
                    </>
                  )}
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.aud ? fmt(r.fc) : <span className="text-muted-foreground">—</span>}</td>
                  {temE && (
                    <td className={cn("px-3 py-2 text-right font-semibold tabular-nums", r.aud && r.diff != null && r.diff < 0 && "text-red-700", r.aud && r.diff != null && r.diff > 0 && "text-amber-700")}>
                      {r.diff == null ? "—" : r.aud ? comSinal(r.diff) : <span className="font-normal text-muted-foreground">({comSinal(r.diff)})</span>}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap gap-1">
                      <SeloSituacao st={r.st} />
                      {r.zero && <Status tom="neutro">zero</Status>}
                    </span>
                  </td>
                  <td className="hidden px-3 py-2 text-xs lg:table-cell">{r.quem}</td>
                </tr>
              ))}
              {!lista.length && (
                <tr>
                  <td colSpan={12} className="px-3 py-4 text-muted-foreground">
                    Nada neste filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">
          {lista.length > limite ? (
            <>
              Mostrando {fmt(limite)} de {fmt(lista.length)}.{" "}
              <button type="button" className="font-medium underline" onClick={() => setLimite(limite + 1000)}>
                Mostrar mais
              </button>{" "}
              (o Excel leva tudo)
            </>
          ) : (
            `${fmt(lista.length)} itens · clique numa linha para ver ou corrigir`
          )}
        </p>
      </section>

      <Confirmar
        aberto={dialogo === "recStart"}
        titulo="Pedir recontagem"
        rotulo="Iniciar recontagem"
        aoFechar={() => setDialogo(null)}
        aoConfirmar={() => {
          loja.pedirRecontagem([...sel]);
          setSel(new Set());
          setDialogo(null);
        }}
      >
        <b className="text-foreground">{fmt(sel.size)}</b> produto(s) vão ser recontados. Todos os aparelhos passam a aceitar só esses produtos e não mostram a 1ª contagem nem o estoque do sistema. Depois o resultado mostra 1ª contagem × recontagem × sistema.
      </Confirmar>
      <Confirmar
        aberto={dialogo === "recEnd"}
        titulo="Encerrar recontagem?"
        rotulo="Encerrar recontagem"
        aoFechar={() => setDialogo(null)}
        aoConfirmar={() => {
          loja.encerrarRecontagem();
          setDialogo(null);
        }}
      >
        {pendRec ? `${fmt(pendRec)} produto(s) não foram recontados e vão ficar com o valor da 1ª contagem.` : "Todos os produtos foram recontados."}
      </Confirmar>
      <Confirmar
        aberto={dialogo === "finalizar"}
        titulo="Finalizar auditoria"
        rotulo={s.naoAud || (temE && s.diverg) || s.naoCad || (S.fase === "recontagem" && pendRec) ? "Finalizar mesmo assim" : "Finalizar"}
        perigo
        aoFechar={() => setDialogo(null)}
        aoConfirmar={() => {
          loja.finalizar();
          setDialogo(null);
        }}
      >
        <span className="grid gap-1 text-sm text-foreground">
          <span>✓ {fmt(s.base)} produtos importados</span>
          <span>✓ {fmt(s.auditados)} produtos contados</span>
          <span>
            {s.naoAud ? "⚠" : "✓"} {fmt(s.naoAud)} produtos não contados
          </span>
          {temE && (
            <span>
              {s.diverg ? "⚠" : "✓"} {fmt(s.diverg)} divergências
            </span>
          )}
          <span>
            {s.naoCad ? "⚠" : "✓"} {fmt(s.naoCad)} códigos não cadastrados
          </span>
          {S.fase === "recontagem" && (
            <span>
              {pendRec ? "⚠" : "✓"} {fmt(pendRec)} produtos esperando recontagem
            </span>
          )}
          <span>
            {loja.naoEnviados ? "⚠" : "✓"} {fmt(loja.naoEnviados)} leituras deste aparelho esperando envio
          </span>
        </span>
        <span className="mt-2 block text-xs">Confira se todos os aparelhos estão sincronizados. Depois de finalizada, nenhum aparelho altera mais nada (leitura que chegar depois é recusada). Dá para reabrir, e isso fica no histórico.</span>
      </Confirmar>
      <Confirmar
        aberto={dialogo === "reabrir"}
        titulo="Reabrir auditoria"
        rotulo="Reabrir"
        desabilitado={motivoReabrir.trim().length < 3}
        aoFechar={() => setDialogo(null)}
        aoConfirmar={() => {
          loja.reabrir(motivoReabrir.trim());
          setMotivoReabrir("");
          setDialogo(null);
        }}
      >
        Todos os aparelhos voltam a aceitar leituras e correções. O motivo fica no histórico.
        <Input className="mt-2" value={motivoReabrir} onChange={(e) => setMotivoReabrir(e.target.value)} placeholder="Motivo (ex.: faltou contar o depósito)" maxLength={200} />
      </Confirmar>
    </div>
  );
}
