// Tabela das metas dos indicadores (servidor): a rede no topo e cada filial, com a meta (campo) e o realizado de CRM,
// unidades por sacola, ticket médio e alta rentabilidade. Filial sem meta própria usa a da rede (aparece no campo vazio).
import { cn } from "cn";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { chaveMetaInd, INDICADORES_META, metaQueVale, type IndicadorMeta, type LojaIndicadores, type RealizadoIndicadores } from "@/lib/data/metas-indicadores";
import { decimal, moeda, pct } from "../comum";

const fmt = (i: IndicadorMeta, v: number | null) => {
  if (v === null) return "—";
  const def = INDICADORES_META.find((x) => x.chave === i)!;
  return def.unidade === "%" ? pct(v, def.casas) : def.unidade === "R$" ? moeda(v) : decimal(v, def.casas);
};
const campo = (i: IndicadorMeta, v: number | undefined) => (v === undefined ? "" : decimal(v, INDICADORES_META.find((x) => x.chave === i)!.casas));

/** Verde: bateu; âmbar: a menos de 5% da meta; vermelho: abaixo disso. */
function tom(real: number | null, meta: number | null) {
  if (real === null || meta === null || meta <= 0) return "";
  if (real >= meta) return "text-emerald-700 font-semibold";
  return real >= meta * 0.95 ? "text-amber-700" : "text-red-700";
}

function Celulas({ escopo, real, metas, rotulo }: { escopo: string; real: RealizadoIndicadores | null; metas: Map<string, number>; rotulo: string }) {
  return (
    <>
      {INDICADORES_META.map((i) => {
        const propria = metas.get(chaveMetaInd(escopo, i.chave));
        const vale = escopo === "rede" ? (propria === undefined ? null : { valor: propria, daRede: false }) : metaQueVale(metas, escopo, i.chave);
        const r = real ? real[i.chave] : null;
        return [
          <TableCell key={`${i.chave}-m`} className="border-l text-right">
            <input
              name={`i|${escopo}|${i.chave}`}
              defaultValue={campo(i.chave, propria)}
              inputMode="decimal"
              placeholder={vale?.daRede ? `rede ${campo(i.chave, vale.valor)}` : "sem meta"}
              aria-label={`Meta de ${i.titulo} — ${rotulo}`}
              className="h-8 w-24 rounded-md border bg-background px-2 text-right text-sm tabular-nums outline-none placeholder:text-[11px] focus-visible:ring-2 focus-visible:ring-ring disabled:bg-muted/40"
            />
          </TableCell>,
          <TableCell key={`${i.chave}-r`} className={cn("text-right text-sm tabular-nums", tom(r, vale?.valor ?? null))} title={vale ? `Meta ${fmt(i.chave, vale.valor)}${vale.daRede ? " (da rede)" : ""}` : undefined}>
            {real ? fmt(i.chave, r) : "—"}
          </TableCell>,
        ];
      })}
    </>
  );
}

export function TabelaMetasIndicadores({ lojas, rede, metas, temRealizado, rotuloRede }: { lojas: LojaIndicadores[]; rede: RealizadoIndicadores; metas: Map<string, number>; temRealizado: boolean; rotuloRede: string }) {
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <Table className="text-[13px]">
        <TableHeader>
          <TableRow>
            <TableHead rowSpan={2} className="pl-5 align-bottom sm:pl-6">
              Filial
            </TableHead>
            {INDICADORES_META.map((i) => (
              <TableHead key={i.chave} colSpan={2} className="border-l text-center" title={i.dica}>
                {i.titulo}
                <span className="block text-[10px] font-normal text-muted-foreground">{i.dica}</span>
              </TableHead>
            ))}
          </TableRow>
          <TableRow>
            {INDICADORES_META.map((i) => [
              <TableHead key={`${i.chave}-m`} className="border-l text-right text-xs">
                Meta {i.unidade === "un" ? "" : i.unidade}
              </TableHead>,
              <TableHead key={`${i.chave}-r`} className="text-right text-xs">
                Realizado
              </TableHead>,
            ])}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="bg-muted/40">
            <TableCell className="pl-5 sm:pl-6">
              <span className="text-sm font-semibold">{rotuloRede}</span>
              <span className="block text-[11px] text-muted-foreground">vale para a filial sem meta própria</span>
            </TableCell>
            <Celulas escopo="rede" real={temRealizado ? rede : null} metas={metas} rotulo="rede" />
          </TableRow>
          {lojas.map((l) => (
            <TableRow key={l.branchId}>
              <TableCell className="pl-5 sm:pl-6">
                <span className="font-mono text-xs">{l.codigo}</span> <span className="text-sm">{l.nome}</span>
                <span className="block text-[11px] text-muted-foreground">{l.regional}</span>
              </TableCell>
              <Celulas escopo={l.branchId} real={temRealizado ? l.real : null} metas={metas} rotulo={`${l.codigo} ${l.nome}`} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
