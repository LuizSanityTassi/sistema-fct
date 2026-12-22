import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { SelectNativo } from "@/components/form/campo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { exigirAcesso } from "@/lib/auth/session";
import { podeVerGastos, SECOES_GASTO } from "@/lib/chamados/gastos";
import { linkChamados } from "@/lib/chamados/situacoes";
import { tempoDesde } from "@/lib/chamados/sla";
import { rotuloTipo } from "@/lib/chamados/tipos";
import { descreverHorasMedias, filaSetor, resumoFilaSetor } from "@/lib/data/fila-setor";
import { ajustarLoja, lerFiltrosGastos, listarLojasComRegional, resumoGastosMes } from "@/lib/data/gastos";
import { formatarMoeda, pluralizar } from "@/lib/formatos";
import { podeAcessar } from "@/lib/nav";
import { BadgePrioridade, BadgeStatusChamado } from "../chamados/badges-chamado";

export const metadata = { title: "Manutenção" };

const LISTA = linkChamados({ categoria: "manutencao" });

function Kpi({ rotulo, valor, nota, href, tom }: { rotulo: string; valor: string | number; nota?: string | null; href: string; tom?: string }) {
  return (
    <Link href={href} className="block rounded-xl border bg-card p-4 transition-colors hover:border-primary/40">
      <p className="rotulo">{rotulo}</p>
      <p className={`mt-1 numero ${tom ?? ""}`}>{valor}</p>
      {nota && <p className="text-xs text-muted-foreground">{nota}</p>}
    </Link>
  );
}

