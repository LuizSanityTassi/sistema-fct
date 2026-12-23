import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { linkChamados } from "@/lib/chamados/situacoes";
import { tempoDesde } from "@/lib/chamados/sla";
import { rotuloTipo } from "@/lib/chamados/tipos";
import { criarLeitor } from "@/lib/data/consulta";
import { gastosDaFicha, manutencaoDaFicha } from "@/lib/data/ficha-filial-abas";
import { formatarData, formatarMoeda, pluralizar } from "@/lib/formatos";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { BadgePrioridade, BadgeStatusChamado } from "../../../chamados/badges-chamado";
import { Bloco } from "./bloco";

export async function AbaManutencao({ filialId, verGastos }: { filialId: string; verGastos: boolean }) {
  const { ler } = criarLeitor("filial 360, manutenção");
  const [abertos, gastos] = await Promise.all([ler("chamados de manutenção", () => manutencaoDaFicha(filialId)), verGastos ? ler("gastos", () => gastosDaFicha(filialId)) : null]);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Bloco
        titulo={abertos ? `Chamados abertos (${abertos.length})` : "Chamados abertos"}
        origem={{ href: linkChamados({ categoria: "manutencao", filial: filialId }), texto: "Ver chamados" }}
        oque="os chamados de manutenção"
        dados={abertos}
        vazio="Nenhum chamado de manutenção aberto nesta loja."
      >
        {(lista) => (
          <ul className="divide-y border-t">
            {lista.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm">
                <Link href={`/chamados/${c.id}`} className="min-w-0 flex-1 basis-48 font-medium hover:underline">
                  {c.titulo}
                  <span className="block text-xs font-normal text-muted-foreground">
                    #{c.numero} · {rotuloTipo(c.subcategoria) ?? "Manutenção"} · aberto há {tempoDesde(c.created_at)}
                  </span>
                </Link>
                <BadgePrioridade prioridade={c.prioridade} />
                <BadgeStatusChamado status={c.status} />
              </li>
            ))}
          </ul>
        )}
      </Bloco>
      {verGastos && (
        <Bloco
          titulo="Gastos aprovados"
          descricao={gastos ? `Desde ${rotuloCompetencia(gastos.desde.slice(0, 7))}, pela data do gasto.` : undefined}
          origem={{ href: `/manutencao/gastos?filial=${filialId}`, texto: "Abrir gastos" }}
          oque="os gastos dos chamados"
          dados={gastos}
        >
          {(g) => (
            <>
              <p className="px-5 pb-4 text-sm">
                <span className="numero-sm">{formatarMoeda(g.aprovados.total)}</span>
                <span className="block text-xs text-muted-foreground">
                  {pluralizar(g.aprovados.quantidade, "gasto aprovado", "gastos aprovados")}
                  {g.pendentes.quantidade > 0 && ` · ${formatarMoeda(g.pendentes.total)} espera aprovação e não entra na soma`}
                </span>
              </p>
              {g.aprovados.ultimos.length > 0 && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Chamado</TableHead>
                      <TableHead className="text-right">Valor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {g.aprovados.ultimos.map((x) => (
                      <TableRow key={x.id}>
                        <TableCell className="whitespace-nowrap">{formatarData(x.data_gasto)}</TableCell>
                        <TableCell className="whitespace-normal">
                          <Link href={`/chamados/${x.ticket.id}`} className="hover:underline">
                            {x.descricao || x.ticket.titulo}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatarMoeda(x.valor)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </>
          )}
        </Bloco>
      )}
    </div>
  );
}
