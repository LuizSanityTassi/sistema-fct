// Resultado de cada vendedor de uma filial: venda, participação, meta do vendedor, atendimentos, ticket, unidades por sacola,
// alta rentabilidade e gen+sim (grupos do Trier do mês), CRM do Bunker, tele-entrega e CMV. O gerente abre direto na loja dele
// (e só vê as que são dele: regra das tabelas); os outros escolhem a filial ou chegam pela Venda por filial.
import Link from "next/link";
import { ArrowLeft, Headset, Users } from "lucide-react";
import { cn } from "cn";
import { SelectNativo } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio } from "@/components/layout/painel";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso, podeAbrir } from "@/lib/auth/session";
import { crmPorVendedor, indiceCrm, somarCrm } from "@/lib/data/crm";
import { COR_SITUACAO, metaQueVale, metasIndicadoresDoMes, situacaoMeta, type IndicadorMeta } from "@/lib/data/metas-indicadores";
import { chaveMetaVendedor, diasSemVendas, ehTele, faixasDeDias, metasDoMes, ultimoDiaVendas, vendasPorFilial } from "@/lib/data/vendas";
import { vendedoresDaFilial, type VendedorDaFilial } from "@/lib/data/vendas-vendedores";
import { formatarData } from "@/lib/formatos";
import { ehChaveDe } from "@/lib/validacao/parametros";
import { AtualizaSozinho } from "../../atualiza-sozinho";
import { Aviso } from "@/components/layout/aviso";
import { AbasVendas, AvisoDiasFaltando, decimal, inteiro, moeda, pct } from "../../comum";
import { formatarIndicador } from "../../metas-indicadores-cartoes";
import { MiniKpi } from "../../painel-visual";
import { CamposPeriodo, lerPeriodoVendas } from "../../periodo";

