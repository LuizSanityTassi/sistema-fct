"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { auditado, comSinal, contagemFinal, emRecontagem, fmt, horaCompleta, LIMITE_CONFIRMAR, MOTIVOS_CORRECAO, quemContou, situacao, situacaoContagem, textoHistorico, valorAtivo } from "@/lib/estoque/motor";
import { cn } from "@/lib/utils";
import type { ContagemLoja } from "./loja";
import { SeloSituacao } from "./ui";

/** Produto aberto: somar, corrigir com motivo, confirmar zero e o histórico dele. */
export function DialogoProduto({ loja, indice, mostrarEstoque, aoFechar }: { loja: ContagemLoja; indice: number | null; mostrarEstoque: boolean; aoFechar: () => void }) {
  const p = indice != null ? loja.base?.produtos[indice] : undefined;
  const [somar, setSomar] = useState(String(loja.caixa));
  const [corrigindo, setCorrigindo] = useState(false);
  const [novo, setNovo] = useState("");
  const [motivo, setMotivo] = useState("");
  const [obs, setObs] = useState("");
  const [confirmarQtd, setConfirmarQtd] = useState<number | null>(null);
  const [erro, setErro] = useState("");
  if (!p) return null;

  const S = loja.S;
  const r = emRecontagem(S, p);
  const n = valorAtivo(S, p);
  const fin = loja.travada;
  const rAll = S.recount[p.id];
  const st = situacao(S, p);
  const fora = S.fase === "recontagem" && !S.recount[p.id];
  const hist = S.log
    .filter((e) => e.pid === p.id)
    .slice(-15)
    .reverse();
  const quem = quemContou(S, p);

  function adicionar(q: number) {
    loja.definirValor(p!, valorAtivo(loja.S, p!) + q, "manual");
    setConfirmarQtd(null);
  }

  return (
    <Dialog open onOpenChange={(a) => !a && aoFechar()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{p.desc || "(sem descrição)"}</DialogTitle>
          <DialogDescription>
            Cód. barras: <span className="font-mono">{p.barcodes.join(" / ") || "—"}</span>
            {p.code && <> · Código interno: <b>{p.code}</b></>}
            {p.setor && <> · {p.setor}</>}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1.5">
          <Status tom={!auditado(S, p) ? "neutro" : contagemFinal(S, p) === 0 ? "perigo" : "sucesso"}>{situacaoContagem(S, p)}</Status>
          {r && <Status tom="info">Em recontagem</Status>}
          {mostrarEstoque && st !== "nao" && st !== "contado" && <SeloSituacao st={st} />}
        </div>

        <div className="flex items-center justify-center gap-4 py-2">
          <Button type="button" variant="outline" size="icon-lg" disabled={fin || fora || n <= 0} onClick={() => loja.definirValor(p, valorAtivo(loja.S, p) - 1, "ajuste")} aria-label="Tirar 1">
            <Minus />
          </Button>
          <div className="min-w-24 text-center text-4xl font-bold tabular-nums">{fmt(n)}</div>
          <Button type="button" variant="outline" size="icon-lg" disabled={fin || fora} onClick={() => loja.definirValor(p, valorAtivo(loja.S, p) + 1, "ajuste")} aria-label="Somar 1">
            <Plus />
          </Button>
        </div>
        <p className="-mt-2 text-center text-xs text-muted-foreground">{r ? "recontado" : "contado (soma de toda a equipe)"}</p>
        {quem && !r && <p className="text-center text-xs">Contado por: {quem}</p>}
        {fora && !fin && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Este produto não está na lista de recontagem: não dá para mudar agora.</p>}

        {mostrarEstoque && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border p-3 text-sm">
            <dt className="text-muted-foreground">Estoque Trier</dt>
            <dd className="tabular-nums">{fmt(p.expected)}</dd>
            {rAll && (
              <>
                <dt className="text-muted-foreground">1ª contagem</dt>
                <dd className="tabular-nums">{fmt(Math.max(0, S.counts[p.id] || 0))}</dd>
                <dt className="text-muted-foreground">Recontagem</dt>
                <dd className="tabular-nums">{rAll.active ? fmt(Math.max(0, rAll.sum)) : "pendente"}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Físico final</dt>
            <dd className="tabular-nums">{auditado(S, p) ? fmt(contagemFinal(S, p)) : "não contado"}</dd>
            <dt className="text-muted-foreground">Diferença</dt>
            <dd className="font-semibold tabular-nums">{p.expected != null && auditado(S, p) ? comSinal(contagemFinal(S, p) - p.expected) : "—"}</dd>
          </dl>
        )}

        {fin ? (
          <p className="rounded-lg bg-muted px-3 py-2 text-sm">Auditoria finalizada: somente leitura.</p>
        ) : (
          !fora && (
            <div className="grid gap-3">
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid w-28 gap-1 text-sm">
                  <span className="font-medium">Adicionar</span>
                  <Input type="number" inputMode="numeric" value={somar} onChange={(e) => setSomar(e.target.value)} />
                </label>
                <Button
                  type="button"
                  onClick={() => {
                    const q = parseInt(somar, 10);
                    if (!q) return;
                    if (Math.abs(q) > LIMITE_CONFIRMAR) setConfirmarQtd(q);
                    else adicionar(q);
                  }}
                >
                  Adicionar
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setCorrigindo(true);
                    setNovo(String(n));
                  }}
                >
                  Corrigir quantidade
                </Button>
                {n === 0 && (
                  <Button type="button" variant="destructive" onClick={() => loja.definirValor(p, 0, "zero")}>
                    Confirmar físico ZERO
                  </Button>
                )}
              </div>
              {confirmarQtd != null && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                  <span>
                    Confirma <b className="text-lg">{fmt(Math.abs(confirmarQtd))}</b> unidades a {confirmarQtd < 0 ? "remover" : "adicionar"}?
                  </span>
                  <Button type="button" size="sm" onClick={() => adicionar(confirmarQtd)}>
                    Confirmar {fmt(Math.abs(confirmarQtd))}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setConfirmarQtd(null)}>
                    Cancelar
                  </Button>
                </div>
              )}
              {corrigindo && (
                <div className="grid gap-2 rounded-lg border p-3">
                  <p className="text-sm">
                    Quantidade {r ? "recontada" : "contada"} agora: <b>{fmt(n)}</b>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
                    <label className="grid gap-1 text-sm">
                      <span className="font-medium">Nova quantidade</span>
                      <Input type="number" inputMode="numeric" min={0} value={novo} onChange={(e) => setNovo(e.target.value)} />
                    </label>
                    <label className="grid gap-1 text-sm">
                      <span className="font-medium">Motivo *</span>
                      <SelectNativo value={motivo} onChange={(e) => setMotivo(e.target.value)}>
                        <option value="">Selecione…</option>
                        {MOTIVOS_CORRECAO.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </SelectNativo>
                    </label>
                  </div>
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Observação</span>
                    <Input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Opcional" maxLength={200} />
                  </label>
                  {erro && <p className="text-sm text-destructive">{erro}</p>}
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      onClick={() => {
                        const v = parseInt(novo, 10);
                        if (isNaN(v) || v < 0) return setErro("Informe a nova quantidade.");
                        if (!motivo) return setErro("Escolha o motivo da correção.");
                        setErro("");
                        loja.definirValor(p, v, "correcao", { motivo, obs: obs.trim() });
                        setCorrigindo(false);
                        setMotivo("");
                        setObs("");
                      }}
                    >
                      Salvar correção
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )
        )}

        <div>
          <h3 className="mb-1 text-xs font-semibold">Histórico deste produto</h3>
          <ul className="max-h-44 divide-y overflow-y-auto rounded-lg border text-xs">
            {hist.length ? (
              hist.map((e) => (
                <li key={e.uid} className={cn("flex gap-2 px-2 py-1.5", e.desfeito && "text-muted-foreground line-through")}>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{horaCompleta(e.t)}</span>
                  <span>{textoHistorico(e)}</span>
                </li>
              ))
            ) : (
              <li className="px-2 py-1.5 text-muted-foreground">Sem registros.</li>
            )}
          </ul>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={aoFechar}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Código não cadastrado na base: corrigir a quantidade. */
export function DialogoNaoCadastrado({ loja, codigo, aoFechar }: { loja: ContagemLoja; codigo: string | null; aoFechar: () => void }) {
  const [qtd, setQtd] = useState(String(codigo ? (loja.S.unknown[codigo] ?? 0) : 0));
  const [motivo, setMotivo] = useState<string>(MOTIVOS_CORRECAO[0]);
  if (!codigo) return null;
  return (
    <Dialog open onOpenChange={(a) => !a && aoFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Código não cadastrado</DialogTitle>
          <DialogDescription>
            <span className="font-mono text-base">{codigo}</span> não existe no arquivo da Trier importado. Separe o produto para conferência.
          </DialogDescription>
        </DialogHeader>
        {!loja.travada && (
          <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Quantidade</span>
              <Input type="number" min={0} value={qtd} onChange={(e) => setQtd(e.target.value)} />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Motivo</span>
              <SelectNativo value={motivo} onChange={(e) => setMotivo(e.target.value)}>
                {MOTIVOS_CORRECAO.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </SelectNativo>
            </label>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={aoFechar}>
            Fechar
          </Button>
          {!loja.travada && (
            <Button
              type="button"
              onClick={() => {
                loja.corrigirNaoCadastrado(codigo, Math.max(0, parseInt(qtd, 10) || 0), motivo);
                aoFechar();
              }}
            >
              Salvar
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
