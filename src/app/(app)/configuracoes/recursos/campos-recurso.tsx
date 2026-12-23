"use client";

import * as React from "react";
import { Campo } from "@/components/form/campo";
import { Input } from "@/components/ui/input";
import type { SituacaoRecurso } from "@/lib/recursos";

type Props = {
  id: string;
  atual: SituacaoRecurso;
  /** Presente quando dá para testar em algumas filiais. */
  filiais?: { id: string; codigo: string; nome: string }[];
  emTeste: string[];
  aprovacao?: "RH" | "Financeiro";
  textos: { ligado: string; desligado: string };
};

/** Campos do diálogo que muda um recurso: como fica, em quais filiais, quem aprovou e por quê. */
export function CamposRecurso({ id, atual, filiais, emTeste, aprovacao, textos }: Props) {
  const [situacao, setSituacao] = React.useState<SituacaoRecurso>(atual);
  const opcoes: { valor: SituacaoRecurso; rotulo: string; texto: string }[] = [
    { valor: "desligado", rotulo: "Desligado", texto: textos.desligado },
    ...(filiais ? [{ valor: "teste" as const, rotulo: "Testar em algumas filiais", texto: "Vale só nas filiais escolhidas. As outras seguem como hoje." }] : []),
    { valor: "ligado", rotulo: "Ligado para todas", texto: textos.ligado },
  ];
  return (
    <div className="mb-5 grid gap-4">
      <input type="hidden" name="visto" value={atual} />
      <fieldset className="grid gap-2">
        <legend className="sr-only">Como o recurso deve ficar</legend>
        {opcoes.map((o) => (
          <label key={o.valor} className="flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 text-sm has-checked:border-fct-red has-checked:bg-fct-red/5">
            <input type="radio" name="situacao" value={o.valor} checked={situacao === o.valor} onChange={() => setSituacao(o.valor)} className="mt-0.5 size-4 shrink-0 accent-fct-red" />
            <span>
              <span className="font-medium">{o.rotulo}</span>
              {o.valor === atual && <span className="text-muted-foreground"> (como está agora)</span>}
              <span className="mt-0.5 block text-muted-foreground">{o.texto}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {filiais && situacao === "teste" && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Filiais do teste</legend>
          <div className="grid max-h-44 gap-x-3 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
            {filiais.map((f) => (
              <label key={f.id} className="flex min-w-0 cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted">
                <input type="checkbox" name="filial" value={f.id} defaultChecked={emTeste.includes(f.id)} className="size-4 shrink-0 accent-fct-red" />
                <span className="truncate">
                  {f.codigo} · {f.nome}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {aprovacao && (
        <Campo id={`${id}-aprovado`} label={`Quem do ${aprovacao} aprovou`} obrigatorio>
          <Input id={`${id}-aprovado`} name="aprovado_por" required maxLength={120} autoComplete="off" />
        </Campo>
      )}
      <Campo id={`${id}-motivo`} label={aprovacao ? "Motivo" : "Motivo (opcional)"} obrigatorio={!!aprovacao} dica="Fica no histórico do recurso.">
        <Input id={`${id}-motivo`} name="motivo" required={!!aprovacao} maxLength={300} autoComplete="off" />
      </Campo>
    </div>
  );
}
