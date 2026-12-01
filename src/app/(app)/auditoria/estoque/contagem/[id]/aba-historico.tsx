"use client";

import { useState } from "react";
import { Status } from "@/components/layout/status";
import { Input } from "@/components/ui/input";
import { acaoDe, comSinal, dataHora, fmt, ROTULO_ACAO, semAcento, textoHistorico } from "@/lib/estoque/motor";
import { cn } from "@/lib/utils";
import type { ContagemLoja } from "./loja";

export function AbaHistorico({ loja }: { loja: ContagemLoja }) {
  const [q, setQ] = useState("");
  const [limite, setLimite] = useState(500);
  const pendentes = new Set((loja.L?.pending ?? []).filter((e) => !e.sent).map((e) => e.uid));
  let lista = loja.S.log.slice().sort((a, b) => b.t - a.t);
  const nq = semAcento(q.trim());
  if (nq) lista = lista.filter((e) => semAcento(textoHistorico(e) + " " + (e.code || "") + " " + ROTULO_ACAO[acaoDe(e)] + " " + (e.motivo || "")).includes(nq));

  return (
    <section className="min-w-0 rounded-xl border bg-card">
      <div className="p-4">
        <h2 className="text-sm font-semibold">Histórico da auditoria</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">Todas as ações de todos os aparelhos. Desfazer não apaga o registro: ele fica riscado e uma nova linha mostra quem desfez.</p>
        <Input
          className="mt-3 max-w-md"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setLimite(500);
          }}
          placeholder="Filtrar por produto, código, auditor ou ação"
        />
      </div>
      <div className="overflow-x-auto border-t">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs">
            <tr>
              <th className="px-3 py-2">Hora</th>
              <th className="px-3 py-2">Auditor</th>
              <th className="px-3 py-2">O que aconteceu</th>
              <th className="hidden px-3 py-2 md:table-cell">Ação</th>
              <th className="px-3 py-2 text-right">Qtd.</th>
              <th className="hidden px-3 py-2 lg:table-cell">Motivo</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {lista.slice(0, limite).map((e) => {
              const k = acaoDe(e);
              return (
                <tr key={e.uid} className={cn(e.desfeito && "text-muted-foreground line-through")}>
                  <td className="px-3 py-2 text-xs whitespace-nowrap tabular-nums">{dataHora(e.t)}</td>
                  <td className="px-3 py-2">{e.user || "—"}</td>
                  <td className="px-3 py-2">
                    {textoHistorico(e)}{" "}
                    {e.desfeito && <Status tom="neutro">desfeito</Status>} {e.ignorado && <Status tom="neutro">ignorado</Status>} {pendentes.has(e.uid) && <Status tom="atencao">não enviado</Status>}
                  </td>
                  <td className="hidden px-3 py-2 md:table-cell">
                    {ROTULO_ACAO[k]}
                    {e.rec ? " (recontagem)" : ""}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{k === "evento" ? "" : k === "correcao" || k === "zero" ? `${fmt(e.antes ?? 0)}→${fmt(e.depois)}` : comSinal(e.d)}</td>
                  <td className="hidden px-3 py-2 text-xs lg:table-cell">{[e.motivo, e.obs].filter(Boolean).join(" — ")}</td>
                </tr>
              );
            })}
            {!lista.length && (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-muted-foreground">
                  Nenhum registro.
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
            <button type="button" className="font-medium underline" onClick={() => setLimite(limite + 2000)}>
              Mostrar mais
            </button>
          </>
        ) : (
          `${fmt(lista.length)} registros`
        )}
      </p>
    </section>
  );
}
