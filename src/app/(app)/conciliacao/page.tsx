import Link from "next/link";
import { FolderUp, Scale } from "lucide-react";
import { DadosAtualizados } from "@/components/layout/dados-atualizados";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { linkPendencias } from "@/lib/conciliacao/pendencias-link";
import { exigirAcesso } from "@/lib/auth/session";
import { podeConciliar } from "@/lib/conciliacao/permissoes";
import { TIPO_ARQUIVO_LABEL, type TipoArquivoConc } from "@/lib/conciliacao/rotulos";
import { painelConciliacao } from "@/lib/data/conciliacao";
import { formatarData, formatarDataHora, formatarMoeda, pluralizar } from "@/lib/formatos";
import { BadgePrioridadePendencia } from "./badges-conc";

export const metadata = { title: "DDA x Trier" };

const pct = (v: number | string | null | undefined) => (v == null ? "—" : `${(Number(v) * 100).toFixed(1).replace(".", ",")}%`);

type Destino = { nome: string; href: string | null; valor: string };

/** Cartão do resumo: ao clicar, abre a escolha da empresa, cada uma levando para a aba da sua conciliação. */
function Kpi({ rotulo, valor, nota, tom, destinos }: { rotulo: string; valor: string; nota?: string | null; tom?: string; destinos: Destino[] }) {
  return (
    <details className="group relative">
      <summary className="block h-full cursor-pointer list-none rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 group-open:border-primary/60 [&::-webkit-details-marker]:hidden">
        <p className="rotulo">{rotulo}</p>
        <p className={`mt-1 numero ${tom ?? ""}`}>{valor}</p>
        {nota && <p className="text-xs text-muted-foreground">{nota}</p>}
      </summary>
      <div className="absolute left-0 right-0 z-20 mt-1 min-w-48 overflow-hidden rounded-xl border bg-popover text-sm shadow-lg">
        <p className="border-b px-3 py-2 text-xs text-muted-foreground">Abrir em qual empresa?</p>
        {destinos.map((d) =>
          d.href ? (
            <Link key={d.nome} href={d.href} className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-muted">
              <span className="font-medium">{d.nome}</span>
              <span className="tabular-nums text-muted-foreground">{d.valor}</span>
            </Link>
          ) : (
            <p key={d.nome} className="flex items-center justify-between gap-3 px-3 py-2 text-muted-foreground">
              <span>{d.nome}</span>
              <span>sem conciliação</span>
            </p>
          ),
        )}
      </div>
    </details>
  );
}

