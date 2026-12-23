import Link from "next/link";
import { ArrowLeftRight } from "lucide-react";
import { EstadoVazio } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Declarado, Retirada } from "@/lib/data/retiradas";
import { formatarData, formatarMoeda } from "@/lib/formatos";
import { SITUACOES_SANGRIA, TOM_SANGRIA, type SituacaoSangria } from "@/lib/sangrias/rotulos";

// As colunas que somem no celular (`hidden sm:table-cell`) têm no rodapé uma célula só delas, que some junto: o total fica
// sempre embaixo dos valores.

/** As retiradas da loja no Trier. O relatório de hoje não traz o número do caixa: a coluna só aparece se algum movimento tiver. */
export function TabelaRetiradas({ retiradas, total }: { retiradas: Retirada[]; total: number }) {
  if (!retiradas.length) return <EstadoVazio compacto icone={ArrowLeftRight} titulo="Nenhuma retirada no período" />;
  const comCaixa = retiradas.some((r) => r.caixa !== null);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {comCaixa && <TableHead>Caixa</TableHead>}
          <TableHead>Data</TableHead>
          <TableHead className="hidden sm:table-cell">Hora</TableHead>
          <TableHead className="hidden sm:table-cell">Operador</TableHead>
          <TableHead className="text-right">Valor</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {retiradas.map((r) => (
          <TableRow key={r.id}>
            {comCaixa && <TableCell className="font-mono text-xs">{r.caixa ?? "—"}</TableCell>}
            <TableCell className="tabular-nums">{formatarData(r.data)}</TableCell>
            <TableCell className="hidden tabular-nums sm:table-cell">{r.hora ?? "—"}</TableCell>
            <TableCell className="hidden text-xs sm:table-cell">{r.operador}</TableCell>
            <TableCell className="text-right tabular-nums">{formatarMoeda(r.valor)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={comCaixa ? 2 : 1}>Total de retirada</TableCell>
          <TableCell colSpan={2} className="hidden sm:table-cell" />
          <TableCell className="text-right tabular-nums">{formatarMoeda(total)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

/** Os depósitos que a loja declarou (sangrias, sem as canceladas). */
export function TabelaDeclarados({ declarados, total }: { declarados: Declarado[]; total: number }) {
  if (!declarados.length) return <EstadoVazio compacto icone={ArrowLeftRight} titulo="A loja não lançou sangria nesse período" />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Depósito</TableHead>
          <TableHead>Banco</TableHead>
          <TableHead className="hidden sm:table-cell">Observação</TableHead>
          <TableHead className="text-right">Valor</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {declarados.map((s) => (
          <TableRow key={s.id}>
            <TableCell className="tabular-nums">
              <Link href={`/financeiro/sangrias/${s.id}`} className="hover:underline">
                {formatarData(s.deposito)}
              </Link>
              <span className="block text-[11px] text-muted-foreground">retirada {formatarData(s.retirada)}</span>
            </TableCell>
            <TableCell>
              {s.banco}
              <span className="block">
                <Status tom={TOM_SANGRIA[s.situacao as SituacaoSangria] ?? "neutro"}>{SITUACOES_SANGRIA[s.situacao as SituacaoSangria] ?? s.situacao}</Status>
              </span>
            </TableCell>
            <TableCell className="hidden text-xs text-muted-foreground sm:table-cell">{s.observacao ?? "—"}</TableCell>
            <TableCell className="text-right tabular-nums">{formatarMoeda(s.valor)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={2}>Total declarado</TableCell>
          <TableCell className="hidden sm:table-cell" />
          <TableCell className="text-right tabular-nums">{formatarMoeda(total)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}
