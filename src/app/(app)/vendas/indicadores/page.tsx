import Link from "next/link";
import { Boxes, ChartColumnBig, CloudDownload, Gauge, Layers, PackageSearch, Store } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { Sparkline } from "@/components/graficos";
import { DadosAtualizados } from "@/components/layout/dados-atualizados";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel, Variacao, type VariacaoIndicador } from "@/components/layout/painel";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import {
  clickEstoque,
  clickLinhas,
  clickPorLoja,
  clickSerie,
  coberturaDias,
  faltaPct,
  filiaisClick,
  razoesClick,
  somarClick,
  somarEstoque,
  ultimaColetaClick,
  type EstoqueClick,
  type LinhaMixClick,
  type LojaClick,
} from "@/lib/data/click";
import { ehCentralTeleClick } from "@/lib/click/tele";
import { mensagemDoErro } from "@/lib/data/consulta";
import { ABAS_PRODUTOS, contagemProdutosClick } from "@/lib/data/click-produtos";
import { hojeNoBrasil, mesmoDia, ultimoDia } from "@/lib/data/vendas";
import { formatarData, formatarDataHora } from "@/lib/formatos";
import { cn } from "cn";
import { ehMes } from "@/lib/validacao/datas";
import { AbasVendas, decimal, inteiro, moeda, moedaCurta, pct, variacao, variacaoPp } from "../comum";
import { BuscarClick, BuscarProdutosClick } from "./buscar-click";
import { EvolucaoClick, type PontoEvolucao } from "./evolucao";

export const metadata = { title: "Indicadores (Click)" };
// o botão "Buscar do Click agora" roda dentro da página
export const maxDuration = 300;

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const rotuloMes = (mes: string, ano: "curto" | "longo" = "longo") => `${MESES[Number(mes.slice(5, 7)) - 1]}/${ano === "curto" ? mes.slice(2, 4) : mes.slice(0, 4)}`;
const mesesAntes = (mes: string, k: number) => {
  const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1 - k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
};
const fimDoMes = (mes: string) => `${mes.slice(0, 8)}${String(ultimoDia(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)))).padStart(2, "0")}`;

/** Variação em % como texto colorido (tabelas). */
function DeltaPct({ atual, anterior, inverso = false }: { atual: number | null; anterior: number | null; inverso?: boolean }) {
  if (atual === null || anterior === null || anterior <= 0) return <span className="text-muted-foreground">—</span>;
  const d = ((atual - anterior) / anterior) * 100;
  const bom = d >= 0 !== inverso;
  return <span className={cn("tabular-nums", Math.abs(d) < 0.05 ? "text-muted-foreground" : bom ? "text-emerald-700" : "text-red-700")}>{`${d >= 0 ? "+" : "−"}${decimal(Math.abs(d), 1)}%`}</span>;
}
/** Variação em pontos percentuais como texto colorido. */
function DeltaPp({ atual, anterior, inverso = false }: { atual: number | null; anterior: number | null; inverso?: boolean }) {
  if (atual === null || anterior === null) return <span className="text-muted-foreground">—</span>;
  const d = atual - anterior;
  const bom = d >= 0 !== inverso;
  return <span className={cn("tabular-nums", Math.abs(d) < 0.05 ? "text-muted-foreground" : bom ? "text-emerald-700" : "text-red-700")}>{`${d >= 0 ? "+" : "−"}${decimal(Math.abs(d), 1)}`}</span>;
}

/** Cartão do indicador: número, M (× mês anterior), A (× mesmo mês do ano passado) e a tendência dos últimos meses. */
function Cartao({ rotulo, valor, m, a, serie, dica }: { rotulo: string; valor: React.ReactNode; m: VariacaoIndicador | null; a: VariacaoIndicador | null; serie: number[]; dica?: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-xl border bg-card p-4" title={dica}>
      <p className="rotulo">{rotulo}</p>
      <p className="mt-1.5 numero-sm">{valor}</p>
      <div className="mt-2 grid gap-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="w-3 font-semibold">M</span>
          {m ? <Variacao v={m} /> : <span>sem base</span>}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 font-semibold">A</span>
          {a ? <Variacao v={a} /> : <span>sem base</span>}
        </span>
      </div>
      {serie.length > 1 && (
        <div className="mt-auto pt-3">
          <Sparkline valores={serie} className="-mb-1 h-8 w-full text-sky-600" />
        </div>
      )}
    </div>
  );
}

