import Link from "next/link";
import { Users } from "lucide-react";
import { ehTele, type LinhaFilialVendas, type RegionalVendas } from "@/lib/data/vendas";
import { chip, segmento } from "@/lib/estilos";
import { podeAcessar } from "@/lib/nav";
import type { AppRole } from "@/lib/roles";
import { EscolhaFilial, type OpcaoFilialVendas } from "./escolha-filial";

/** O que o painel está mostrando: uma filial, uma regional ou a rede. */
export type Escopo = { soLoja: boolean; coord: boolean; filial: string; regional: RegionalVendas | ""; regionais: readonly RegionalVendas[] };

const juntar = (...partes: string[]) => {
  const q = partes.filter(Boolean).join("&");
  return q ? `/vendas?${q}` : "/vendas";
};

/** Parâmetros do escopo atual, para não perder a filial ou a regional ao trocar de visão ou de dia. */
export function parametrosDoEscopo(e: Escopo): [string, string][] {
  if (e.filial) return [["filial", e.filial]];
  if (e.regional) return [["regional", e.regional]];
  return e.coord ? [["ver", "rede"]] : [];
}
const consulta = (pares: [string, string][]) => pares.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");

export const rotaDiaria = (e: Escopo, de?: string, ate?: string) => juntar("visao=diaria", de ? `de=${de}` : "", ate && ate !== de ? `ate=${ate}` : "", consulta(parametrosDoEscopo(e)));

/** Resultado de cada vendedor da loja que está na tela, no mesmo período; sem uma loja só, não há o que abrir. */
export function LinkVendedores({ papel, escopo: e, lojas, periodo }: { papel: AppRole; escopo: Escopo; lojas: OpcaoFilialVendas[]; periodo: string }) {
  const filial = e.filial || (e.soLoja && lojas.length === 1 ? lojas[0].id : "");
  if (!filial || !podeAcessar(papel, "/vendas/filiais/vendedores")) return null;
  return (
    <Link href={`/vendas/filiais/vendedores?filial=${encodeURIComponent(filial)}&${periodo}`} className={chip(false, "inline-flex items-center gap-1.5")}>
      <Users className="size-4" aria-hidden /> Resultado por vendedor
    </Link>
  );
}

/** Lojas para escolher (as que a pessoa vê), sem as centrais de televendas. */
export function lojasParaEscolher(linhas: LinhaFilialVendas[]): OpcaoFilialVendas[] {
  return [...new Map(linhas.filter((l) => !ehTele(l)).map((l) => [l.branchId, l])).values()]
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }))
    .map((l) => ({ id: l.branchId, rotulo: `${l.codigo} ${l.nome}`, grupo: l.regional }));
}

/** Rede, regional ou uma filial só. `extra` = filtros mantidos ao trocar (a visão diária e os dias). */
export function EscolhaEscopo({ escopo: e, lojas, extra = "" }: { escopo: Escopo; lojas: OpcaoFilialVendas[]; extra?: string }) {
  if (e.soLoja && lojas.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!e.soLoja && (
        <nav aria-label="Escopo" className="flex rounded-lg border bg-card p-0.5 text-sm">
          {(["", ...e.regionais] as const).map((x) => {
            const ativo = !e.filial && e.regional === x;
            return (
              <Link key={x || "rede"} href={juntar(extra, x ? `regional=${encodeURIComponent(x)}` : e.coord ? "ver=rede" : "")} aria-current={ativo ? "page" : undefined} className={segmento(ativo)}>
                {x || "Rede"}
              </Link>
            );
          })}
        </nav>
      )}
      <EscolhaFilial lojas={lojas} atual={lojas.some((l) => l.id === e.filial) ? e.filial : ""} extra={extra} />
    </div>
  );
}

/** Venda diária | Venda mensal: as duas visões do Painel de vendas. */
export function EscolhaVisao({ escopo, visao, children }: { escopo: Escopo; visao: "diaria" | "mensal"; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <nav aria-label="Visão da venda" className="flex w-fit rounded-lg border bg-card p-0.5 text-sm">
        {(
          [
            ["diaria", "Venda diária", rotaDiaria(escopo)],
            ["mensal", "Venda mensal", juntar(consulta(parametrosDoEscopo(escopo)))],
          ] as const
        ).map(([chave, rotulo, href]) => (
          <Link key={chave} href={href} aria-current={visao === chave ? "page" : undefined} className={segmento(visao === chave, "px-4 py-1.5")}>
            {rotulo}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