export const metadata = { title: "Resultado por vendedor" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Linha = VendedorDaFilial & { ticket: number | null; sacola: number | null; pctAlta: number | null; pctGenSim: number | null; crm: number | null; cmv: number | null; meta: number | null; pctMeta: number | null };

const ORDENS = {
  venda: { rotulo: "Venda", valor: (l: Linha) => l.venda },
  atendimentos: { rotulo: "Nº de atendimentos", valor: (l: Linha) => l.atendimentos },
  ticket: { rotulo: "Ticket médio", valor: (l: Linha) => l.ticket ?? -1 },
  sacola: { rotulo: "Unidades por sacola", valor: (l: Linha) => l.sacola ?? -1 },
  alta: { rotulo: "% alta rentabilidade", valor: (l: Linha) => l.pctAlta ?? -1 },
  gensim: { rotulo: "% genérico + similar", valor: (l: Linha) => l.pctGenSim ?? -1 },
  crm: { rotulo: "% CRM (fidelização)", valor: (l: Linha) => l.crm ?? -1 },
  meta: { rotulo: "% da meta", valor: (l: Linha) => l.pctMeta ?? -1 },
  cmv: { rotulo: "Menor CMV", valor: (l: Linha) => -(l.cmv ?? 999) },
} as const;
type Ordem = keyof typeof ORDENS;

const div = (a: number | null, b: number | null, vezes = 1) => (a === null || !b ? null : (a / b) * vezes);

export default async function VendedoresDaFilialPage({ searchParams }: PageProps<"/vendas/filiais/vendedores">) {
  const [sessao, sp, ultimo] = await Promise.all([exigirAcesso("/vendas/filiais/vendedores"), searchParams, ultimoDiaVendas()]);
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k] : "");
  const periodo = lerPeriodoVendas(sp, ultimo.dia);
  const { de, ate } = periodo;
  const doMes = periodo.ver === "mes";
  const id = UUID.test(s("filial")) ? s("filial") : sessao.papel === "gerente" ? (sessao.branchId ?? "") : "";
  const ordem: Ordem = ehChaveDe(ORDENS, s("ordem")) ? (s("ordem") as Ordem) : "venda";
  const qsPeriodo = `ver=${periodo.ver}&mes=${periodo.mes}&de=${de}&ate=${ate}`;

  const vazio = () => Promise.resolve(new Map<string, number>());
  const [todas, dados, crm, metas, metasInd, faltam] = await Promise.all([
    vendasPorFilial(de, ate),
    id ? vendedoresDaFilial(id, de, ate, doMes ? `${periodo.mes}-01` : null) : Promise.resolve({ vendedores: [], gruposLidoAte: null }),
    id ? crmPorVendedor(de, ate) : Promise.resolve([]),
    doMes && id ? metasDoMes(`${periodo.mes}-01`) : vazio(),
    doMes && id ? metasIndicadoresDoMes(`${periodo.mes}-01`) : vazio(),
    diasSemVendas(de, ate),
  ]);
  const lojas = todas.filter((l) => !ehTele(l)).sort((a, b) => a.codigo.localeCompare(b.codigo));
  const filial = lojas.find((l) => l.branchId === id) ?? null;

  // CRM do Bunker desta filial, por código de vendedor (o mesmo código do Trier)
  const crmFilial = crm.filter((c) => c.branchId === id);
  const crmDe = new Map(crmFilial.filter((c) => c.vendedorCodigo).map((c) => [Number(c.vendedorCodigo), indiceCrm(c)]));
  // venda do CRM que veio sem o código do vendedor: não entra em ninguém, então o % CRM de cada um conta só parte das vendas
  const pctSemVendedor = div(crmFilial.filter((c) => !c.vendedorCodigo).reduce((s, c) => s + c.vendas, 0), somarCrm(crmFilial).vendas, 100) ?? 0;
  const linhas: Linha[] = dados.vendedores
    .map((v) => {
      const meta = metas.get(chaveMetaVendedor(v.codigo)) ?? null;
      return {
        ...v,
        ticket: div(v.venda, v.atendimentos),
        sacola: div(v.unidades, v.atendimentos),
        pctAlta: div(v.altaRent, v.vendaGrupos, 100),
        pctGenSim: div(v.genSim, v.vendaGrupos, 100),
        crm: crmDe.get(v.codigo) ?? null,
        cmv: div(v.custo, v.venda, 100),
        meta,
        pctMeta: div(v.venda, meta, 100),
      };
    })
    .sort((a, b) => ORDENS[ordem].valor(b) - ORDENS[ordem].valor(a) || b.venda - a.venda);

  const soma = (f: (l: Linha) => number | null) => (linhas.some((l) => f(l) !== null) ? linhas.reduce((t, l) => t + (f(l) ?? 0), 0) : null);
  const t = {
    venda: soma((l) => l.venda) ?? 0,
    atendimentos: soma((l) => l.atendimentos) ?? 0,
    custo: soma((l) => l.custo) ?? 0,
    teleVenda: soma((l) => l.teleVenda) ?? 0,
    unidades: soma((l) => l.unidades),
    vendaGrupos: soma((l) => l.vendaGrupos),
    altaRent: soma((l) => l.altaRent),
    genSim: soma((l) => l.genSim),
    meta: soma((l) => l.meta),
  };
  const tot = {
    ticket: div(t.venda, t.atendimentos),
    sacola: div(t.unidades, t.atendimentos),
    pctAlta: div(t.altaRent, t.vendaGrupos, 100),
    pctGenSim: div(t.genSim, t.vendaGrupos, 100),
    crm: crmFilial.length ? indiceCrm(somarCrm(crmFilial)) : null,
    cmv: div(t.custo, t.venda, 100),
  };
  const temMeta = linhas.some((l) => l.meta !== null);
  const comVenda = linhas.filter((l) => l.venda > 0).length;
  const temTele = linhas.some((l) => l.tele);
  // a filial no ranking: sem a venda da central de tele-vendas lançada aqui (que conta na linha da central)
  const difRanking = filial ? Math.round((t.venda - filial.venda) * 100) / 100 : 0;

  // as metas dos indicadores da filial (a dela ou, sem meta própria, a da rede) servem de régua para o vendedor
  const ind = (i: IndicadorMeta, real: number | null) => {
    const vale = id ? metaQueVale(metasInd, id, i) : null;
    const sit = vale ? situacaoMeta(real, vale.valor) : null;
    return { className: sit ? COR_SITUACAO[sit] : undefined, title: vale ? `Meta da filial ${formatarIndicador(i, vale.valor)}${vale.daRede ? " (da rede)" : ""}` : undefined };
  };
  const tInd = { ticket: ind("ticket", tot.ticket), sacola: ind("sacola", tot.sacola), alta: ind("alta_rent", tot.pctAlta), crm: ind("crm", tot.crm) };

  return (
    <>
      <PageHeader
        titulo={filial ? `${filial.codigo} ${filial.nome} — resultado por vendedor` : "Resultado por vendedor"}
        descricao="Resultado de cada colaborador na filial: venda, participação, atendimentos, ticket, unidades por sacola, alta rentabilidade (G113), genéricos + similares, CRM (Bunker), tele-entrega e CMV. Números do Trier (relação de vendas por vendedor)."
        acoes={
          podeAbrir(sessao, "/vendas/filiais") && (
            <Link href={`/vendas/filiais?${qsPeriodo}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">
              <ArrowLeft className="size-4" aria-hidden />
              Venda por filial
            </Link>
          )
        }
      />
      <AbasVendas ativa="/vendas/filiais/vendedores" papel={sessao.papel} />
      <AtualizaSozinho />
      <AvisoDiasFaltando faltam={faltam.length} texto={`(${faixasDeDias(faltam)})`} admin={sessao.papel === "admin"} />

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
        <CamposPeriodo p={periodo} rota="/vendas/filiais/vendedores" extra={id ? `&filial=${id}` : ""} />
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Filial</span>
          <SelectNativo name="filial" defaultValue={filial ? id : ""} className="w-56">
            {!filial && <option value="">Escolha a filial…</option>}
            {lojas.map((l) => (
              <option key={l.branchId} value={l.branchId}>
                {l.codigo} {l.nome}
              </option>
            ))}
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Ordenar por</span>
          <SelectNativo name="ordem" defaultValue={ordem} className="w-48">
            {(Object.keys(ORDENS) as Ordem[]).map((o) => (
              <option key={o} value={o}>
                {ORDENS[o].rotulo}
              </option>
            ))}
          </SelectNativo>
        </label>
        <Button type="submit">Pesquisar</Button>
        <p className="ml-auto self-center text-xs text-muted-foreground">
          {periodo.texto}
          {filial && ` · ${comVenda} ${comVenda === 1 ? "vendedor" : "vendedores"}`}
        </p>
      </form>

      {!filial || !linhas.length ? (
        <section className="rounded-xl border bg-card">
          <EstadoVazio
            icone={Users}
            titulo={!filial ? "Escolha a filial" : "Sem venda por vendedor nesse período"}
            descricao={!filial ? podeAbrir(sessao, "/vendas/filiais") ? "Escolha a filial acima ou clique no nome dela na Venda por filial." : "Escolha a filial acima. Se ela não aparece, não há venda dela nesse período." : "O robô traz a relação de vendas por vendedor do Trier junto com as vendas. Escolha outro período."}
          />
        </section>
      ) : (
        <>
          {pctSemVendedor >= 5 && (
            <Aviso tom="atencao" className="mb-4">
              <strong className="font-semibold">CRM por vendedor incompleto:</strong> {pct(pctSemVendedor, 0)} das vendas desta filial vieram do Bunker sem o vendedor. O % CRM de cada um conta só o resto; o total da filial está completo.
            </Aviso>
          )}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <MiniKpi rotulo="Venda dos vendedores" valor={moeda(t.venda)} detalhe={`${comVenda} ${comVenda === 1 ? "vendedor" : "vendedores"} · ${inteiro(t.atendimentos)} atendimentos`} />
            <MiniKpi rotulo="Ticket médio" valor={<span className={tInd.ticket.className}>{moeda(tot.ticket)}</span>} detalhe={tInd.ticket.title} />
            <MiniKpi rotulo="Unidades por sacola" valor={<span className={tInd.sacola.className}>{doMes ? decimal(tot.sacola) : "—"}</span>} detalhe={doMes ? tInd.sacola.title : "só na visão do mês"} />
            <MiniKpi rotulo="Alta rentabilidade" valor={<span className={tInd.alta.className}>{doMes ? pct(tot.pctAlta, 1) : "—"}</span>} detalhe={doMes ? (t.altaRent === null ? undefined : moeda(t.altaRent)) : "só na visão do mês"} />
            <MiniKpi rotulo="Genéricos + similares" valor={doMes ? pct(tot.pctGenSim, 1) : "—"} detalhe={doMes ? (t.genSim === null ? undefined : moeda(t.genSim)) : "só na visão do mês"} />
            <MiniKpi rotulo="CRM (fidelização)" valor={<span className={tInd.crm.className}>{pct(tot.crm, 1)}</span>} detalhe={tInd.crm.title ?? "vendas fidelizadas ÷ vendas (Bunker)"} />
          </div>

          <section className="rounded-xl border bg-card">
            <Table className="text-[13px] [&_td]:px-2 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th]:h-auto [&_th]:px-2 [&_th]:py-2 [&_th]:leading-tight [&_th]:whitespace-normal [&_th:first-child]:pl-4 [&_th:last-child]:pr-4">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">#</TableHead>
                  <TableHead>Vendedor</TableHead>
                  <TableHead className="text-right">Venda R$</TableHead>
                  <TableHead className="text-right">% da loja</TableHead>
                  {temMeta && <TableHead className="text-right">Meta</TableHead>}
                  {temMeta && <TableHead className="text-right">% meta</TableHead>}
                  <TableHead className="text-right">Nº atend.</TableHead>
                  <TableHead className="text-right">Ticket médio</TableHead>
                  {doMes && <TableHead className="text-right">Unid. vendidas</TableHead>}
                  {doMes && <TableHead className="text-right">Unid. sacola</TableHead>}
                  {doMes && <TableHead className="text-right" title="Grupo 113 do Trier (Alta Rentabilidade): parte da venda e valor">Alta rentab.</TableHead>}
                  {doMes && <TableHead className="text-right" title="Genéricos (G102) + similares (G103): parte da venda e valor">Gen + sim</TableHead>}
                  <TableHead className="text-right" title="Índice de fidelização do Bunker: vendas fidelizadas ÷ vendas">% CRM</TableHead>
                  <TableHead className="text-right" title="Vendas tele-entrega do vendedor nesta filial">Tele R$</TableHead>
                  <TableHead className="text-right">CMV</TableHead>
                  <TableHead className="text-right">Dias</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {linhas.map((l, i) => {
                  const [mTicket, mSacola, mAlta, mCrm] = [ind("ticket", l.ticket), ind("sacola", l.sacola), ind("alta_rent", l.pctAlta), ind("crm", l.crm)];
                  return (
                    <TableRow key={l.codigo} className={cn(l.tele && "bg-sky-50/70 dark:bg-sky-950/30")}>
                      <TableCell className="text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}º</TableCell>
                      <TableCell>
                        <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                          {l.tele && <Headset className="size-3.5 text-sky-600" aria-label="equipe de tele-vendas" />}
                          {l.nome}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          cód. {l.codigo}
                          {l.tele && " · equipe de tele-vendas"}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{moeda(l.venda)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{pct(div(l.venda, t.venda, 100), 1)}</TableCell>
                      {temMeta && <TableCell className="text-right tabular-nums text-muted-foreground">{moeda(l.meta)}</TableCell>}
                      {temMeta && (
                        <TableCell className={cn("text-right tabular-nums", (l.pctMeta ?? 0) >= 100 && "font-semibold text-emerald-700")} title="venda nesta filial ÷ meta do vendedor">
                          {pct(l.pctMeta, 1)}
                        </TableCell>
                      )}
                      <TableCell className="text-right tabular-nums">{inteiro(l.atendimentos)}</TableCell>
                      <TableCell title={mTicket.title} className={cn("text-right tabular-nums", mTicket.className)}>
                        {moeda(l.ticket)}
                      </TableCell>
                      {doMes && <TableCell className="text-right tabular-nums">{inteiro(l.unidades)}</TableCell>}
                      {doMes && (
                        <TableCell title={mSacola.title} className={cn("text-right tabular-nums", mSacola.className)}>
                          {decimal(l.sacola)}
                        </TableCell>
                      )}
                      {doMes && (
                        <TableCell title={mAlta.title} className={cn("text-right tabular-nums", mAlta.className)}>
                          {pct(l.pctAlta, 1)}
                          {l.altaRent !== null && <span className="block text-[11px] font-normal text-muted-foreground">{moeda(l.altaRent)}</span>}
                        </TableCell>
                      )}
                      {doMes && (
                        <TableCell className="text-right tabular-nums">
                          {pct(l.pctGenSim, 1)}
                          {l.genSim !== null && <span className="block text-[11px] text-muted-foreground">{moeda(l.genSim)}</span>}
                        </TableCell>
                      )}
                      <TableCell title={mCrm.title} className={cn("text-right tabular-nums", mCrm.className)}>
                        {pct(l.crm, 1)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{l.teleVenda ? moeda(l.teleVenda) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(l.cmv)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{l.dias}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow className="font-semibold">
                  <TableCell />
                  <TableCell>Total da filial</TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(t.venda)}</TableCell>
                  <TableCell className="text-right tabular-nums">100%</TableCell>
                  {temMeta && <TableCell className="text-right tabular-nums">{moeda(t.meta)}</TableCell>}
                  {temMeta && <TableCell />}
                  <TableCell className="text-right tabular-nums">{inteiro(t.atendimentos)}</TableCell>
                  <TableCell title={tInd.ticket.title} className={cn("text-right tabular-nums", tInd.ticket.className)}>
                    {moeda(tot.ticket)}
                  </TableCell>
                  {doMes && <TableCell className="text-right tabular-nums">{inteiro(t.unidades)}</TableCell>}
                  {doMes && (
                    <TableCell title={tInd.sacola.title} className={cn("text-right tabular-nums", tInd.sacola.className)}>
                      {decimal(tot.sacola)}
                    </TableCell>
                  )}
                  {doMes && (
                    <TableCell title={tInd.alta.title} className={cn("text-right tabular-nums", tInd.alta.className)}>
                      {pct(tot.pctAlta, 1)}
                      {t.altaRent !== null && <span className="block text-[11px] font-normal text-muted-foreground">{moeda(t.altaRent)}</span>}
                    </TableCell>
                  )}
                  {doMes && (
                    <TableCell className="text-right tabular-nums">
                      {pct(tot.pctGenSim, 1)}
                      {t.genSim !== null && <span className="block text-[11px] font-normal text-muted-foreground">{moeda(t.genSim)}</span>}
                    </TableCell>
                  )}
                  <TableCell title={tInd.crm.title} className={cn("text-right tabular-nums", tInd.crm.className)}>
                    {pct(tot.crm, 1)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(t.teleVenda)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(tot.cmv)}</TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </section>

          <p className="mt-2 text-xs text-muted-foreground">
            Venda e atendimentos da relação de vendas por vendedor do Trier. % da loja = parte da venda dos vendedores. Ticket médio = venda ÷ atendimentos. CMV = custo ÷ venda. Tele R$ = vendas tele-entrega do próprio vendedor nesta filial. % CRM = índice de fidelização do Bunker (vendas fidelizadas ÷ vendas, até o último dia enviado).
            {doMes && ` Unid. vendidas, unid. sacola, alta rentab. (G113) e gen + sim (G102 e G103) vêm dos grupos do Trier do mês${dados.gruposLidoAte ? `, lidos até ${formatarData(dados.gruposLidoAte)}` : ""}.`}
            {!doMes && " Unidades por sacola, alta rentabilidade e gen + sim por vendedor só na visão do mês: o Trier não manda por dia."}
            {" "}Ticket, sacola, alta rentab. e CRM ficam verdes quando batem a meta da filial (ou, sem meta própria, a da rede), âmbar a menos de 5% e vermelhos abaixo.
            {temMeta && " % meta = venda nesta filial ÷ meta do vendedor no mês."}
            {temTele && " Em azul, vendedores da equipe de tele-vendas que venderam por esta filial."}
            {Math.abs(difRanking) >= 1 && (
              <>
                {" "}
                {podeAbrir(sessao, "/vendas/filiais") ? "Na Venda por filial" : "No Painel de vendas"} a loja aparece com {moeda(filial.venda)} ({difRanking > 0 ? `${moeda(difRanking)} a menos` : `${moeda(-difRanking)} a mais`}): {difRanking > 0 ? "a venda da central de tele-vendas lançada aqui conta na linha da central." : "a relação por vendedor do Trier ainda não tem todos os dias do período."}
              </>
            )}
          </p>
        </>
      )}
    </>
  );
}
