"use client";

import { useState } from "react";
import { Copy, MessageCircle, Users } from "lucide-react";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resumoValidacao } from "@/lib/estoque/importar";
import { dataHora, fmt, horaMinuto, resumo } from "@/lib/estoque/motor";
import { cn } from "@/lib/utils";
import { cancelarAuditoriaEstoque } from "../../actions";
import type { ContagemLoja } from "./loja";

export function AbaAuditoria({ loja, link, qrSvg, agora: agoraLocal, irParaContagem }: { loja: ContagemLoja; link: string; qrSvg: string; agora: number; irParaContagem: () => void }) {
  const meta = loja.meta!;
  const S = loja.S;
  const s = resumo(loja.base!, S);
  const [nome, setNome] = useState(loja.L?.user ?? "");
  const [copiado, setCopiado] = useState(false);

  // equipe: quem lançou (pela contagem) + quem está com o aparelho conectado
  const agora = loja.agoraServidor || agoraLocal;
  const vistos = new Map<string, number>();
  for (const d of loja.equipe) if (d.visto > (vistos.get(d.user) ?? 0)) vistos.set(d.user, d.visto);
  const pessoas = [...new Set([...Object.keys(S.equipe), ...vistos.keys()])]
    .map((u) => ({ u, st: S.equipe[u] ?? { leituras: 0, unidades: 0, ultimo: 0 }, on: agora - (vistos.get(u) ?? 0) < 20000 }))
    .sort((a, b) => b.st.unidades - a.st.unidades);

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Painel titulo="Chame a equipe" descricao="Quem vai contar entra no portal, abre o link (ou lê o QR Code com a câmera do celular) e começa a contar.">
          <div className="grid justify-items-center gap-3 border-t p-5">
            <div className="font-mono text-4xl font-bold tracking-[0.3em]">{meta.codigo}</div>
            {qrSvg && <div className="size-44 rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: qrSvg }} />}
            <p className="text-center font-mono text-xs break-all text-muted-foreground">{link}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopiado(true);
                    setTimeout(() => setCopiado(false), 2000);
                  } catch {
                    window.prompt("Copie o link:", link);
                  }
                }}
              >
                <Copy data-icon="inline-start" />
                {copiado ? "Copiado" : "Copiar link"}
              </Button>
              <a
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/80"
                href={`https://wa.me/?text=${encodeURIComponent(`Auditoria de estoque ${meta.filial}: entre no portal pelo link ${link} (código ${meta.codigo})`)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle className="size-4" aria-hidden />
                Enviar no WhatsApp
              </a>
            </div>
          </div>
        </Painel>

        <div className="grid content-start gap-4">
          <Painel
            titulo={
              <>
                Dados da auditoria{" "}
                {meta.situacao === "em_andamento" && !S.finalizada ? <Status tom="info">Em andamento</Status> : meta.situacao === "cancelada" ? <Status tom="neutro">Cancelada</Status> : <Status tom="sucesso">Finalizada</Status>}
              </>
            }
          >
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t p-5 text-sm">
              <dt className="text-muted-foreground">Filial</dt>
              <dd>{meta.filial}</dd>
              {meta.setor && (
                <>
                  <dt className="text-muted-foreground">Setor</dt>
                  <dd>{meta.setor}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Tipo</dt>
              <dd>{meta.modo === "cega" ? "Auditoria cega (a equipe não vê o estoque da Trier)" : "Auditoria assistida"}</dd>
              <dt className="text-muted-foreground">Criada</dt>
              <dd>
                {dataHora(meta.criadoEm)} por {meta.criadoPor ?? "—"}
              </dd>
              <dt className="text-muted-foreground">Arquivo</dt>
              <dd className="break-all">{meta.arquivo ?? "—"}</dd>
              <dt className="text-muted-foreground">Progresso</dt>
              <dd>
                {fmt(s.auditados)} de {fmt(s.base)} produtos ({s.pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%)
              </dd>
              {meta.situacao === "cancelada" && meta.canceladaMotivo && (
                <>
                  <dt className="text-muted-foreground">Motivo do cancelamento</dt>
                  <dd>{meta.canceladaMotivo}</dd>
                </>
              )}
            </dl>
            {meta.validacao && (
              <ul className="grid gap-0.5 border-t px-5 py-3 text-xs">
                {resumoValidacao(meta.validacao).map((l, i) => (
                  <li key={i} className={cn(l.tom === "aviso" && "text-amber-800 dark:text-amber-300", l.tom === "info" && "text-muted-foreground")}>
                    {l.tom === "ok" ? "✓ " : l.tom === "aviso" ? "⚠ " : "· "}
                    {l.texto}
                  </li>
                ))}
              </ul>
            )}
          </Painel>

          <Painel titulo="Este aparelho" descricao="O nome que aparece nas leituras deste celular. Útil quando mais de uma pessoa usa o mesmo login.">
            <div className="flex flex-wrap items-end gap-2 border-t p-5">
              <label className="grid min-w-48 flex-1 gap-1 text-sm">
                <span className="font-medium">Seu nome</span>
                <Input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} />
              </label>
              <Button type="button" variant="outline" onClick={() => loja.definirNome(nome)} disabled={!nome.trim() || nome.trim() === loja.L?.user}>
                Salvar
              </Button>
            </div>
            <p className="border-t px-5 py-3 text-sm">{loja.gestor ? "Você audita esta loja: vê o resultado, pede recontagem e finaliza." : "Você está contando. O resultado aparece quando a auditoria for finalizada."}</p>
          </Painel>
        </div>
      </div>

      <Painel titulo={`Equipe (${pessoas.length})`} icone={Users} descricao="Divida a loja por setor ou gôndola: se duas pessoas contarem a mesma prateleira, o produto soma em dobro.">
        <div className="overflow-x-auto border-t">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs">
              <tr>
                <th className="px-4 py-2">Auditor</th>
                <th className="px-4 py-2 text-right">Lançamentos</th>
                <th className="px-4 py-2 text-right">Unidades</th>
                <th className="px-4 py-2">Última leitura</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {pessoas.map((r) => (
                <tr key={r.u}>
                  <td className="px-4 py-2">
                    <span className={cn("mr-2 inline-block size-2 rounded-full", r.on ? "bg-emerald-500" : "bg-muted-foreground/30")} aria-label={r.on ? "conectado agora" : "desconectado"} />
                    {r.u || "—"}
                    {r.u === loja.L?.user && <span className="text-xs text-muted-foreground"> (você)</span>}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmt(r.st.leituras)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmt(r.st.unidades)}</td>
                  <td className="px-4 py-2">{r.st.ultimo ? horaMinuto(r.st.ultimo) : "—"}</td>
                </tr>
              ))}
              {!pessoas.length && (
                <tr>
                  <td colSpan={4} className="px-4 py-3 text-muted-foreground">
                    Ninguém entrou ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Painel>

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={irParaContagem}>
          Ir para a contagem
        </Button>
        {loja.gestor && meta.situacao !== "cancelada" && (
          <ConfirmarAcao
            titulo="Cancelar a auditoria de estoque?"
            descricao="A contagem para em todos os aparelhos. Nada é apagado: a auditoria e o histórico continuam guardados, com o motivo."
            rotuloBotao="Cancelar auditoria"
            rotuloConfirmar="Cancelar a auditoria"
            variant="destructive"
            action={cancelarAuditoriaEstoque}
            campos={{ id: meta.id }}
          >
            <label className="mb-4 grid gap-1 text-sm">
              <span className="font-medium">Motivo *</span>
              <Input name="motivo" required minLength={5} maxLength={300} placeholder="Ex.: arquivo da Trier errado, vamos refazer" />
            </label>
          </ConfirmarAcao>
        )}
      </div>
    </div>
  );
}
