import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Pencil } from "lucide-react";
import { AvisoAtencao, SelectNativo } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { ACOES_AGENDA, descreverRegra, ehAcaoAgenda, lerCobertura, SITUACOES_AGENDA } from "@/lib/compras/agenda";
import { podeEscreverCompras } from "@/lib/compras/permissao";
import { obterAgenda, pedidoSugerido } from "@/lib/data/agenda-compras";
import { filiaisClick } from "@/lib/data/click";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { formatarData, formatarDataHora, formatarMoeda } from "@/lib/formatos";
import { cn } from "cn";
import { BotaoApagarLancamento, LancarNaAgenda } from "../formularios";

export const metadata = { title: "Agenda de compras" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMITE_ITENS = 300;
const un = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

export default async function AgendaDetalhePage({ params, searchParams }: PageProps<"/compras/agenda/[id]">) {
  const [sessao, { id }, sp] = await Promise.all([exigirAcesso("/compras/agenda"), params, searchParams]);
  if (!UUID.test(id)) notFound();
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const hoje = hojeNoBrasil();
  const dados = await obterAgenda(id, hoje);
  if (!dados) notFound();
  const { agenda: a, registros, calc } = dados;
  const dias = lerCobertura(get("dias"), calc.cobertura);
  const loja = /^\d{1,3}$/.test(get("loja")) ? Number(get("loja")) : null;

  const [itens, filiais, podeEditar] = await Promise.all([pedidoSugerido(a.fabricantes, dias, null), filiaisClick(), podeEscreverCompras(sessao.papel)]);
  const codLoja = (n: number) => filiais.get(n)?.codigo ?? `F${String(n).padStart(3, "0")}`;
  const nomeLoja = (n: number) => filiais.get(n)?.nome ?? `Filial ${n}`;

  // por loja
  const porLoja = new Map<number, { itens: number; unidades: number; valor: number; perda: number; falta: number }>();
  for (const i of itens) {
    const t = porLoja.get(i.filial) ?? { itens: 0, unidades: 0, valor: 0, perda: 0, falta: 0 };
    t.itens++;
    t.unidades += i.sugerido;
    t.valor += i.valor;
    t.perda += i.perda;
    if (i.qtd <= 0) t.falta++;
    porLoja.set(i.filial, t);
  }
  const lojas = [...porLoja.entries()].sort((x, y) => y[1].valor - x[1].valor);
  const total = lojas.reduce((t, [, v]) => ({ itens: t.itens + v.itens, unidades: t.unidades + v.unidades, valor: t.valor + v.valor, perda: t.perda + v.perda }), { itens: 0, unidades: 0, valor: 0, perda: 0 });

  // produtos: da loja escolhida, ou a rede somada
  const daLoja = loja !== null ? itens.filter((i) => i.filial === loja).sort((x, y) => y.valor - x.valor) : [];
  const somaRede = new Map<string, { cdprod: string; descricao: string; fabricante: string; curva: string; lojas: number; sugerido: number; valor: number; emFalta: number; perda: number }>();
  if (loja === null)
    for (const i of itens) {
      const t = somaRede.get(i.cdprod) ?? { cdprod: i.cdprod, descricao: i.descricao, fabricante: i.fabricante, curva: i.curva, lojas: 0, sugerido: 0, valor: 0, emFalta: 0, perda: 0 };
      t.lojas++;
      t.sugerido += i.sugerido;
      t.valor += i.valor;
      t.perda += i.perda;
      if (i.qtd <= 0) t.emFalta++;
      somaRede.set(i.cdprod, t);
    }
  const rede = [...somaRede.values()].sort((x, y) => y.valor - x.valor);
  const dataFoto = itens.map((i) => i.data_foto).sort().at(-1) ?? null;
  const abaixo = a.pedido_minimo > 0 && total.valor > 0 && total.valor < Number(a.pedido_minimo);
  const qs = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams(Object.entries({ dias: dias !== calc.cobertura ? String(dias) : null, loja: loja !== null ? String(loja) : null, ...extra }).filter((e): e is [string, string] => !!e[1]));
    return p.toString();
  };
  const planilha = `/compras/agenda/${a.id}/planilha?${qs({})}`;
  const info = SITUACOES_AGENDA[calc.situacao];

  return (
    <>
      <PageHeader
        eyebrow="Compras · Agenda"
        titulo={a.nome}
        descricao={`${a.fabricantes.join(", ")} · ${descreverRegra(a)} · entrega ${a.entrega_dias} d · segurança ${a.seguranca_dias} d${a.comprador ? ` · comprador ${a.comprador}` : ""}`}
        acoes={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/compras/agenda" />}>
              <ArrowLeft data-icon="inline-start" />
              Agenda
            </Button>
            {itens.length > 0 && (
              <Button variant="outline" size="sm" nativeButton={false} render={<a href={planilha} />}>
                <Download data-icon="inline-start" />
                Planilha do pedido
              </Button>
            )}
            {podeEditar && (
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/compras/agenda/${a.id}/editar`} />}>
                <Pencil data-icon="inline-start" />
                Editar
              </Button>
            )}
          </div>
        }
      />

      {!a.ativo && (
        <div className="mb-4">
          <AvisoAtencao mensagem="Agenda parada: não aparece na lista. Para voltar, edite e marque Ativa." />
        </div>
      )}
      {a.observacao && <p className="mb-4 rounded-xl border bg-card px-4 py-3 text-sm">{a.observacao}</p>}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="rotulo">Próxima compra</p>
            <Status tom={info.tom}>{calc.situacao === "atrasada" ? `${calc.atraso} d de atraso` : calc.situacao === "hoje" ? "Hoje" : `em ${calc.emDias} d`}</Status>
          </div>
          <p className="mt-1.5 numero-sm">{formatarData(calc.proxima)}</p>
          <p className="text-xs text-muted-foreground">
            {calc.adiada ? "adiada · " : ""}seguinte: {formatarData(calc.seguinte)}
          </p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="rotulo">Pedido sugerido</p>
          <p className="mt-1.5 numero-sm">{formatarMoeda(total.valor)}</p>
          <p className={cn("text-xs", abaixo ? "font-medium text-amber-700" : "text-muted-foreground")}>
            {abaixo ? `abaixo do mínimo de ${formatarMoeda(a.pedido_minimo)}` : `${total.itens} itens · ${un(total.unidades)} un. · ${lojas.length} lojas`}
          </p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="rotulo">Cobre</p>
          <p className="mt-1.5 numero-sm">{dias} dias</p>
          <p className="text-xs text-muted-foreground">
            {dias === calc.cobertura ? `${calc.ciclo} até a compra seguinte + ${a.entrega_dias} entrega + ${a.seguranca_dias} segurança` : `simulação (a agenda dá ${calc.cobertura})`}
          </p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="rotulo">Perda por falta</p>
          <p className={cn("mt-1.5 numero-sm", total.perda > 0 && "text-red-800")}>{formatarMoeda(total.perda)}</p>
          <p className="text-xs text-muted-foreground">venda perdida nos itens a pedir (Click)</p>
        </div>
      </div>

      {podeEditar && a.ativo && (
        <Painel titulo="Lançar" descricao="O que aconteceu nesta compra. Comprei e pulei passam a agenda para o dia marcado seguinte; adiei muda só a data desta." className="mb-4">
          <div className="px-5 pb-5">
            <LancarNaAgenda agendaId={a.id} hoje={hoje} proxima={calc.proxima} />
          </div>
        </Painel>
      )}

      <Painel
        titulo="Pedido sugerido"
        descricao={`Loja × produto: venda média do dia × ${dias} dias − estoque − pendente, arredondado para cima. ${dataFoto ? `Foto do Click de ${formatarData(dataFoto)}.` : "Sem foto do Click ainda."}`}
        className="mb-4"
      >
        <form method="get" className="flex flex-wrap items-end gap-2 border-t px-5 py-3">
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Loja</span>
            <SelectNativo name="loja" defaultValue={loja === null ? "" : String(loja)} className="w-64">
              <option value="">Todas (somadas)</option>
              {lojas.map(([f, t]) => (
                <option key={f} value={String(f)}>
                  {codLoja(f)} · {nomeLoja(f)} ({t.itens})
                </option>
              ))}
            </SelectNativo>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Cobrir (dias)</span>
            <Input type="number" name="dias" min={1} max={180} defaultValue={dias} className="w-28" />
          </label>
          <Button type="submit" variant="outline">
            Ver
          </Button>
          {dias !== calc.cobertura && (
            <Link href={`/compras/agenda/${a.id}?${qs({ dias: null })}`} className="text-xs text-muted-foreground underline">
              voltar para {calc.cobertura} dias
            </Link>
          )}
        </form>

        {itens.length === 0 ? (
          <EstadoVazio titulo="Nada a pedir" descricao={dataFoto === null ? "Os fabricantes desta agenda não estão na foto do Click (ou a foto ainda não chegou)." : "O estoque e o pendente das lojas cobrem os dias pedidos."} />
        ) : loja === null ? (
          <div className="grid gap-0 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="border-t xl:border-r">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Loja</TableHead>
                    <TableHead className="text-right">Itens</TableHead>
                    <TableHead className="text-right">Unid.</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lojas.map(([f, t]) => (
                    <TableRow key={f}>
                      <TableCell>
                        <Link href={`/compras/agenda/${a.id}?${qs({ loja: String(f) })}`} className="font-mono text-xs font-medium hover:underline">
                          {codLoja(f)}
                        </Link>
                        <span className="ml-1.5 text-xs text-muted-foreground">{nomeLoja(f)}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {t.itens}
                        {t.falta > 0 && <span className="block text-[11px] text-red-800">{t.falta} em falta</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{un(t.unidades)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatarMoeda(t.valor)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="border-t">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produto (rede somada)</TableHead>
                    <TableHead className="text-right">Lojas</TableHead>
                    <TableHead className="text-right">Unid.</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rede.slice(0, LIMITE_ITENS).map((p) => (
                    <TableRow key={p.cdprod}>
                      <TableCell className="min-w-56">
                        <span className="text-sm">{p.descricao || "(sem descrição)"}</span>
                        <span className="block text-[11px] text-muted-foreground">
                          cód. {p.cdprod}
                          {p.curva ? ` · curva ${p.curva}` : ""}
                          {a.fabricantes.length > 1 ? ` · ${p.fabricante}` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.lojas}
                        {p.emFalta > 0 && <span className="block text-[11px] text-red-800">{p.emFalta} em falta</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{un(p.sugerido)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatarMoeda(p.valor)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {rede.length > LIMITE_ITENS && <p className="border-t px-5 py-2 text-xs text-muted-foreground">Mostrando {LIMITE_ITENS} de {rede.length} produtos. A planilha tem tudo, loja por loja.</p>}
            </div>
          </div>
        ) : (
          <div className="border-t">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Produto</TableHead>
                  <TableHead className="text-right">Estoque</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Pendente</TableHead>
                  <TableHead className="text-right">Venda 30 d</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Precisa</TableHead>
                  <TableHead className="text-right">Pedir</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="hidden lg:table-cell">Últ. entrada</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {daLoja.slice(0, LIMITE_ITENS).map((p) => (
                  <TableRow key={p.cdprod}>
                    <TableCell className="min-w-56">
                      <span className="text-sm">{p.descricao || "(sem descrição)"}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        cód. {p.cdprod}
                        {p.ean ? ` · ${p.ean}` : ""}
                        {p.curva ? ` · curva ${p.curva}` : ""}
                      </span>
                    </TableCell>
                    <TableCell className={cn("text-right tabular-nums", p.qtd <= 0 && "font-medium text-red-800")}>{p.qtd <= 0 ? "em falta" : un(p.qtd)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{p.pendente ? un(p.pendente) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{un(p.demanda_un)}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{un(p.necessidade)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{un(p.sugerido)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.custo_un === null ? "—" : formatarMoeda(p.valor)}</TableCell>
                    <TableCell className="hidden tabular-nums lg:table-cell">{p.ult_entrada ? formatarData(p.ult_entrada) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {daLoja.length > LIMITE_ITENS && <p className="border-t px-5 py-2 text-xs text-muted-foreground">Mostrando {LIMITE_ITENS} de {daLoja.length} produtos. A planilha tem tudo.</p>}
          </div>
        )}
      </Painel>

      <Painel titulo="Histórico" descricao="Comprei, pulei e adiei, do mais recente para o mais antigo.">
        {registros.length === 0 ? (
          <EstadoVazio titulo="Nada lançado ainda" descricao={`A primeira compra conta a partir de ${formatarData(a.inicio)}.`} />
        ) : (
          <div className="border-t">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>O quê</TableHead>
                  <TableHead>Dia</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Valor</TableHead>
                  <TableHead className="hidden md:table-cell">Observação</TableHead>
                  <TableHead className="hidden lg:table-cell">Quem / quando</TableHead>
                  {podeEditar && <TableHead className="w-10" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {registros.map((r) => {
                  const rotulo = ehAcaoAgenda(r.acao) ? ACOES_AGENDA[r.acao] : r.acao;
                  return (
                    <TableRow key={r.id}>
                      <TableCell>
                        <Status tom={r.acao === "comprei" ? "sucesso" : r.acao === "pulei" ? "neutro" : "atencao"}>{rotulo}</Status>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatarData(r.data)}
                        {r.nova_data && <span className="block text-[11px] text-muted-foreground">para {formatarData(r.nova_data)}</span>}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">{r.valor === null ? "—" : formatarMoeda(r.valor)}</TableCell>
                      <TableCell className="hidden max-w-80 md:table-cell">{r.observacao || "—"}</TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                        {r.user_nome || "—"}
                        <span className="block">{formatarDataHora(r.criado_em)}</span>
                      </TableCell>
                      {podeEditar && (
                        <TableCell>
                          <BotaoApagarLancamento id={r.id} descricao={`${rotulo} ${formatarData(r.data)}`} />
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Painel>
    </>
  );
}
