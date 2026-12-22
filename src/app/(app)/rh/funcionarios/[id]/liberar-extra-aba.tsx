"use client";

import { useActionState, useState, useTransition } from "react";
import { BotaoSalvar } from "@/components/form/botao-salvar";
import { AvisoSucesso, Campo, ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { EstadoPonto } from "@/lib/ponto/form";
import type { Tom } from "@/lib/tons";

export type LiberacaoExtra = {
  id: string;
  dia: string;
  observacao: string | null;
  chamado: number | null;
  liberado_por: string | null;
  entrada_extra: string | null;
  saida_extra: string | null;
};

type Props = {
  nome: string;
  hoje: string;
  podeLiberar: boolean;
  liberacoes: LiberacaoExtra[];
  action: (prev: EstadoPonto, fd: FormData) => Promise<EstadoPonto>;
  cancelar: (id: string) => Promise<EstadoPonto>;
};

const diaBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const hora = (ts: string | null) => (ts ? new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "—");

function situacao(l: LiberacaoExtra, hoje: string): { tom: Tom; texto: string } {
  if (l.entrada_extra && l.saida_extra) return { tom: "sucesso", texto: "Extra feita" };
  if (l.entrada_extra) return { tom: "alerta", texto: "Sem a saída extra" };
  if (l.dia > hoje) return { tom: "info", texto: "Agendada" };
  if (l.dia === hoje) return { tom: "atencao", texto: "Liberada hoje" };
  return { tom: "neutro", texto: "Não usada" };
}

/** Aba "Liberar extra" da ficha: escolhe o dia (ou um período) em que a pessoa pode bater a entrada e a saída extra no relógio. */
export function LiberarExtraAba({ nome, hoje, podeLiberar, liberacoes, action, cancelar }: Props) {
  const [estado, formAction] = useActionState(action, {});
  const [cancelando, iniciar] = useTransition();
  const [erroCancelar, setErroCancelar] = useState<string | null>(null);
  const erro = (c: string) => estado.erros?.[c];

  const cancelarLiberacao = (id: string) => {
    if (!window.confirm("Cancelar esta liberação de extra?")) return;
    setErroCancelar(null);
    iniciar(async () => {
      const r = await cancelar(id);
      if (r.erro) setErroCancelar(r.erro);
    });
  };

  return (
    <div className="space-y-4">
      {podeLiberar && (
        <section className="rounded-xl border bg-card p-5">
          <h2 className="text-sm font-semibold">Liberar extra · {nome}</h2>
          <p className="mt-1 mb-4 text-sm text-muted-foreground">
            No fim do turno a pessoa bate a saída normal. Nos dias liberados aqui, o relógio mostra a <strong>Entrada extra</strong> e depois a <strong>Saída extra</strong>. Cada dia liberado vale uma
            entrada extra.
          </p>
          <Formulario estado={estado} action={formAction} noValidate className="space-y-3">
            <ErroFormulario mensagem={estado.erro} />
            <AvisoSucesso mensagem={estado.ok} />
            <div className="grid gap-3 sm:grid-cols-[11rem_11rem_1fr]">
              <Campo id="extra-de" label="Dia liberado" obrigatorio erro={erro("de")}>
                <Input id="extra-de" name="de" type="date" min={hoje} defaultValue={hoje} />
              </Campo>
              <Campo id="extra-ate" label="Até (opcional)" erro={erro("ate")} dica="Para liberar um período.">
                <Input id="extra-ate" name="ate" type="date" min={hoje} />
              </Campo>
              <Campo id="extra-obs" label="Observação (opcional)" erro={erro("observacao")}>
                <Input id="extra-obs" name="observacao" maxLength={300} placeholder="Ex.: inventário, cobrir folga…" />
              </Campo>
            </div>
            <BotaoSalvar rotuloPendente="Liberando…">Liberar extra</BotaoSalvar>
          </Formulario>
        </section>
      )}

      <section className="rounded-xl border bg-card">
        <h2 className="px-5 pt-4 pb-2 text-sm font-semibold">Extras liberadas (últimos 60 dias e próximas)</h2>
        <ErroFormulario mensagem={erroCancelar ?? undefined} />
        {liberacoes.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-muted-foreground">Nenhuma extra liberada.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dia</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>Entrada extra</TableHead>
                <TableHead>Saída extra</TableHead>
                <TableHead className="hidden md:table-cell">Liberado por</TableHead>
                <TableHead className="hidden md:table-cell">Observação</TableHead>
                {podeLiberar && <TableHead className="w-20" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {liberacoes.map((l) => {
                const s = situacao(l, hoje);
                return (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-nowrap">{diaBr(l.dia)}</TableCell>
                    <TableCell>
                      <Status tom={s.tom}>{s.texto}</Status>
                    </TableCell>
                    <TableCell className="tabular-nums">{hora(l.entrada_extra)}</TableCell>
                    <TableCell className="tabular-nums">{hora(l.saida_extra)}</TableCell>
                    <TableCell className="hidden text-xs md:table-cell">{l.liberado_por ?? "—"}</TableCell>
                    <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                      {[l.observacao, l.chamado != null ? `chamado nº ${l.chamado}` : null].filter(Boolean).join(" · ") || "—"}
                    </TableCell>
                    {podeLiberar && (
                      <TableCell>
                        {!l.entrada_extra && l.dia >= hoje && (
                          <Button type="button" size="xs" variant="ghost" disabled={cancelando} onClick={() => cancelarLiberacao(l.id)}>
                            Cancelar
                          </Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}