const NOME_MES = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function ManutencaoPage({ searchParams }: PageProps<"/manutencao">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/manutencao"), searchParams]);
  const verGastos = podeVerGastos(sessao);
  const [fila, chamados, lojas] = await Promise.all([
    resumoFilaSetor("manutencao"),
    filaSetor("manutencao", 10),
    verGastos ? listarLojasComRegional() : Promise.resolve([]),
  ]);
  const filtros = ajustarLoja(lerFiltrosGastos(sp), lojas);
  const gastos = verGastos ? await resumoGastosMes(filtros) : null;
  const loja = { ...(filtros.regional ? { regional: filtros.regional } : {}), ...(filtros.filial ? { filial: filtros.filial } : {}) };
  const regionais = [...new Set(lojas.map((l) => l.regional).filter((r): r is string => !!r))].sort();
  const lojasDaRegional = filtros.regional ? lojas.filter((l) => l.regional === filtros.regional) : lojas;
  const nomeMes = NOME_MES.format(new Date(`${filtros.mes}-01T00:00:00Z`));

  return (
    <>
      <PageHeader
        eyebrow="Manutenção"
        titulo="Manutenção"
        descricao="Fila de chamados de manutenção das lojas: elétrica, ar-condicionado, geladeira, fachada e reparos."
        acoes={
          <Button nativeButton={false} render={<Link href="/chamados/novo" />}>
            <Plus data-icon="inline-start" />
            Novo chamado
          </Button>
        }
      />

      {gastos && (
        <section className="mb-6 rounded-xl border bg-card p-4">
          <form key={JSON.stringify(filtros)} method="get" className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[auto_1fr_1fr_auto_auto] lg:items-center">
            <Input type="month" name="mes" defaultValue={filtros.mes} aria-label="Mês" className="lg:w-44" />
            <SelectNativo name="regional" defaultValue={filtros.regional ?? ""} aria-label="Regional">
              <option value="">Todas as regionais</option>
              {regionais.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </SelectNativo>
            <SelectNativo name="filial" defaultValue={filtros.filial ?? ""} aria-label="Filial">
              <option value="">Todas as filiais</option>
              {lojasDaRegional.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.codigo} — {l.nome}
                </option>
              ))}
            </SelectNativo>
            <Button type="submit" variant="outline">
              Filtrar
            </Button>
            <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/manutencao" />}>
              Limpar
            </Button>
          </form>
          <div className="grid gap-4 lg:grid-cols-3">
            <div>
              <p className="rotulo">Total aprovado em {nomeMes}</p>
              <p className="mt-1 numero">{formatarMoeda(gastos.total)}</p>
              <p className="text-xs text-muted-foreground">
                {pluralizar(gastos.quantidade, "gasto aprovado", "gastos aprovados")} em {pluralizar(gastos.chamados, "chamado", "chamados")}
              </p>
              <Link
                href={`/manutencao/gastos?${new URLSearchParams({ mes: filtros.mes, ...loja }).toString()}`}
                className="mt-1 inline-block text-xs text-fct-tinta underline"
              >
                ver, buscar e editar os gastos
              </Link>
              {gastos.pendentes.quantidade > 0 && (
                <Link href={`/manutencao/gastos?${new URLSearchParams({ aba: "pendentes", ...loja }).toString()}`} className="mt-1 block text-xs text-amber-700 underline">
                  {pluralizar(gastos.pendentes.quantidade, "gasto não aprovado", "gastos não aprovados")}: {formatarMoeda(gastos.pendentes.total)} (não soma)
                </Link>
              )}
            </div>
            <ul className="min-w-0 space-y-1 text-sm">
              {SECOES_GASTO.map((s) => (
                <li key={s.valor} className="flex justify-between gap-3">
                  <span className="text-muted-foreground">{s.rotulo}</span>
                  <span className="tabular-nums">{formatarMoeda(gastos.porSecao[s.valor])}</span>
                </li>
              ))}
            </ul>
            <ul className="max-h-32 min-w-0 space-y-1 overflow-y-auto text-sm">
              {gastos.porLoja.length === 0 ? (
                <li className="text-muted-foreground">Nenhum gasto neste filtro.</li>
              ) : (
                gastos.porLoja.map((l) => (
                  <li key={l.id} className="flex justify-between gap-3">
                    <span className="truncate" title={l.nome}>
                      {l.codigo} {l.nome && <span className="text-muted-foreground">· {l.nome}</span>}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatarMoeda(l.total)}</span>
                  </li>
                ))
              )}
            </ul>
          </div>
        </section>
      )}

      <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi rotulo="Chamados em aberto" valor={fila.abertos} nota={`${fila.semResponsavel} sem responsável`} href={LISTA} />
        <Kpi
          rotulo="Urgentes"
          valor={fila.urgentes}
          nota={fila.criticos > 0 ? `${fila.criticos} crítico(s)` : "prioridade alta ou crítica"}
          href={linkChamados({ categoria: "manutencao", prioridade: "urgente" })}
          tom={fila.urgentes > 0 ? "text-red-700" : undefined}
        />
        <Kpi rotulo="Aguardando" valor={fila.aguardando} nota={`${fila.aguardandoTerceiro} com terceiro (fornecedor, técnico)`} href={linkChamados({ categoria: "manutencao", situacao: "aguardando" })} />
        <Kpi rotulo="Resolvidos (30 dias)" valor={fila.resolvidos30} nota={descreverHorasMedias(fila.horasMedias)} href={linkChamados({ categoria: "manutencao", situacao: "resolvidos_30" })} tom="text-emerald-700" />
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="min-w-0 rounded-xl border bg-card lg:col-span-2">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-sm font-semibold">Fila de manutenção</h2>
            <Link href={LISTA} className="text-xs text-fct-tinta underline">
              ver todos
            </Link>
          </div>
          {chamados.length === 0 ? (
            <p className="border-t px-5 py-5 text-sm text-muted-foreground">Nenhum chamado de manutenção em aberto.</p>
          ) : (
            <ul className="divide-y border-t">
              {chamados.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                  <div className="min-w-0">
                    <Link href={`/chamados/${c.id}`} className="block truncate font-medium hover:underline">
                      #{c.numero} {c.titulo}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {c.unidade ? `${c.unidade.codigo} · ` : ""}
                      {c.subcategoria && c.subcategoria !== "manutencoes" ? `${rotuloTipo(c.subcategoria)?.toLowerCase()} · ` : ""}
                      {c.quem_atende?.nome ?? "sem responsável"} · há {tempoDesde(c.created_at)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <BadgePrioridade prioridade={c.prioridade} />
                    <span className="hidden sm:inline">
                      <BadgeStatusChamado status={c.status} />
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-xl border bg-card">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-sm font-semibold">Em aberto por loja</h2>
            {podeAcessar(sessao.papel, "/chamados/indicadores", sessao.telasExtras, sessao.bloqueios) && (
              <Link href="/chamados/indicadores" className="text-xs text-fct-tinta underline">
                indicadores
              </Link>
            )}
          </div>
          {fila.porLoja.length === 0 ? (
            <p className="border-t px-5 py-5 text-sm text-muted-foreground">Nenhuma loja com chamado em aberto.</p>
          ) : (
            <ul className="space-y-1 border-t px-5 py-4 text-sm">
              {fila.porLoja.slice(0, 12).map((l) => (
                <li key={l.id ?? "-"} className="flex justify-between gap-3">
                  {l.id ? (
                    <Link href={linkChamados({ categoria: "manutencao", filial: l.id })} className="truncate hover:underline" title={l.nome}>
                      {l.codigo} {l.nome && <span className="text-muted-foreground">· {l.nome}</span>}
                    </Link>
                  ) : (
                    <span className="truncate">{l.codigo}</span>
                  )}
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {l.urgentes > 0 && <span className="mr-2 text-red-700">{l.urgentes} urg.</span>}
                    {l.abertos}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
