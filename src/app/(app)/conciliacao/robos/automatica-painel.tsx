"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Play } from "lucide-react";
import { ErroFormulario } from "@/components/form/campo";
import { Formulario } from "@/components/form/formulario";
import { Button } from "@/components/ui/button";
import type { ResultadoAutomatica } from "@/lib/conciliacao/automatica";
import { situacaoDaRodada } from "@/lib/conciliacao/rodada";
import { TOM } from "@/lib/tons";
import type { EstadoAutomatica } from "./actions";

type Props = {
  /** Cada chamada faz as faixas que cabem no tempo do servidor; com `continuar`, segue as que faltaram. */
  rodar: (continuar?: boolean) => Promise<EstadoAutomatica>;
  /** undefined: não deu para consultar; null: nunca rodou. */
  ultima: ResultadoAutomatica | null | undefined;
  podeRodar: boolean;
};

const quando = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
const pct = (v: number) => `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

function Rodada({ r }: { r: ResultadoAutomatica }) {
  const s = situacaoDaRodada(r);
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${TOM[s.tom]}`}>
      <p className="font-semibold">{s.titulo}</p>
      <p className="text-xs">
        {quando(r.quando)} · {r.manual ? "rodada à mão" : "rodada automática"} · {r.dda} retorno(s) do banco
        {r.trier ? ` · Trier ${r.trier.periodo}` : ""}
      </p>
      {r.erro && <p className="text-xs">{r.erro}</p>}
      {r.pulado && <p className="text-xs">{r.pulado}</p>}
      {r.faixas.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs">
          {r.faixas.map((f) => (
            <li key={f.faixa}>
              <span className="font-medium">{f.faixa}:</span>{" "}
              {f.id ? (
                <>
                  <Link href={`/conciliacao/${f.id}`} className="underline">
                    {pct(f.pctBateu ?? 0)} bateu
                  </Link>
                  {` · ${f.novas ?? 0} pendência(s) nova(s) · ${f.resolvidas ?? 0} resolvida(s) sozinha(s)`}
                </>
              ) : (
                <span className={f.erro ? "text-red-800" : undefined}>{f.erro ?? f.semDados}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AutomaticaPainel({ rodar, ultima, podeRodar }: Props) {
  const [faltam, setFaltam] = useState<string[]>([]);
  const [estado, acao, rodando] = useActionState(async (): Promise<EstadoAutomatica> => {
    setFaltam([]);
    let e: EstadoAutomatica = {};
    try {
      e = await rodar();
      // cada volta tem de tirar pelo menos uma faixa da lista; se não tirou, outra chamada está cuidando dela
      for (let antes = Infinity, resta = e.resultado?.faltam ?? []; !e.erro && resta.length && resta.length < antes; resta = e.resultado?.faltam ?? []) {
        antes = resta.length;
        setFaltam(resta);
        e = await rodar(true);
      }
      return e;
    } catch {
      return { ...e, erro: "A conexão caiu ou o tempo acabou antes de terminar. As faixas já conciliadas estão guardadas: atualize a página em alguns minutos." };
    }
  }, {});
  const mostrar = estado.resultado ?? ultima;
  return (
    <div className="space-y-3">
      <Formulario estado={estado} action={acao}>
        <Button type="submit" disabled={!podeRodar || rodando}>
          <Play data-icon="inline-start" className={rodando ? "animate-pulse" : ""} />
          {rodando ? faltam.length ? `Conciliando… falta ${faltam.join(" e ")}` : "Buscando o Trier e conciliando… (não feche a tela)" : "Rodar agora"}
        </Button>
      </Formulario>
      <ErroFormulario mensagem={estado.erro} />
      {mostrar ? <Rodada r={mostrar} /> : <p className="text-sm text-muted-foreground">{mostrar === null ? "Ainda não rodou nenhuma vez." : "Não consegui consultar a última rodada."}</p>}
    </div>
  );
}
