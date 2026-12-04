// Cartões "meta × realizado" dos indicadores comerciais (CRM, unidades por sacola, ticket médio, alta rentabilidade),
// usados no Painel de vendas. Servidor, sem estado.
import Link from "next/link";
import { Target } from "lucide-react";
import { cn } from "cn";
import { COR_SITUACAO, INDICADORES_META, situacaoMeta, type IndicadorMeta } from "@/lib/data/metas-indicadores";
import { decimal, moeda, pct } from "./comum";
import { Secao } from "./painel-visual";

export type ItemMetaIndicador = { indicador: IndicadorMeta; real: number | null; meta: number | null; daRede: boolean };

export const formatarIndicador = (i: IndicadorMeta, v: number | null) => {
  if (v === null) return "—";
  const def = INDICADORES_META.find((x) => x.chave === i)!;
  return def.unidade === "%" ? pct(v, def.casas) : def.unidade === "R$" ? moeda(v) : decimal(v, def.casas);
};

const TEXTO = { bateu: "meta batida", perto: "quase lá", abaixo: "abaixo da meta" } as const;
const BARRA = { bateu: "bg-emerald-500", perto: "bg-amber-500", abaixo: "bg-red-500" } as const;

export function MetasIndicadoresCartoes({ itens, subtitulo, mes }: { itens: ItemMetaIndicador[]; subtitulo: string; mes: string }) {
  return (
    <Secao titulo="Metas dos indicadores" icone={Target} subtitulo={subtitulo} className="mb-4" acao={<Link href={`/vendas/metas?mes=${mes.slice(0, 7)}&secao=indicadores`} className="text-xs font-medium text-muted-foreground hover:underline">ver por filial</Link>}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {itens.map((it) => {
          const def = INDICADORES_META.find((x) => x.chave === it.indicador)!;
          const sit = situacaoMeta(it.real, it.meta);
          const p = it.real !== null && it.meta ? (it.real / it.meta) * 100 : null;
          return (
            <div key={it.indicador} className="rounded-xl border bg-card p-4" title={def.dica}>
              <p className="rotulo">{def.titulo}</p>
              <p className={cn("mt-1 numero-sm", sit && COR_SITUACAO[sit])}>{formatarIndicador(it.indicador, it.real)}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {it.meta === null ? "sem meta cadastrada" : <>meta {formatarIndicador(it.indicador, it.meta)}{it.daRede ? " (da rede)" : ""}{sit ? ` · ${TEXTO[sit]}` : ""}</>}
              </p>
              {p !== null && sit && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${decimal(p, 1)}% da meta`}>
                  <div className={cn("h-full rounded-full", BARRA[sit])} style={{ width: `${Math.min(100, p)}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Secao>
  );
}