const porFilial = (linhas: LojaClick[]) => new Map(linhas.map((l) => [l.filial, l]));

export default async function IndicadoresClickPage({ searchParams }: PageProps<"/vendas/indicadores">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/vendas/indicadores"), searchParams]);
  const s = (k: string) => (typeof sp[k] === "string" ? sp[k] : "");
  const admin = sessao.papel === "admin";
  // o coordenador só lê a regional dele (0203); o gerente, a(s) loja(s) dele
  const escopo = sessao.papel === "coordenador" ? `regional ${sessao.regional ?? ""}`.trim() : sessao.papel === "gerente" || sessao.papel === "lider_loja" ? "suas lojas" : "rede";
  const hoje = hojeNoBrasil();
  const mesAtual = `${hoje.slice(0, 7)}-01`;
  const loja = /^\d{1,3}$/.test(s("loja")) ? Number(s("loja")) : null;
  // central do televendas (901, 902, 903): a venda da equipe tirada das lojas; sem estoque nem produtos
  const centralTele = ehCentralTeleClick(loja);
  const inicioSerie = mesesAntes(mesAtual, 24);

  const [serie, busca, filiais] = await Promise.all([
    clickSerie(inicioSerie, fimDoMes(mesAtual), loja),
    // não saber quando foi a última busca não impede de ver os números
    ultimaColetaClick().catch((e: unknown) => void console.error("[indicadores] última busca:", mensagemDoErro(e))),
    filiaisClick(),
  ]);
  const coleta = busca?.boa;
  const meses = serie.filter((p) => p.venda > 0).map((p) => p.mes);
  const pedido = ehMes(s("mes")) ? `${s("mes")}-01` : "";
  const mes = pedido && meses.includes(pedido) ? pedido : (meses.at(-1) ?? mesAtual);
  const doMes = serie.find((p) => p.mes === mes);
  const parcial = mes === mesAtual;
  const ate = doMes?.ultimoDia ?? (parcial ? hoje : fimDoMes(mes));
  // mês fechado: mês inteiro contra mês inteiro; mês em andamento: os mesmos dias (1 a D) nos dois lados
  const mesM = mesesAntes(mes, 1);
  const mesA = mesesAntes(mes, 12);
  const ateM = parcial ? mesmoDia(ate, 1) : fimDoMes(mesM);
  const ateA = parcial ? mesmoDia(ate, 12) : fimDoMes(mesA);

  const [lojasAtual, lojasM, lojasA, linhas, linhasM, linhasA, estFilial, estLinha, estCurva, estFaixa, contProdutos] = await Promise.all([
    clickPorLoja(mes, ate),
    clickPorLoja(mesM, ateM),
    clickPorLoja(mesA, ateA),
    clickLinhas(mes, loja),
    clickLinhas(mesM, loja),
    clickLinhas(mesA, loja),
    clickEstoque("filial", loja),
    clickEstoque("linha", loja),
    clickEstoque("curva", loja),
    clickEstoque("faixa", loja),
    centralTele ? Promise.resolve(null) : contagemProdutosClick(loja, mesAtual).catch(() => null),
  ]);
  const filtrar = (ls: LojaClick[]) => (loja === null ? ls : ls.filter((l) => l.filial === loja));
  const tot = razoesClick(somarClick(filtrar(lojasAtual)));
  const totM = razoesClick(somarClick(filtrar(lojasM)));
  const totA = razoesClick(somarClick(filtrar(lojasA)));
  const mapaM = porFilial(lojasM);
  const mapaA = porFilial(lojasA);
  const nomeLoja = (f: number) => filiais.get(f)?.nome ?? `Filial ${f}`;
  const codLoja = (f: number) => filiais.get(f)?.codigo ?? `F${String(f).padStart(3, "0")}`;
  const opcoesLoja = [...new Set([...lojasAtual.map((l) => l.filial), ...estFilial.map((e) => e.filial).filter((f): f is number => f !== null)])].sort((x, y) => x - y);

  // tendência dos cartões: os 13 últimos meses fechados + o escolhido (mês parcial fica de fora para não "cair")
  const ultimos = serie.filter((p) => p.mes <= mes && (p.mes !== mesAtual || mes === mesAtual)).slice(-13);
  const tendencia = (f: (r: ReturnType<typeof razoesClick>) => number | null) => ultimos.filter((p) => p.mes !== mesAtual).map((p) => f(razoesClick(p))).filter((v): v is number => v !== null);
  const rM = rotuloMes(mesM);
  const rA = rotuloMes(mesA);
  const dias = parcial ? ` (1 a ${Number(ate.slice(8, 10))})` : "";

  const pontos: PontoEvolucao[] = serie.map((p) => ({ mes: p.mes, rotulo: rotuloMes(p.mes, "curto"), venda: p.venda, margemPct: razoesClick(p).margemPct, parcial: p.mes === mesAtual }));

  const lojasOrdenadas = filtrar(lojasAtual).sort((x, y) => y.venda - x.venda);
  const totalLojas = somarClick(lojasOrdenadas);

  const vendaLinhas = linhas.reduce((t, l) => t + l.venda, 0);
  const vendaLinhasM = linhasM.reduce((t, l) => t + l.venda, 0);
  const vendaLinhasA = linhasA.reduce((t, l) => t + l.venda, 0);
  const mapaLinhaM = new Map(linhasM.map((l) => [l.linha, l]));
  const mapaLinhaA = new Map(linhasA.map((l) => [l.linha, l]));
  const part = (l: LinhaMixClick | undefined, total: number) => (l && total > 0 ? (l.venda / total) * 100 : null);
  const mg = (l: LinhaMixClick | undefined) => (l && l.venda > 0 ? (l.margem / l.venda) * 100 : null);
  const ds = (l: { venda: number; desconto: number }) => (l.venda + l.desconto > 0 ? (l.desconto / (l.venda + l.desconto)) * 100 : null);

  const est = somarEstoque(estFilial);
  const dataFoto = estFilial.map((e) => e.dataFoto).filter(Boolean).sort().at(-1) ?? null;
  const cobertura = coberturaDias(est);
  const falta = faltaPct(est);

  const q = (extra: Record<string, string>) => `/vendas/indicadores?${new URLSearchParams({ mes: mes.slice(0, 7), ...(loja !== null ? { loja: String(loja) } : {}), ...extra }).toString()}`;

  if (!meses.length && !estFilial.length) {
    return (
      <>
        <PageHeader eyebrow="Vendas" titulo="Indicadores (Click)" descricao="Venda, clientes, margem, mix por linha e estoque, mês a mês, com os números do Click." />
        <AbasVendas ativa="/vendas/indicadores" papel={sessao.papel} />
        <section className="rounded-xl border bg-card">
          <EstadoVazio
            icone={Gauge}
            titulo="Ainda não há dados do Click"
            descricao={
              admin ? "Cadastre o usuário do Click em Configurações → Integrações → Click e clique em “Salvar e testar”. Depois busque aqui embaixo (ou espere o robô de amanhã de manhã)." : "O robô do Click ainda não trouxe os números. Volte mais tarde."
            }
            acao={
              admin ? (
                <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/configuracoes/integracoes#click" />}>
                  Abrir Integrações
                </Button>
              ) : undefined
            }
          />
        </section>
        {admin && (
          <Painel className="mt-6" titulo="Buscar do Click" icone={CloudDownload} descricao="A primeira busca traz os últimos 25 meses e a foto do estoque; se o tempo acabar, clique de novo que continua de onde parou.">
            <div className="px-5 pb-5">
              <BuscarClick />
            </div>
          </Painel>
        )}
      </>
    );
  }

  const colunasEstoque = (titulo: string, rotuloChave: string, linhasEst: EstoqueClick[], rotular: (e: EstoqueClick) => React.ReactNode, ordenar: (x: EstoqueClick, y: EstoqueClick) => number) => {
    const ordenadas = [...linhasEst].sort(ordenar);
    const t = somarEstoque(ordenadas);
    return (
      <Painel titulo={titulo}>
        <Table className="text-[13px] [&_td]:px-2 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th]:px-2 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4">
          <TableHeader>
            <TableRow>
              <TableHead>{rotuloChave}</TableHead>
              <TableHead className="text-right">Estoque</TableHead>
              <TableHead className="text-right">% est.</TableHead>
              <TableHead className="hidden text-right md:table-cell">Demanda 30d</TableHead>
              <TableHead className="text-right">Cobertura</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Excesso</TableHead>
              <TableHead className="text-right">Falta %</TableHead>
              <TableHead className="hidden text-right lg:table-cell">Perda</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ordenadas.map((e) => (
              <TableRow key={`${e.chave}-${e.filial ?? ""}`}>
                <TableCell>{rotular(e)}</TableCell>
                <TableCell className="text-right tabular-nums">{moedaCurta(e.estoque)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{pct(t.estoque > 0 ? (e.estoque / t.estoque) * 100 : null, 1)}</TableCell>
                <TableCell className="hidden text-right tabular-nums md:table-cell">{moedaCurta(e.demanda)}</TableCell>
                <TableCell className="text-right tabular-nums">{coberturaDias(e) === null ? "—" : `${decimal(coberturaDias(e), 0)} d`}</TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">{moedaCurta(e.excesso)}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(faltaPct(e), 1)}</TableCell>
                <TableCell className="hidden text-right tabular-nums lg:table-cell">{moedaCurta(e.perda)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow className="font-semibold">
              <TableCell>Total</TableCell>
              <TableCell className="text-right tabular-nums">{moedaCurta(t.estoque)}</TableCell>
              <TableCell className="text-right tabular-nums">100%</TableCell>
              <TableCell className="hidden text-right tabular-nums md:table-cell">{moedaCurta(t.demanda)}</TableCell>
              <TableCell className="text-right tabular-nums">{coberturaDias(t) === null ? "—" : `${decimal(coberturaDias(t), 0)} d`}</TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">{moedaCurta(t.excesso)}</TableCell>
              <TableCell className="text-right tabular-nums">{pct(faltaPct(t), 1)}</TableCell>
              <TableCell className="hidden text-right tabular-nums lg:table-cell">{moedaCurta(t.perda)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </Painel>
    );
  };

  return (
    <>
      <PageHeader
        eyebrow="Vendas"
        titulo="Indicadores (Click)"
        descricao="Venda, clientes, ticket, margem, aproveitamento, desconto, mix por linha e estoque, com os números do Click (os mesmos do Trier). M = contra o mês anterior; A = contra o mesmo mês do ano passado."
      />
      <AbasVendas ativa="/vendas/indicadores" papel={sessao.papel} />

      <DadosAtualizados fontes={["click-indicadores"]} />

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Mês</span>
          <SelectNativo name="mes" defaultValue={mes.slice(0, 7)} className="w-40">
            {[...meses].reverse().map((m) => (
              <option key={m} value={m.slice(0, 7)}>
                {rotuloMes(m)}
                {m === mesAtual ? " (parcial)" : ""}
              </option>
            ))}
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Loja</span>
          <SelectNativo name="loja" defaultValue={loja === null ? "" : String(loja)} className="w-64">
            <option value="">Todas</option>
            {opcoesLoja.map((f) => (
              <option key={f} value={String(f)}>
                {codLoja(f)} · {nomeLoja(f)}
              </option>
            ))}
          </SelectNativo>
        </label>
        <Button type="submit">Pesquisar</Button>
        <p className="ml-auto self-center text-right text-xs text-muted-foreground">
          {coleta?.terminado_em ? <>Atualizado em {formatarDataHora(coleta.terminado_em)}</> : busca ? "Ainda sem busca do robô" : "Não consegui ver quando foi a última busca"}
          {coleta?.carga_click && <> · carga do Click {formatarDataHora(coleta.carga_click)}</>}
        </p>
      </form>

      {busca?.falha && (
        <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong className="font-semibold">A busca mais recente no Click não deu certo</strong> ({formatarDataHora(busca.falha.em)}): {busca.falha.mensagem.replace(/\.$/, "")}. {coleta?.terminado_em ? <>Os números abaixo são os da busca de {formatarDataHora(coleta.terminado_em)}.</> : null}
        </div>
      )}

      {parcial && (
        <div role="status" className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          <strong className="font-semibold">Mês parcial:</strong> {rotuloMes(mes)} até {formatarData(ate)}. As comparações usam os mesmos dias{dias}: M = {rM}, A = {rA}.
        </div>
      )}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Cartao rotulo="Venda" valor={moedaCurta(tot.venda)} dica={moeda(tot.venda)} m={variacao(tot.venda, totM.venda, rM + dias)} a={variacao(tot.venda, totA.venda, rA + dias)} serie={tendencia((r) => r.venda)} />
        <Cartao rotulo="Clientes" valor={inteiro(tot.clientes)} m={variacao(tot.clientes, totM.clientes, rM + dias)} a={variacao(tot.clientes, totA.clientes, rA + dias)} serie={tendencia((r) => r.clientes)} />
        <Cartao rotulo="Ticket médio" valor={moeda(tot.ticket)} m={variacao(tot.ticket, totM.ticket, rM)} a={variacao(tot.ticket, totA.ticket, rA)} serie={tendencia((r) => r.ticket)} />
        <Cartao rotulo="Margem" valor={pct(tot.margemPct, 2)} dica="Margem bruta ÷ venda líquida" m={variacaoPp(tot.margemPct, totM.margemPct, rM)} a={variacaoPp(tot.margemPct, totA.margemPct, rA)} serie={tendencia((r) => r.margemPct)} />
        <Cartao rotulo="Itens por cliente" valor={decimal(tot.itensCliente, 2)} m={variacao(tot.itensCliente, totM.itensCliente, rM)} a={variacao(tot.itensCliente, totA.itensCliente, rA)} serie={tendencia((r) => r.itensCliente)} />
        <Cartao rotulo="Aproveitamento" valor={pct(tot.aprovPct, 1)} dica="Aproveitamento do Painel de Bordo do Click, ponderado pelos clientes" m={variacaoPp(tot.aprovPct, totM.aprovPct, rM)} a={variacaoPp(tot.aprovPct, totA.aprovPct, rA)} serie={tendencia((r) => r.aprovPct)} />
        <Cartao rotulo="Desconto" valor={pct(tot.descontoPct, 2)} dica="Desconto sobre o preço cheio (PMC): desconto ÷ (venda + desconto)" m={variacaoPp(tot.descontoPct, totM.descontoPct, rM, true)} a={variacaoPp(tot.descontoPct, totA.descontoPct, rA, true)} serie={tendencia((r) => r.descontoPct)} />
      </div>

      <Painel className="mb-6" titulo={`Evolução — ${loja === null ? escopo :`${codLoja(loja)} ${nomeLoja(loja)}`}, últimos 24 meses`} icone={ChartColumnBig} descricao="Colunas: venda do mês. Linha: margem %. O mês em andamento aparece mais claro.">
        <div className="px-5 pb-5">{pontos.length ? <EvolucaoClick pontos={pontos} selecionado={mes} /> : <p className="text-sm text-muted-foreground">Sem meses ainda.</p>}</div>
      </Painel>

      <Painel className="mb-6" titulo={`Lojas — ${rotuloMes(mes)}${dias}`} icone={Store} descricao={`Clique na loja para ver só ela. A venda do televendas sai da loja onde foi lançada e aparece na central do tele (TLV), como nas Vendas. M = ${rM}${dias}; A = ${rA}${dias}.`}>
        {lojasOrdenadas.length ? (
          <Table className="text-[13px] [&_td]:px-2 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th]:px-2 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Loja</TableHead>
                <TableHead className="text-right">Venda</TableHead>
                <TableHead className="text-right">M</TableHead>
                <TableHead className="text-right">A</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Clientes</TableHead>
                <TableHead className="hidden text-right md:table-cell">Ticket</TableHead>
                <TableHead className="text-right">Margem</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Itens/cli.</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Aprov.</TableHead>
                <TableHead className="hidden text-right md:table-cell">Desc.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lojasOrdenadas.map((l, i) => {
                const r = razoesClick(l);
                const rm = mapaM.get(l.filial);
                const ra = mapaA.get(l.filial);
                return (
                  <TableRow key={l.filial}>
                    <TableCell className="text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}º</TableCell>
                    <TableCell>
                      <Link href={q({ loja: String(l.filial) })} className="hover:underline">
                        <span className="font-mono text-xs">{codLoja(l.filial)}</span> <span className="text-sm">{nomeLoja(l.filial)}</span>
                      </Link>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{moeda(l.venda)}</TableCell>
                    <TableCell className="text-right">
                      <DeltaPct atual={l.venda} anterior={rm?.venda ?? null} />
                    </TableCell>
                    <TableCell className="text-right">
                      <DeltaPct atual={l.venda} anterior={ra?.venda ?? null} />
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums sm:table-cell">{inteiro(l.clientes)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{moeda(r.ticket)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pct(r.margemPct, 1)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">{decimal(r.itensCliente, 2)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">{pct(r.aprovPct, 1)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{pct(r.descontoPct, 1)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            {lojasOrdenadas.length > 1 && (
              <TableFooter>
                <TableRow className="font-semibold">
                  <TableCell />
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{moeda(totalLojas.venda)}</TableCell>
                  <TableCell className="text-right">
                    <DeltaPct atual={tot.venda} anterior={totM.venda} />
                  </TableCell>
                  <TableCell className="text-right">
                    <DeltaPct atual={tot.venda} anterior={totA.venda} />
                  </TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{inteiro(tot.clientes)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums md:table-cell">{moeda(tot.ticket)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pct(tot.margemPct, 1)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums lg:table-cell">{decimal(tot.itensCliente, 2)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums lg:table-cell">{pct(tot.aprovPct, 1)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums md:table-cell">{pct(tot.descontoPct, 1)}</TableCell>
                </TableRow>
              </TableFooter>
            )}
          </Table>
        ) : (
          <EstadoVazio compacto titulo="Sem venda nesse mês" />
        )}
        {loja !== null && (
          <p className="px-5 py-3 text-xs">
            <Link href={`/vendas/indicadores?mes=${mes.slice(0, 7)}`} className="font-medium underline">
              Ver todas as lojas
            </Link>
          </p>
        )}
      </Painel>

      <Painel
        className="mb-6"
        titulo={`Mix por linha — ${rotuloMes(mes)}`}
        icone={Layers}
        descricao={`Participação de cada linha na venda e a margem. As diferenças estão em pontos percentuais: M = ${rM}, A = ${rA}${parcial ? " (meses inteiros; o mês atual ainda é parcial)" : ""}.`}
      >
        {linhas.length ? (
          <Table className="text-[13px] [&_td]:px-2 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th]:px-2 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4">
            <TableHeader>
              <TableRow>
                <TableHead>Linha</TableHead>
                <TableHead className="text-right">Venda</TableHead>
                <TableHead className="text-right">Part.</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Part. M</TableHead>
                <TableHead className="hidden text-right md:table-cell">Part. A</TableHead>
                <TableHead className="text-right">Margem</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Margem M</TableHead>
                <TableHead className="hidden text-right md:table-cell">Margem A</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Desc.</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Itens</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...linhas]
                .sort((x, y) => y.venda - x.venda)
                .map((l) => {
                  const lm = mapaLinhaM.get(l.linha);
                  const la = mapaLinhaA.get(l.linha);
                  return (
                    <TableRow key={l.linha}>
                      <TableCell>{l.linha}</TableCell>
                      <TableCell className="text-right tabular-nums">{moeda(l.venda)}</TableCell>
                      <TableCell className="text-right tabular-nums">{pct(part(l, vendaLinhas), 1)}</TableCell>
                      <TableCell className="hidden text-right sm:table-cell">
                        <DeltaPp atual={part(l, vendaLinhas)} anterior={part(lm, vendaLinhasM)} />
                      </TableCell>
                      <TableCell className="hidden text-right md:table-cell">
                        <DeltaPp atual={part(l, vendaLinhas)} anterior={part(la, vendaLinhasA)} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{pct(mg(l), 1)}</TableCell>
                      <TableCell className="hidden text-right sm:table-cell">
                        <DeltaPp atual={mg(l)} anterior={mg(lm)} />
                      </TableCell>
                      <TableCell className="hidden text-right md:table-cell">
                        <DeltaPp atual={mg(l)} anterior={mg(la)} />
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">{pct(ds(l), 1)}</TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">{inteiro(l.itens)}</TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
            <TableFooter>
              <TableRow className="font-semibold">
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{moeda(vendaLinhas)}</TableCell>
                <TableCell className="text-right tabular-nums">100%</TableCell>
                <TableCell className="hidden sm:table-cell" />
                <TableCell className="hidden md:table-cell" />
                <TableCell className="text-right tabular-nums">{pct(vendaLinhas > 0 ? (linhas.reduce((t, l) => t + l.margem, 0) / vendaLinhas) * 100 : null, 1)}</TableCell>
                <TableCell className="hidden sm:table-cell" />
                <TableCell className="hidden md:table-cell" />
                <TableCell className="hidden text-right tabular-nums lg:table-cell">{pct(ds({ venda: vendaLinhas, desconto: linhas.reduce((t, l) => t + l.desconto, 0) }), 1)}</TableCell>
                <TableCell className="hidden text-right tabular-nums lg:table-cell">{inteiro(linhas.reduce((t, l) => t + l.itens, 0))}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        ) : (
          <EstadoVazio compacto titulo="Sem mix por linha nesse mês" />
        )}
      </Painel>

      {centralTele ? (
        <div role="status" className="mb-6 rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
          {codLoja(loja as number)} é a central do televendas: a venda dos vendedores da equipe, tirada das lojas onde foi lançada (de setembro/2026 em diante). Não tem estoque nem aproveitamento próprios (o Painel de Bordo do Click não separa por vendedor).
        </div>
      ) : (
      <>
      <section className="mb-6">
        <h2 className="mb-1 flex items-center gap-2 text-base font-semibold">
          <Boxes className="size-4 text-muted-foreground" aria-hidden />
          Estoque{loja !== null ? ` — ${codLoja(loja)} ${nomeLoja(loja)}` : ""}
        </h2>
        <p className="mb-3 text-xs text-muted-foreground">
          Foto do estoque {dataFoto ? `de ${formatarData(dataFoto)}` : "mais recente"} (painel Excesso do Click), a custo. Cobertura = estoque ÷ venda média de 30 dias (demanda) × 30. Falta % = o que deixa de vender por não ter (perda) ÷ demanda.
        </p>
        {estFilial.length ? (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <div className="rounded-xl border bg-card p-4">
                <p className="rotulo">Estoque</p>
                <p className="mt-1.5 numero-sm">{moedaCurta(est.estoque)}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">{inteiro(est.qtd)} unidades</p>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <p className="rotulo">Cobertura</p>
                <p className="mt-1.5 numero-sm">{cobertura === null ? "—" : `${decimal(cobertura, 0)} dias`}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">demanda de 30 dias: {moedaCurta(est.demanda)}</p>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <p className="rotulo">Excesso</p>
                <p className="mt-1.5 numero-sm">{moedaCurta(est.excesso)}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">{pct(est.estoque > 0 ? (est.excesso / est.estoque) * 100 : null, 1)} do estoque</p>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <p className="rotulo">Falta</p>
                <p className="mt-1.5 numero-sm">{pct(falta, 1)}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">perda ÷ demanda</p>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <p className="rotulo">Perda (falta em R$)</p>
                <p className="mt-1.5 numero-sm">{moedaCurta(est.perda)}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">venda que não aconteceu por falta</p>
              </div>
              <div className="rounded-xl border bg-card p-4">
                <p className="rotulo">Demanda 30 dias</p>
                <p className="mt-1.5 numero-sm">{moedaCurta(est.demanda)}</p>
                <p className="mt-1.5 text-xs text-muted-foreground">venda média de 30 dias, a custo</p>
              </div>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              {colunasEstoque("Por curva", "Curva", estCurva, (e) => e.chave || "(sem curva)", (x, y) => x.chave.localeCompare(y.chave, "pt-BR"))}
              {colunasEstoque("Por tempo parado", "Tempo parado", estFaixa, (e) => e.chave || "(sem faixa)", (x, y) => x.chave.localeCompare(y.chave, "pt-BR", { numeric: true }))}
              {loja === null &&
                colunasEstoque(
                  "Por loja",
                  "Loja",
                  estFilial,
                  (e) =>
                    e.filial === null ? (
                      e.chave
                    ) : (
                      <Link href={q({ loja: String(e.filial) })} className="hover:underline">
                        <span className="font-mono text-xs">{codLoja(e.filial)}</span> <span>{nomeLoja(e.filial)}</span>
                      </Link>
                    ),
                  (x, y) => y.estoque - x.estoque,
                )}
              {colunasEstoque("Por linha", "Linha", estLinha, (e) => e.chave || "(sem linha)", (x, y) => y.estoque - x.estoque)}
            </div>
          </>
        ) : (
          <div className="rounded-xl border bg-card">
            <EstadoVazio compacto titulo="Sem foto do estoque ainda" />
          </div>
        )}
      </section>

      <Painel
        className="mb-6"
        titulo={`Produtos${loja !== null ? ` — ${codLoja(loja)} ${nomeLoja(loja)}` : ""}`}
        icone={PackageSearch}
        descricao="As listas produto a produto, como as da NGV: clique para abrir, buscar, ordenar e baixar a planilha."
      >
        {contProdutos?.dataFoto || contProdutos?.vendidos ? (
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-5">
            {ABAS_PRODUTOS.map((a) => {
              const qtd = (contProdutos as unknown as Record<string, number>)[a.chave];
              const valor = a.chave === "falta" ? `perda ${moedaCurta(contProdutos.perda)}` : a.chave === "parados" ? `${moedaCurta(contProdutos.estoqueParado)} parados há +180 dias` : a.chave === "excesso" ? `${moedaCurta(contProdutos.valorExcesso)} em excesso` : a.chave === "margem" ? "no mês atual" : "no mês atual";
              return (
                <Link
                  key={a.chave}
                  href={`/vendas/indicadores/produtos?aba=${a.chave}${loja !== null ? `&loja=${loja}` : ""}`}
                  title={a.dica}
                  className="rounded-xl border bg-card p-4 transition-colors hover:border-primary/40"
                >
                  <p className="rotulo">{a.rotulo}</p>
                  <p className="mt-1.5 numero-sm">{inteiro(qtd)}</p>
                  <p className="mt-1.5 text-xs text-muted-foreground">{valor}</p>
                </Link>
              );
            })}
          </div>
        ) : (
          <EstadoVazio compacto icone={PackageSearch} titulo="O robô ainda não trouxe os produtos" descricao="Ele busca todo dia de manhã, loja por loja." />
        )}
      </Painel>
      </>
      )}

      {admin && (
        <Painel
          titulo="Buscar do Click"
          icone={CloudDownload}
          descricao="Todo dia de manhã (depois da carga da madrugada do Click) o robô busca sozinho o mês atual, o anterior, o que faltar dos últimos 25 meses e a foto do estoque. Use aqui para buscar agora ou refazer meses."
        >
          <div className="space-y-5 px-5 pb-5">
            <BuscarClick />
            <BuscarProdutosClick />
          </div>
        </Painel>
      )}
    </>
  );
}

