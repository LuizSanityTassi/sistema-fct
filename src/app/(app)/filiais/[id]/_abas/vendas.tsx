import { DadosAtualizados } from "@/components/layout/dados-atualizados";
import { Aviso } from "@/components/layout/aviso";
import { Indicador } from "@/components/layout/painel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { criarLeitor } from "@/lib/data/consulta";
import { vendasDaFicha } from "@/lib/data/ficha-filial-abas";
import { faixasDeDias } from "@/lib/data/vendas";
import { formatarData, formatarMoeda } from "@/lib/formatos";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { inteiro, moeda, pct, variacao } from "../../../vendas/comum";
import { Bloco } from "./bloco";

/** `rede`: a pessoa abre a Venda por filial (o gerente abre só o painel de vendas). */
export async function AbaVendas({ filialId, rede }: { filialId: string; rede: boolean }) {
  const { ler } = criarLeitor("filial 360, vendas");
  const v = await ler("as vendas", () => vendasDaFicha(filialId));
  const loja = v?.loja;
  const maior = Math.max(1, ...(v?.meses.map((m) => m.venda) ?? []));
  return (
    <>
      <DadosAtualizados fontes={["vendas-trier"]} />
      {v && loja && v.faltam.length > 0 && (
        <Aviso tom="atencao" className="mb-4">
          O Trier ainda não mandou {faixasDeDias(v.faltam)}: o total do mês está menor do que o real.
        </Aviso>
      )}
      {v && loja && (
        <section aria-label="Venda do mês" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Indicador
            className="col-span-2"
            rotulo={`Venda de ${rotuloCompetencia(v.mes)} até ${formatarData(v.ate)}`}
            valor={moeda(loja.venda)}
            variacao={variacao(loja.venda, v.antes?.venda ?? null, "os mesmos dias do mês anterior")}
            comparadoCom={v.antes ? "contra os mesmos dias do mês anterior" : undefined}
            meta={v.meta && v.pctMeta !== null ? { texto: formatarMoeda(v.meta), pct: v.pctMeta, ritmo: v.pctDoMes } : undefined}
            detalhe={v.meta ? undefined : "Sem meta cadastrada para este mês."}
          />
          <Indicador rotulo="Atendimentos" valor={inteiro(loja.atendimentos)} detalhe={`Ticket médio ${moeda(loja.ticket)}`} />
          <Indicador rotulo="CMV" valor={pct(loja.cmv, 1)} detalhe={`Alta rentabilidade ${pct(loja.pctPremium, 1)}`} />
        </section>
      )}
      <Bloco
        titulo="Venda por mês"
        descricao={v ? "Sem a venda da equipe de televendas, como na Venda por filial. O mês atual vai até o último dia fechado." : undefined}
        origem={rede && v ? { href: `/vendas/filiais/vendedores?${new URLSearchParams({ filial: filialId, ver: "dia", de: v.de, ate: v.ate })}`, texto: "Ver vendedores" } : { href: "/vendas", texto: "Abrir vendas" }}
        oque="as vendas desta loja"
        dados={v ? v.meses : null}
        vazio="Esta unidade não tem venda registrada nos últimos meses."
      >
        {(meses) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-28">Mês</TableHead>
                <TableHead className="text-right">Venda</TableHead>
                <TableHead className="hidden w-1/2 sm:table-cell">
                  <span className="sr-only">Comparação entre os meses</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {meses.map((m) => (
                <TableRow key={m.mes}>
                  <TableCell>{rotuloCompetencia(m.mes)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{moeda(m.venda)}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <span aria-hidden className={`block h-2 rounded-sm ${m.mes === v?.mes ? "bg-sky-500/50" : "bg-sky-500"}`} style={{ width: `${Math.max(1, (m.venda / maior) * 100)}%` }} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Bloco>
    </>
  );
}
