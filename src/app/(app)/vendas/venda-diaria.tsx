import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { DadosAtualizados } from "@/components/layout/dados-atualizados";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio } from "@/components/layout/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DIAS_SEMANA, diaDaSemana, diasSemVendas, faixasDeDias, hojeNoBrasil, horaNoBrasil, mesmoDia, somar, somarDias, ultimoDia, type MetricasVendas } from "@/lib/data/vendas";
import { chip } from "@/lib/estilos";
import { formatarData } from "@/lib/formatos";
import type { AppRole } from "@/lib/roles";
import { INICIO_HISTORICO } from "@/lib/vendas/coleta";
import { baseDaComparacao, lerDias, listarDias, MAX_DIAS } from "@/lib/vendas/diaria";
import { AtualizaSozinho } from "./atualiza-sozinho";
import { AbasVendas, AvisoDiasFaltando, decimal, inteiro, moeda } from "./comum";
import type { OpcaoFilialVendas } from "./escolha-filial";
import { EscolhaEscopo, EscolhaVisao, LinkVendedores, parametrosDoEscopo, rotaDiaria, type Escopo } from "./escopo-vendas";
import { Comparacao, MiniKpi, Secao } from "./painel-visual";

const semana = (d: string) => DIAS_SEMANA[diaDaSemana(d)];
const curta = (d: string) => formatarData(d).slice(0, 5);

type Props = {
  papel: AppRole;
  escopo: Escopo;
  rotuloEscopo: string;
  lojas: OpcaoFilialVendas[];
  ultimo: { dia: string; lidoEm: string | null };
  sp: Record<string, string | string[] | undefined>;
  /** venda por dia do escopo (a mesma conta do painel do mês) */
  serie: (de: string, ate: string) => Promise<Map<string, MetricasVendas>>;
};

