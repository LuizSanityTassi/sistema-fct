import Link from "next/link";
import { CalendarClock, Plus } from "lucide-react";
import { AvisoAtencao, SelectNativo } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { descreverRegra, SITUACOES_AGENDA, type SituacaoAgenda } from "@/lib/compras/agenda";
import { podeEscreverCompras } from "@/lib/compras/permissao";
import { listarAgendas, type AgendaNaLista } from "@/lib/data/agenda-compras";
import { hojeNoBrasil } from "@/lib/data/vendas";
import { formatarData, formatarMoeda } from "@/lib/formatos";
import { cn } from "cn";

export const metadata = { title: "Agenda de compras" };

const ORDEM: SituacaoAgenda[] = ["atrasada", "hoje", "proximos", "depois"];
const ehSituacao = (v: string): v is SituacaoAgenda => (ORDEM as string[]).includes(v);

function quando(a: AgendaNaLista) {
  const c = a.calc;
  if (c.situacao === "atrasada") return `${c.atraso} dia${c.atraso > 1 ? "s" : ""} de atraso`;
  if (c.situacao === "hoje") return "hoje";
  return `em ${c.emDias} dia${c.emDias > 1 ? "s" : ""}`;
}

/** Quando comprar de cada fabricante e quanto (ideia da NGV): atrasadas, hoje e próximos dias, com o pedido sugerido. */
export default async function AgendaComprasPage({ searchParams }: PageProps<"/compras/agenda">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/compras/agenda"), searchParams]);
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const hoje = hojeNoBrasil();
  const inativas = get("paradas") === "1";
  const [agendas, podeEditar] = await Promise.all([listarAgendas(hoje, { inativas }), podeEscreverCompras(sessao.papel)]);
  const situacao = ehSituacao(get("situacao")) ? (get("situacao") as SituacaoAgenda) : null;
  const comprador = get("comprador");

  const ativas = agendas.filter((a) => a.ativo);
  const compradores = [...new Set(agendas.map((a) => a.comprador).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const doComprador = (a: AgendaNaLista) => !comprador || a.comprador === comprador;
  const contagem = Object.fromEntries(ORDEM.map((s) => [s, ativas.filter((a) => doComprador(a) && a.calc.situacao === s)])) as Record<SituacaoAgenda, AgendaNaLista[]>;
  const lista = agendas
    .filter((a) => doComprador(a) && (!situacao || (a.ativo && a.calc.situacao === situacao)))
    .sort((a, b) => Number(b.ativo) - Number(a.ativo) || ORDEM.indexOf(a.calc.situacao) - ORDEM.indexOf(b.calc.situacao) || a.calc.proxima.localeCompare(b.calc.proxima) || a.nome.localeCompare(b.nome, "pt-BR"));
  const dataFoto = ativas.map((a) => a.sugestao?.dataFoto).filter((d): d is string => !!d).sort().at(-1) ?? null;
  const link = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams(Object.entries({ comprador: comprador || null, paradas: inativas ? "1" : null, situacao, ...extra }).filter((e): e is [string, string] => !!e[1]));
    const q = p.toString();
    return `/compras/agenda${q ? `?${q}` : ""}`;
  };

  return (
    <>
      <PageHeader
        eyebrow="Compras"
        titulo="Agenda de compras"
        descricao="Quando comprar de cada fabricante e quanto. O pedido sugerido sai da foto do Click, loja por loja: venda média do dia × (dias até a compra seguinte + entrega + segurança) − estoque − pendente."
        acoes={
          podeEditar ? (
            <Button nativeButton={false} render={<Link href="/compras/agenda/nova" />}>
              <Plus data-icon="inline-start" />
              Nova agenda
            </Button>
          ) : undefined
        }
      />

      {!dataFoto && ativas.length > 0 && <div className="mb-4"><AvisoAtencao mensagem="Ainda não há foto de produtos do Click: o pedido sugerido aparece depois que o robô trouxer os produtos (todo dia de manhã)." /></div>}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {ORDEM.map((s) => {
          const itens = contagem[s];
          const valor = itens.reduce((t, a) => t + (a.sugestao?.valor ?? 0), 0);
          const info = SITUACOES_AGENDA[s];
          return (
            <Link key={s} href={link({ situacao: situacao === s ? null : s })} title={info.dica} className={cn("rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40", situacao === s && "ring-2 ring-primary/20")}>
              <div className="flex items-center justify-between gap-2">
                <p className="rotulo">{info.rotulo}</p>
                <Status tom={info.tom}>{itens.length}</Status>
              </div>
              <p className="mt-1.5 numero-sm">{formatarMoeda(valor)}</p>
              <p className="text-xs text-muted-foreground">pedido sugerido somado</p>
            </Link>
          );
        })}
      </div>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
        {situacao && <input type="hidden" name="situacao" value={situacao} />}
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Comprador</span>
          <SelectNativo name="comprador" defaultValue={comprador} className="w-56">
            <option value="">Todos</option>
            {compradores.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectNativo>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Mostrar</span>
          <SelectNativo name="paradas" defaultValue={inativas ? "1" : ""} className="w-48">
            <option value="">Só as ativas</option>
            <option value="1">Ativas e paradas</option>
          </SelectNativo>
        </label>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
        {dataFoto && <span className="ml-auto text-xs text-muted-foreground">Foto do Click de {formatarData(dataFoto)}</span>}
      </form>

      <section className="rounded-xl border bg-card">
        {lista.length === 0 ? (
          <EstadoVazio
            icone={CalendarClock}
            titulo={agendas.length ? "Nenhuma agenda nesse filtro" : "Nenhuma agenda ainda"}
            descricao={agendas.length ? "Mude o filtro." : podeEditar ? "Crie a primeira: escolha o fabricante do Click, os dias de compra e os prazos." : "O Compras cadastra as agendas."}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Situação</TableHead>
                <TableHead>Agenda</TableHead>
                <TableHead className="hidden md:table-cell">Comprador</TableHead>
                <TableHead className="hidden lg:table-cell">Dias de compra</TableHead>
                <TableHead>Próxima</TableHead>
                <TableHead className="hidden xl:table-cell">Última compra</TableHead>
                <TableHead className="text-right">Pedido sugerido</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Perda por falta</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lista.map((a) => {
                const href = `/compras/agenda/${a.id}`;
                const s = a.sugestao;
                const abaixo = !!s && a.pedido_minimo > 0 && s.valor > 0 && s.valor < a.pedido_minimo;
                return (
                  <TableRow key={a.id} className={cn(!a.ativo && "opacity-60")}>
                    <TableCell>
                      {a.ativo ? (
                        <>
                          <Status tom={SITUACOES_AGENDA[a.calc.situacao].tom}>{a.calc.situacao === "atrasada" ? "Atrasada" : a.calc.situacao === "hoje" ? "Hoje" : "Marcada"}</Status>
                          <span className="block text-[11px] text-muted-foreground">
                            {quando(a)}
                            {a.calc.adiada ? " · adiada" : ""}
                          </span>
                        </>
                      ) : (
                        <Status tom="neutro">Parada</Status>
                      )}
                    </TableCell>
                    <TableCell className="min-w-48">
                      <Link href={href} className="font-medium hover:underline">
                        {a.nome}
                      </Link>
                      <span className="block max-w-72 truncate text-[11px] text-muted-foreground" title={a.fabricantes.join(", ")}>
                        {a.fabricantes.join(", ")}
                      </span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{a.comprador || "—"}</TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {descreverRegra(a)}
                      <span className="block text-[11px] text-muted-foreground">
                        entrega {a.entrega_dias} d · segurança {a.seguranca_dias} d
                      </span>
                    </TableCell>
                    <TableCell className="tabular-nums">{a.ativo ? formatarData(a.calc.proxima) : "—"}</TableCell>
                    <TableCell className="hidden tabular-nums xl:table-cell">{a.calc.ultimaCompra ? formatarData(a.calc.ultimaCompra) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {s && s.itens > 0 ? (
                        <>
                          <Link href={href} className="font-medium hover:underline">
                            {formatarMoeda(s.valor)}
                          </Link>
                          <span className={cn("block text-[11px]", abaixo ? "font-medium text-amber-700" : "text-muted-foreground")}>
                            {abaixo ? `abaixo do mínimo (${formatarMoeda(a.pedido_minimo)})` : `${s.itens} itens · ${s.lojas} lojas · cobre ${a.calc.cobertura} d`}
                          </span>
                        </>
                      ) : a.ativo ? (
                        <span className="text-muted-foreground">nada a pedir</span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums lg:table-cell">{s && s.perda > 0 ? <span className="text-red-800">{formatarMoeda(s.perda)}</span> : "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
      <p className="mt-3 text-xs text-muted-foreground">
        A próxima compra conta do último “comprei” ou “pulei” lançado (ou do “adiei”, se veio depois). Sem nada lançado, é o primeiro dia de compra desde o início da agenda. Perda por falta = venda que deixou de acontecer nos produtos em falta (Click), só dos itens a pedir.
      </p>
    </>
  );
}
