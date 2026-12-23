import { FileUp } from "lucide-react";
import { Abas, type ItemAba } from "@/components/layout/abas";

/** Visões de análise que moram junto com o demonstrativo (mesmo recorte de grupo, unidade e ano). */
export const ABAS_ANALISE = [
  { chave: "ranking", rotulo: "Ranking de lojas" },
  { chave: "resumo", rotulo: "Resumo por loja" },
  { chave: "comparativo", rotulo: "Comparativo mês a mês" },
] as const;
export type AbaAnalise = (typeof ABAS_ANALISE)[number]["chave"];
export type AbaCaixa = "demonstrativo" | AbaAnalise;
export const lerAbaCaixa = (v: unknown): AbaCaixa => (ABAS_ANALISE.some((a) => a.chave === v) ? (v as AbaAnalise) : "demonstrativo");

/**
 * Abas do Caixa contábil: o demonstrativo, o ranking de lojas, o resumo por loja, o comparativo mês a mês (todos na
 * mesma tela, ?aba=, mantendo o recorte) e "Importar novo mês" (tela própria, para o contador subir o mês; só quem lança).
 */
export function AbasCaixaContabil({ ativa, recorte = "", podeImportar }: { ativa: AbaCaixa | "importar"; recorte?: string; podeImportar: boolean }) {
  const href = (aba: AbaCaixa) => {
    const u = new URLSearchParams(recorte);
    if (aba === "demonstrativo") u.delete("aba");
    else u.set("aba", aba);
    const q = u.toString();
    return `/financeiro/caixa-contabil${q ? `?${q}` : ""}`;
  };
  const itens: ItemAba[] = [{ href: href("demonstrativo"), rotulo: "Demonstrativo", ativa: ativa === "demonstrativo" }, ...ABAS_ANALISE.map((a) => ({ href: href(a.chave), rotulo: a.rotulo, ativa: ativa === a.chave }))];
  if (podeImportar) itens.push({ href: "/financeiro/caixa-contabil/importar", rotulo: "Importar novo mês", ativa: ativa === "importar", icone: <FileUp className="size-3.5" aria-hidden /> });
  return <Abas rotulo="Caixa contábil" itens={itens} />;
}
