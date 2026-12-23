import { Indicador, type VariacaoIndicador } from "@/components/layout/painel";
import type { Comparativo } from "@/lib/data/dashboard-comparativos";
import { formatarMoeda } from "@/lib/formatos";
import { moedaInteira } from "./desempenho-filiais";

function valorComparativo(c: Comparativo, v: number) {
  if (c.formato === "moeda") return formatarMoeda(v);
  if (c.formato === "pct") return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  return v.toLocaleString("pt-BR");
}

/** Variação contra o período anterior: verde quando melhorou, vermelho quando piorou, cinza quando é só informativo. */
export function variacaoDe(c: Comparativo): VariacaoIndicador | null {
  if (c.anterior === null) return null;
  const dif = c.atual - c.anterior;
  if (Math.abs(dif) < 0.005) return { texto: "igual", direcao: "igual", tom: "neutro" };
  const subiu = dif > 0;
  const bom = c.melhor === "neutro" ? null : (c.melhor === "maior") === subiu;
  const quanto =
    c.formato === "pct"
      ? `${Math.abs(dif).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p.`
      : c.anterior === 0 || Math.sign(c.atual) !== Math.sign(c.anterior) // virou de sinal: porcentagem não diz nada
        ? valorComparativo(c, Math.abs(dif))
        : `${Math.abs((100 * dif) / Math.abs(c.anterior)).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`;
  return {
    texto: quanto,
    direcao: subiu ? "sobe" : "desce",
    tom: bom === null ? "neutro" : bom ? "sucesso" : "perigo",
    dica: `${subiu ? "Subiu" : "Caiu"} ${quanto} em relação a ${c.comparadoCom} (${valorComparativo(c, c.anterior)})`,
  };
}

/** Cartão de um comparativo do mês: o mesmo no Painel geral e na página inicial. */
export function CartaoComparativo({ c, rotuloMes }: { c: Comparativo; rotuloMes: string }) {
  const v = variacaoDe(c);
  return (
    <Indicador
      href={c.href}
      rotulo={c.titulo}
      valor={valorComparativo(c, c.atual)}
      variacao={v}
      comparadoCom={c.anterior === null ? "sem base para comparar ainda" : `${v?.tom === "sucesso" ? "melhor que" : v?.tom === "perigo" ? "pior que" : "vs."} ${c.comparadoCom}`}
      detalhe={[c.periodo !== rotuloMes ? c.periodo : null, c.nota].filter(Boolean).join(" · ") || null}
      meta={c.meta ? { texto: moedaInteira(c.meta.valor), pct: c.meta.pct, ritmo: c.meta.ritmo } : undefined}
      serie={c.serie}
    />
  );
}