export default async function ConciliacaoPage() {
  const sessao = await exigirAcesso("/conciliacao");
  const painel = await painelConciliacao();
  const r = painel.empresas.total;
  type Periodo = NonNullable<(typeof painel.empresas.porEmpresa)[number]["periodo"]>;
  const destinos = (aba: string, valor: (p: Periodo) => string): Destino[] =>
    painel.empresas.porEmpresa.map((e) => ({
      nome: e.nome,
      href: e.conciliacao && e.periodo ? `/conciliacao/${e.conciliacao.id}${aba}` : null,
      valor: e.periodo ? valor(e.periodo) : "",
    }));
  const n = (v: number) => v.toLocaleString("pt-BR");
  const escreve = podeConciliar(sessao.papel);
  const pend = painel.pendencias;

  return (
    <>
      <PageHeader
        eyebrow="DDA x Trier"
        titulo="DDA Itaú × Trier"
        descricao="Boletos que o banco vai cobrar (DDA) contra as contas a pagar lançadas no Trier. O que não bate vira pendência."
        acoes={
          escreve ? (
            <>
              <Button variant="outline" nativeButton={false} render={<Link href="/conciliacao/arquivos" />}>
                <FolderUp data-icon="inline-start" />
                Enviar arquivos
              </Button>
              <Button nativeButton={false} render={<Link href="/conciliacao/nova" />}>
                <Scale data-icon="inline-start" />
                Nova conciliação
              </Button>
            </>
          ) : undefined
        }
      />

      <DadosAtualizados fontes={["conciliacao", "retorno"]} />

      {r ? (
        <section className="mb-6">
          <p className="mb-2 text-xs text-muted-foreground">
            Resumo de Itajaí, Varela e Nazário: soma da última conciliação de cada empresa. Os números contam só o que vence de hoje em diante.
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <Kpi rotulo="Bateram" valor={pct(r.pctBateu)} nota={`${r.bateu.toLocaleString("pt-BR")} de ${r.qtdTrier.toLocaleString("pt-BR")} títulos · ${pct(r.pctValorBateu)} do valor${r.bateu > r.aberto.exato ? ` · ${n(r.bateu - r.aberto.exato)} já enviada(s)` : ""}`} tom="text-emerald-700" destinos={destinos("?aba=exato", (p) => pct(p.pctBateu))} />
            <Kpi rotulo="Para conferir" valor={r.aberto.conferir.toLocaleString("pt-BR")} nota={`valor, data ou filial diferente${r.conferir > r.aberto.conferir ? ` · ${r.conferir - r.aberto.conferir} já enviada(s)` : ""}`} tom={r.aberto.conferir > 0 ? "text-amber-700" : undefined} destinos={destinos("?aba=aproximado", (p) => n(p.aberto.conferir))} />
            <Kpi rotulo="Só no Trier" valor={r.aberto.soTrier.toLocaleString("pt-BR")} nota={`${formatarMoeda(r.aberto.valorSoTrier)} sem boleto no banco${r.soTrier > r.aberto.soTrier ? ` · ${r.soTrier - r.aberto.soTrier} já enviada(s)` : ""}`} tom={r.aberto.soTrier > 0 ? "text-red-700" : undefined} destinos={destinos("?aba=so_trier", (p) => `${n(p.aberto.soTrier)} · ${formatarMoeda(p.aberto.valorSoTrier)}`)} />
            <Kpi rotulo="Só no DDA" valor={r.aberto.soDDA.toLocaleString("pt-BR")} nota={`${formatarMoeda(r.aberto.valorSoDDA)} sem título no Trier${r.soDDA > r.aberto.soDDA ? ` · ${r.soDDA - r.aberto.soDDA} já enviada(s)` : ""}`} tom={r.aberto.soDDA > 0 ? "text-sky-700" : undefined} destinos={destinos("?aba=so_dda", (p) => `${n(p.aberto.soDDA)} · ${formatarMoeda(p.aberto.valorSoDDA)}`)} />
            <Kpi rotulo="Desconto no vencimento" valor={formatarMoeda(r.descontoNoVencimento)} nota={`pagando no dia · ${formatarMoeda(r.aberto.descontoNoVencimento)} em contas a enviar`} destinos={destinos("?aba=descontos", (p) => formatarMoeda(p.desconto.noVencimento.valor))} />
            <Kpi rotulo="Fora do padrão" valor={r.anomalias.toLocaleString("pt-BR")} nota="comparado ao histórico do fornecedor" tom={r.anomalias > 0 ? "text-orange-700" : undefined} destinos={destinos("#anomalias", (p) => n(p.anomalias))} />
          </div>

          <div className="mt-3 overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Última conciliação</TableHead>
                  <TableHead className="text-right">Bateram</TableHead>
                  <TableHead className="text-right">Para conferir</TableHead>
                  <TableHead className="text-right">Só no Trier</TableHead>
                  <TableHead className="text-right">Só no DDA</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Desconto no venc.</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Fora do padrão</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {painel.empresas.porEmpresa.map((e) => {
                  const c = e.conciliacao;
                  const p = e.periodo;
                  if (!c || !p)
                    return (
                      <TableRow key={e.nome}>
                        <TableCell className="font-medium">{e.nome}</TableCell>
                        <TableCell colSpan={7} className="text-sm text-muted-foreground">
                          Nenhuma conciliação das filiais {e.min}–{e.max} ainda.
                        </TableCell>
                      </TableRow>
                    );
                  const link = (aba: string) => `/conciliacao/${c.id}${aba}`;
                  return (
                    <TableRow key={e.nome}>
                      <TableCell className="font-medium">{e.nome}</TableCell>
                      <TableCell>
                        <Link href={link("")} className="hover:underline">
                          {formatarDataHora(c.criado_em)}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          filiais {c.fil_min}–{c.fil_max} · por {c.quem?.nome ?? "robô"}
                        </p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Link href={link("?aba=exato")} className="font-semibold text-emerald-700 hover:underline">
                          {pct(p.pctBateu)}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {p.bateu.toLocaleString("pt-BR")} de {p.qtdTrier.toLocaleString("pt-BR")}
                        </p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Link href={link("?aba=aproximado")} className={`hover:underline ${p.aberto.conferir > 0 ? "text-amber-700" : ""}`}>
                          {p.aberto.conferir.toLocaleString("pt-BR")}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Link href={link("?aba=so_trier")} className={`hover:underline ${p.aberto.soTrier > 0 ? "text-red-700" : ""}`}>
                          {p.aberto.soTrier.toLocaleString("pt-BR")}
                        </Link>
                        <p className="text-xs text-muted-foreground">{formatarMoeda(p.aberto.valorSoTrier)}</p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Link href={link("?aba=so_dda")} className={`hover:underline ${p.aberto.soDDA > 0 ? "text-sky-700" : ""}`}>
                          {p.aberto.soDDA.toLocaleString("pt-BR")}
                        </Link>
                        <p className="text-xs text-muted-foreground">{formatarMoeda(p.aberto.valorSoDDA)}</p>
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">
                        <Link href={link("?aba=descontos")} className="hover:underline">
                          {formatarMoeda(p.desconto.noVencimento.valor)}
                        </Link>
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">
                        <Link href={link("#anomalias")} className={`hover:underline ${p.anomalias > 0 ? "text-orange-700" : ""}`}>
                          {p.anomalias.toLocaleString("pt-BR")}
                        </Link>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </section>
      ) : (
        <section className="mb-6 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          Nenhuma conciliação ainda. Envie os arquivos do banco (.RET ou planilha do portal Itaú) e o relatório do Trier em <Link href="/conciliacao/arquivos" className="text-fct-tinta underline">Arquivos</Link>, depois clique em “Nova conciliação”.
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border bg-card">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-sm font-semibold">Pendências abertas</h2>
            <Link href={linkPendencias()} className="text-xs text-fct-tinta underline">
              ver todas
            </Link>
          </div>
          <ul className="divide-y border-t text-sm">
            {([3, 2, 1] as const).map((p) => (
              <li key={p} className="flex items-center justify-between px-5 py-2.5">
                <Link href={linkPendencias({ prioridade: p })} className="flex items-center gap-2 hover:underline">
                  <BadgePrioridadePendencia prioridade={p} />
                  <span>{pluralizar(pend.porPrioridade[p].qtd, "pendência", "pendências")}</span>
                </Link>
                <span className="tabular-nums text-muted-foreground">{formatarMoeda(pend.porPrioridade[p].valor)}</span>
              </li>
            ))}
            <li className="flex items-center justify-between px-5 py-2.5 font-medium">
              <span>Total em análise</span>
              <span className="tabular-nums">{formatarMoeda(pend.valorTotal)}</span>
            </li>
          </ul>
        </section>

        <section className="rounded-xl border bg-card">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-sm font-semibold">Filiais com mais pendências</h2>
          </div>
          {pend.porFilial.length === 0 ? (
            <p className="border-t px-5 py-5 text-sm text-muted-foreground">Nenhuma pendência aberta.</p>
          ) : (
            <ul className="divide-y border-t text-sm">
              {pend.porFilial.slice(0, 8).map((f) => (
                <li key={String(f.filial)} className="flex items-center justify-between px-5 py-2.5">
                  <Link href={linkPendencias({ filial: f.filial ?? undefined })} className="hover:underline">
                    <span className="font-mono text-xs text-fct-tinta">{f.filial != null ? String(f.filial).padStart(3, "0") : "—"}</span> · {pluralizar(f.qtd, "pendência", "pendências")}
                  </Link>
                  <span className="tabular-nums text-muted-foreground">{formatarMoeda(f.valor)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border bg-card">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-sm font-semibold">Arquivos guardados</h2>
            <Link href="/conciliacao/arquivos" className="text-xs text-fct-tinta underline">
              ver
            </Link>
          </div>
          <ul className="divide-y border-t text-sm">
            {Object.entries(painel.arquivos.porTipo).map(([tipo, qtd]) => (
              <li key={tipo} className="flex items-center justify-between px-5 py-2.5">
                <span>{TIPO_ARQUIVO_LABEL[tipo as TipoArquivoConc] ?? tipo}</span>
                <span className="tabular-nums">{qtd}</span>
              </li>
            ))}
            <li className="px-5 py-2.5 text-xs text-muted-foreground">
              {painel.arquivos.total === 0 ? "Nenhum arquivo ainda." : `Último envio ${formatarDataHora(painel.arquivos.ultimo)}`}
            </li>
          </ul>
        </section>
      </div>

      <section className="mt-4 rounded-xl border bg-card">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 className="text-sm font-semibold">Últimas conciliações</h2>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Quando</TableHead>
              <TableHead className="hidden md:table-cell">Filiais</TableHead>
              <TableHead className="text-right">Títulos Trier</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Boletos</TableHead>
              <TableHead className="text-right">Bateram</TableHead>
              <TableHead className="hidden text-right lg:table-cell">Só Trier</TableHead>
              <TableHead className="hidden text-right lg:table-cell">Só DDA</TableHead>
              <TableHead className="hidden xl:table-cell">Por</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {painel.ultimas.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="vazio">
                  Nenhuma conciliação registrada.
                </TableCell>
              </TableRow>
            ) : (
              painel.ultimas.map((c) => {
                const rc = (c.resumo ?? {}) as Record<string, number | undefined>;
                return (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Link href={`/conciliacao/${c.id}`} className="font-medium hover:underline">
                        {c.titulo || formatarDataHora(c.criado_em)}
                      </Link>
                      {c.titulo && <p className="text-xs text-muted-foreground">{formatarDataHora(c.criado_em)}</p>}
                      {c.venc_ini && <p className="text-xs text-muted-foreground">venc. {formatarData(c.venc_ini)} a {formatarData(c.venc_fim)}</p>}
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs md:table-cell">{c.fil_min}–{c.fil_max}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.qtd_trier}</TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{c.qtd_dda}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-emerald-700">{pct(c.pct_bateu)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">{rc.soTrier ?? 0}</TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">{rc.soDDA ?? 0}</TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground xl:table-cell">{c.quem?.nome ?? "robô"}</TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </section>
    </>
  );
}
