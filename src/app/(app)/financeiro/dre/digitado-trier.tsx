import Link from "next/link";
import { Scale } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { Aviso } from "@/components/layout/aviso";
import { EstadoVazio } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { recursoLigado } from "@/lib/data/recursos";
import { conferenciaTrier, type CelulaTrier, type EventoDre } from "@/lib/data/dre-trier";
import { ROTULO_LINHA } from "@/lib/financeiro/dre-contabil";
import { moedaFin } from "@/lib/financeiro/formatos";
import { formatarDataHora, pluralizar } from "@/lib/formatos";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { voltarAoTrier } from "./actions";
import { Filtros, query, type Props } from "./comum";
import { VoltarAoTrierForm } from "./voltar-ao-trier-form";

const DE_ONDE: Record<CelulaTrier["origem"], string> = { digitado: "Digitado", trier: "Trier", outra: "Planilha ou Omie", vazio: "Sem valor" };
const oQueHouve = (e: EventoDre) =>
  e.tipo === "trier" ? `O robô do Trier trocou o digitado ${moedaFin(e.antes ?? 0)}`
  : e.tipo === "voltou_ao_trier" ? `Voltou ao número do Trier: de ${moedaFin(e.antes ?? 0)} para ${moedaFin(e.depois ?? 0)}`
  : `Digitou ${moedaFin(e.depois ?? 0)}${e.conta ? ` (${e.conta})` : ""}, no lugar de ${moedaFin(e.antes ?? 0)}`;

/** Vendas, custo e devoluções: onde o que vale na DRE é diferente do Trier, e onde o robô trocou o que alguém digitou. */
export async function DigitadoTrier({ s, base, empresas, todas, anos, mesesDoAno, filiais, podeEditar }: Props & { podeEditar: boolean }) {
  const mes = mesesDoAno.includes(s("mes")) ? s("mes") : "";
  const meses = mes ? [mes] : mesesDoAno;
  const [celulas, digitadoVale] = await Promise.all([conferenciaTrier(todas ? empresas : [base.empresa], meses), recursoLigado("dre_digitado_vale_sobre_trier")]);
  const loja = new Map(filiais.map((f) => [f.id, f]));
  const divergentes = celulas.filter((c) => c.situacao === "diferente");
  const trocadas = celulas.filter((c) => c.situacao === "trocada");
  const lista = [...divergentes, ...trocadas].sort((a, b) => b.mes.localeCompare(a.mes) || (loja.get(a.filial)?.codigo ?? "").localeCompare(loja.get(b.filial)?.codigo ?? "") || a.linha.localeCompare(b.linha));

  return (
    <>
      <Filtros base={base} empresas={empresas} anos={anos} ver="trier">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Mês</span>
          <SelectNativo name="mes" defaultValue={mes} className="w-44">
            <option value="">O ano todo</option>
            {[...mesesDoAno].reverse().map((m) => (
              <option key={m} value={m}>
                {rotuloCompetencia(m)}
              </option>
            ))}
          </SelectNativo>
        </label>
      </Filtros>
      <Aviso className="mb-4" titulo={digitadoVale ? "Hoje o digitado vale mais que o Trier" : "Hoje o Trier vale mais que o digitado"}>
        {digitadoVale
          ? "O robô não troca venda, custo ou devolução digitada numa filial. O número do Trier fica guardado aqui para comparar."
          : "Quando o robô relê o mês, ele troca venda, custo e devolução digitadas pelo número do Trier. O que estava digitado fica no histórico."}{" "}
        Quem decide a regra é o Financeiro, em Administração → Recursos.
      </Aviso>
      <section className="rounded-xl border bg-card">
        <p className="border-b px-5 py-3 text-sm">
          {celulas.length === 0
            ? "O robô do Trier ainda não leu nenhum mês deste período."
            : `${pluralizar(celulas.length, "valor lido", "valores lidos")} do Trier · ${pluralizar(divergentes.length, "diferente", "diferentes")} do que vale na DRE · ${pluralizar(trocadas.length, "digitado trocado", "digitados trocados")} pelo robô`}
        </p>
        {lista.length === 0 ? (
          celulas.length > 0 && <EstadoVazio icone={Scale} titulo="O que vale na DRE é igual ao Trier" descricao="Vendas, custo das mercadorias e devoluções das filiais, no período escolhido." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Filial e conta</TableHead>
                <TableHead className="text-right">Vale na DRE</TableHead>
                <TableHead className="text-right">Trier</TableHead>
                <TableHead className="text-right">Diferença</TableHead>
                <TableHead>O que houve</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lista.map((c) => {
                const f = loja.get(c.filial);
                return (
                  <TableRow key={`${c.empresa}|${c.filial}|${c.mes}|${c.linha}`} className="align-top">
                    <TableCell className="whitespace-normal">
                      <Link href={`/financeiro/dre?${query({ ...base, ver: "demonstrativo", filial: c.filial })}`} className="font-medium hover:underline">
                        <span className="font-mono text-xs">{f?.codigo ?? "?"}</span> {f?.nome}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {ROTULO_LINHA[c.linha]} · {rotuloCompetencia(c.mes)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.vale === null ? "—" : moedaFin(c.vale)}
                      <span className="block text-[11px] text-muted-foreground">{DE_ONDE[c.origem]}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {moedaFin(c.trier)}
                      <span className="block text-[11px] text-muted-foreground">{c.lidoEm ? `lido em ${formatarDataHora(c.lidoEm)}` : "hora da leitura não registrada"}</span>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{moedaFin((c.vale ?? 0) - c.trier)}</TableCell>
                    <TableCell className="min-w-64 whitespace-normal text-sm">
                      {c.situacao === "trocada" && <Status tom="atencao">Robô trocou o digitado</Status>}
                      {c.historico.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Sem registro de quem alterou.</p>
                      ) : (
                        <Evento e={c.historico[0]} />
                      )}
                      {c.historico.length > 1 && (
                        <details className="mt-1 text-xs">
                          <summary className="cursor-pointer underline">Histórico ({c.historico.length})</summary>
                          <ul className="mt-1 space-y-1">
                            {c.historico.slice(1).map((e, i) => (
                              <li key={i}>
                                <Evento e={e} />
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {podeEditar && c.situacao === "diferente" && c.origem === "digitado" && (
                        <VoltarAoTrierForm action={voltarAoTrier} campos={{ empresa: c.empresa, filial: c.filial, mes: c.mes, linha: c.linha }} valor={moedaFin(c.trier)} />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  );
}

function Evento({ e }: { e: EventoDre }) {
  return (
    <p className="text-xs">
      {oQueHouve(e)}
      <span className="block text-muted-foreground">
        {e.quem} · {formatarDataHora(e.quando)}
        {e.motivo ? ` · ${e.motivo}` : ""}
      </span>
    </p>
  );
}