/** Painel de vendas → Venda diária: um dia só ou de um dia a outro, no escopo do painel (gerente: a loja dele). */
export async function VendaDiaria({ papel, escopo, rotuloEscopo, lojas, ultimo, sp, serie }: Props) {
  const hoje = hojeNoBrasil();
  const ontem = somarDias(hoje, -1);
  const { de, ate, dias, cortado } = lerDias(sp, ultimo.dia);
  const comp = baseDaComparacao({ de, ate }, ontem);
  const [porDia, faltam, faltamBase] = await Promise.all([serie(comp?.baseDe ?? de, ate), diasSemVendas(de, ate), comp ? diasSemVendas(comp.baseDe, comp.baseAte) : Promise.resolve([])]);

  const doPeriodo = (a: string, b: string) => somar(listarDias(a, b).flatMap((d) => porDia.get(d) ?? []));
  const lista = listarDias(de, ate);
  const temVenda = lista.some((d) => porDia.has(d));
  const total = doPeriodo(de, ate);
  // dia que o robô não trouxe, no período ou na base, deixaria a comparação torta: melhor não comparar
  const podeComparar = !!comp && !faltamBase.length && !faltam.length;
  const atual = podeComparar ? doPeriodo(comp.de, comp.ate) : null;
  const antes = podeComparar ? doPeriodo(comp.baseDe, comp.baseAte) : null;
  const umDia = dias === 1;
  const comHoje = ate === hoje;
  const rotuloComp = !comp ? "" : comp.de === comp.ate ? `vs ${semana(comp.baseDe).toLowerCase()} ${curta(comp.baseDe)}` : `vs ${curta(comp.baseDe)} a ${curta(comp.baseAte)}`;
  const comparar = (campo: "venda" | "atendimentos" | "ticket" | "sacola") => (comp ? <Comparacao atual={atual?.[campo] ?? null} anterior={antes?.[campo] || null} rotulo={rotuloComp} /> : undefined);
  const parcial = comHoje && ultimo.lidoEm ? `parcial, até ${horaNoBrasil(ultimo.lidoEm)}` : "";
  const quando = umDia ? `${semana(de)}, ${formatarData(de)}` : `${formatarData(de)} a ${formatarData(ate)}`;

  const inicioMes = `${ultimo.dia.slice(0, 7)}-01`;
  const mesPassado = mesmoDia(inicioMes, 1);
  const [a, m] = mesPassado.split("-").map(Number);
  const atalhos = [
    ...(ultimo.dia === hoje ? [{ rotulo: "Hoje", de: hoje, ate: hoje }] : []),
    { rotulo: "Ontem", de: ontem, ate: ontem },
    { rotulo: "Últimos 7 dias", de: somarDias(ultimo.dia, -6), ate: ultimo.dia },
    { rotulo: "Este mês", de: inicioMes, ate: ultimo.dia },
    { rotulo: "Mês passado", de: mesPassado, ate: `${mesPassado.slice(0, 7)}-${String(ultimoDia(a, m)).padStart(2, "0")}` },
  ];

  return (
    <>
      <PageHeader
        titulo="Painel de vendas"
        descricao="Venda de um dia ou de um período, dia por dia. Números do Trier, lidos a cada 10 minutos das 7h às 23h50 e o dia inteiro de novo de madrugada."
        acoes={<EscolhaEscopo escopo={escopo} lojas={lojas} extra={`visao=diaria&de=${de}&ate=${ate}`} />}
      />
      <AbasVendas ativa="/vendas" papel={papel} />
      <EscolhaVisao escopo={escopo} visao="diaria">
        <LinkVendedores papel={papel} escopo={escopo} lojas={lojas} periodo={`ver=dia&de=${de}&ate=${ate}`} />
      </EscolhaVisao>
      <AtualizaSozinho />
      <DadosAtualizados fontes={["vendas-hoje", "vendas-trier"]} />

      {/* a chave refaz os campos quando o dia muda por um atalho */}
      <form key={`${de}|${ate}`} method="get" action="/vendas" className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
        <input type="hidden" name="visao" value="diaria" />
        {parametrosDoEscopo(escopo).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Dia</span>
          <Input name="de" type="date" defaultValue={de} min={INICIO_HISTORICO} max={ultimo.dia} required className="w-40" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">
            Até <span className="font-normal text-muted-foreground">(opcional)</span>
          </span>
          <Input name="ate" type="date" defaultValue={umDia ? "" : ate} min={INICIO_HISTORICO} max={ultimo.dia} className="w-40" />
        </label>
        <Button type="submit">Ver venda</Button>
        <nav aria-label="Atalhos de período" className="flex flex-wrap gap-1.5">
          {atalhos.map((x) => {
            const ativo = x.de === de && x.ate === ate;
            return (
              <Link key={x.rotulo} href={rotaDiaria(escopo, x.de, x.ate)} aria-current={ativo ? "page" : undefined} className={chip(ativo)}>
                {x.rotulo}
              </Link>
            );
          })}
        </nav>
        <p className="w-full text-xs text-muted-foreground">
          Para ver só um dia, deixe “Até” em branco.
          {cortado && <strong className="font-semibold text-foreground"> Dá para ver até {MAX_DIAS} dias por vez: mostrando os últimos {MAX_DIAS} do período escolhido.</strong>}
        </p>
      </form>

      <AvisoDiasFaltando faltam={faltam.length} texto={`(${faixasDeDias(faltam)})`} admin={papel === "admin"} />

      <section className="mb-4 rounded-xl border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="sobrescrito">
            Venda de {quando} · {rotuloEscopo}
          </p>
          {umDia && (
            <nav aria-label="Trocar de dia" className="flex gap-1.5">
              {de > INICIO_HISTORICO && (
                <Link href={rotaDiaria(escopo, somarDias(de, -1))} className={chip(false, "inline-flex items-center gap-1")}>
                  <ChevronLeft className="size-4" aria-hidden /> Dia anterior
                </Link>
              )}
              {de < ultimo.dia && (
                <Link href={rotaDiaria(escopo, somarDias(de, 1))} className={chip(false, "inline-flex items-center gap-1")}>
                  Próximo dia <ChevronRight className="size-4" aria-hidden />
                </Link>
              )}
            </nav>
          )}
        </div>
        {temVenda ? (
          <>
            <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">{moeda(total.venda)}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {comp && <Comparacao grande atual={atual?.venda ?? null} anterior={antes?.venda || null} rotulo={rotuloComp} />}
              {parcial && <span>{umDia ? `Dia ${parcial}.` : `Hoje entra ${parcial}${comp ? ", e fica fora da comparação" : ""}.`}</span>}
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <MiniKpi rotulo="Atendimentos" valor={inteiro(total.atendimentos)} comparacao={comparar("atendimentos")} />
              <MiniKpi rotulo="Ticket médio" valor={moeda(total.ticket)} comparacao={comparar("ticket")} />
              <MiniKpi rotulo="Unidades por atendimento" valor={decimal(total.sacola)} comparacao={comparar("sacola")} />
            </div>
          </>
        ) : (
          <EstadoVazio icone={CalendarDays} titulo={umDia ? "Sem venda guardada nesse dia" : "Sem vendas guardadas nesses dias"} descricao="A loja pode não ter aberto ou o robô ainda não trouxe do Trier. Escolha outro dia." />
        )}
      </section>

      {!umDia && temVenda && (
        <Secao titulo="Dia a dia" icone={CalendarDays} subtitulo="Clique num dia para ver só ele. Cada dia é comparado com o mesmo dia da semana anterior.">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dia</TableHead>
                <TableHead className="text-right">Venda</TableHead>
                <TableHead className="text-right">Atendimentos</TableHead>
                <TableHead className="text-right">Ticket médio</TableHead>
                <TableHead className="text-right">Unid. por atend.</TableHead>
                <TableHead className="text-right">Semana anterior</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...lista].reverse().map((d) => {
                const v = porDia.get(d);
                return (
                  <TableRow key={d}>
                    <TableCell>
                      <Link href={rotaDiaria(escopo, d)} className="font-medium hover:underline">
                        {formatarData(d)}
                      </Link>{" "}
                      <span className="text-muted-foreground">{semana(d)}</span>
                      {d === hoje && parcial && <span className="block text-xs text-muted-foreground">{parcial}</span>}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{v ? moeda(v.venda) : "sem venda"}</TableCell>
                    <TableCell className="text-right tabular-nums">{inteiro(v?.atendimentos)}</TableCell>
                    <TableCell className="text-right tabular-nums">{moeda(v?.ticket)}</TableCell>
                    <TableCell className="text-right tabular-nums">{decimal(v?.sacola)}</TableCell>
                    <TableCell className="text-right">{v && d <= ontem ? <Comparacao atual={v.venda} anterior={porDia.get(somarDias(d, -7))?.venda ?? null} rotulo="" /> : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
            <TableFooter>
              <TableRow className="font-semibold">
                <TableCell>Total ({dias} dias)</TableCell>
                <TableCell className="text-right tabular-nums">{moeda(total.venda)}</TableCell>
                <TableCell className="text-right tabular-nums">{inteiro(total.atendimentos)}</TableCell>
                <TableCell className="text-right tabular-nums">{moeda(total.ticket)}</TableCell>
                <TableCell className="text-right tabular-nums">{decimal(total.sacola)}</TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          </Table>
        </Secao>
      )}
    </>
  );
}
