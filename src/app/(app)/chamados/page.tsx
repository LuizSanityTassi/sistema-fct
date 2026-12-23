import Link from "next/link";
import { ChartColumn, Plus, Search } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { MultiSelecao } from "@/components/form/multi-selecao";
import { PageHeader } from "@/components/layout/page-header";
import { Paginacao } from "@/components/layout/paginacao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { CATEGORIA_CHAMADO_LABEL, PRIORIDADE_LABEL, STATUS_CHAMADO_LABEL } from "@/lib/chamados/rotulos";
import { rotuloAbertura } from "@/lib/chamados/situacoes";
import { TIPOS_CHAMADO } from "@/lib/chamados/tipos";
import { COR_SLA, situacaoSla } from "@/lib/chamados/sla";
import { podeAcessar } from "@/lib/nav";
import { CARTOES_CHAMADOS, GRUPOS_STATUS, lerFiltrosChamados, listarChamados, resumoChamados, TAMANHO_PAGINA } from "@/lib/data/chamados";
import { listarUnidadesParaSelecao } from "@/lib/data/funcionarios";
import { formatarDataHora } from "@/lib/formatos";
import { BadgeStatusChamado, BadgeTipo } from "./badges-chamado";

export const metadata = { title: "Chamados" };

export default async function ChamadosPage({ searchParams }: PageProps<"/chamados">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/chamados"), searchParams]);
  const filtros = lerFiltrosChamados(sp);
  const [resumo, unidades, resultado] = await Promise.all([
    resumoChamados(),
    listarUnidadesParaSelecao(),
    listarChamados(filtros, sessao.id),
  ]);
  const params = {
    q: filtros.q,
    visao: filtros.visao,
    status: filtros.status,
    categoria: filtros.categoria.join(",") || undefined,
    tipo: filtros.tipo.join(",") || undefined,
    prioridade: filtros.prioridade,
    filial: filtros.filial.join(",") || undefined,
    sla: filtros.sla,
    responsavel: filtros.responsavel,
    dias: filtros.dias ? String(filtros.dias) : undefined,
    abertura: filtros.abertura,
  };
  // recortes que vêm dos cartões e não têm campo próprio no formulário: aparecem escritos e seguem ao filtrar de novo
  const recortes = [
    filtros.sla ? "SLA estourado" : null,
    filtros.responsavel ? "sem responsável" : null,
    filtros.dias ? `resolvidos nos últimos ${filtros.dias} dias` : null,
    filtros.abertura ? rotuloAbertura(filtros.abertura) : null,
  ].filter(Boolean);
  const temFiltro = Boolean(filtros.q || filtros.categoria.length || filtros.tipo.length || filtros.prioridade || filtros.filial.length || recortes.length || filtros.status !== "abertos" || filtros.visao !== "todos");

  const cartoes = [
    { rotulo: "SLA estourado", valor: resumo.slaEstourado, href: CARTOES_CHAMADOS.slaEstourado.href, classe: resumo.slaEstourado ? "text-red-700" : "text-emerald-700" },
    { rotulo: "Sem responsável", valor: resumo.semResponsavel, href: CARTOES_CHAMADOS.semResponsavel.href, classe: "text-amber-700" },
    { rotulo: "Em andamento", valor: resumo.emAndamento, href: CARTOES_CHAMADOS.emAndamento.href, classe: "text-sky-700" },
    { rotulo: "Aguardando", valor: resumo.aguardando, href: CARTOES_CHAMADOS.aguardando.href, classe: "text-violet-700" },
    { rotulo: "Resolvidos (30 dias)", valor: resumo.resolvidos30, href: CARTOES_CHAMADOS.resolvidos30.href, classe: "text-emerald-700" },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Operação"
        titulo="Chamados"
        descricao="Abertura e acompanhamento de solicitações de TI, RH, financeiro, manutenção e compras."
        acoes={
          <>
            {podeAcessar(sessao.papel, "/chamados/indicadores", sessao.telasExtras, sessao.bloqueios) && (
              <Button variant="outline" nativeButton={false} render={<Link href="/chamados/indicadores" />}>
                <ChartColumn data-icon="inline-start" />
                Indicadores
              </Button>
            )}
            <Button nativeButton={false} render={<Link href="/chamados/novo" />}>
              <Plus data-icon="inline-start" />
              Novo chamado
            </Button>
          </>
        }
      />

      <section className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {cartoes.map((c) => (
          <div key={c.rotulo} className="rounded-xl border bg-card p-4">
            <p className="rotulo">{c.rotulo}</p>
            <p className={`mt-1 numero ${c.classe}`}>
              <Link href={c.href} className="hover:underline">
                {c.valor}
              </Link>
            </p>
          </div>
        ))}
      </section>

      {/* key: quando os filtros mudam (inclusive em "Limpar"), os campos voltam a mostrar o que está valendo */}
      <form key={JSON.stringify(params)} method="get" className="mb-4 grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-center">
        {filtros.sla && <input type="hidden" name="sla" value={filtros.sla} />}
        {filtros.responsavel && <input type="hidden" name="responsavel" value={filtros.responsavel} />}
        {filtros.dias && <input type="hidden" name="dias" value={filtros.dias} />}
        {filtros.abertura && <input type="hidden" name="abertura" value={filtros.abertura} />}
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input name="q" defaultValue={filtros.q ?? ""} placeholder="Número ou título" className="pl-8" aria-label="Buscar chamado" />
        </div>
        <SelectNativo name="visao" defaultValue={filtros.visao} aria-label="Visão">
          <option value="todos">Todos que vejo</option>
          <option value="meus">Abertos por mim</option>
          <option value="atendo">Que eu atendo</option>
        </SelectNativo>
        <SelectNativo name="status" defaultValue={filtros.status} aria-label="Situação">
          {Object.entries(GRUPOS_STATUS).map(([valor, rotulo]) => (
            <option key={valor} value={valor}>
              {rotulo}
            </option>
          ))}
          <optgroup label="Específica">
            {Object.entries(STATUS_CHAMADO_LABEL).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
          </optgroup>
        </SelectNativo>
        <SelectNativo name="prioridade" defaultValue={filtros.prioridade ?? ""} aria-label="Prioridade">
          <option value="">Toda prioridade</option>
          <option value="urgente">Alta ou crítica</option>
          {Object.entries(PRIORIDADE_LABEL).map(([valor, rotulo]) => (
            <option key={valor} value={valor}>
              {rotulo}
            </option>
          ))}
        </SelectNativo>
        <MultiSelecao
          name="tipo"
          vazio="Todos os tipos"
          plural="tipos"
          aria-label="Tipo do chamado"
          defaultValue={filtros.tipo}
          opcoes={TIPOS_CHAMADO.map((t) => ({ valor: t.valor, rotulo: t.rotulo }))}
        />
        <MultiSelecao
          name="categoria"
          vazio="Todo setor"
          plural="setores"
          aria-label="Setor que atende"
          defaultValue={filtros.categoria}
          opcoes={Object.entries(CATEGORIA_CHAMADO_LABEL).map(([valor, rotulo]) => ({ valor, rotulo }))}
        />
        <MultiSelecao
          name="filial"
          vazio="Toda unidade"
          plural="unidades"
          aria-label="Unidade"
          defaultValue={filtros.filial}
          opcoes={unidades.map((u) => ({ valor: u.id, rotulo: `${u.codigo} — ${u.nome}` }))}
        />
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
          {temFiltro && (
            <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/chamados" />}>
              Limpar
            </Button>
          )}
          {recortes.length > 0 && <p className="text-xs text-muted-foreground">Mostrando só: {recortes.join(" · ")}</p>}
        </div>
      </form>

      <div className="rounded-xl border bg-card">
        {/* celular: cartões, com a situação e o prazo sempre à vista */}
        <ul className="divide-y md:hidden">
          {resultado.itens.length === 0 && <li className="vazio">Nenhum chamado encontrado.</li>}
          {resultado.itens.map((t) => {
            const sla = situacaoSla(t);
            return (
              <li key={t.id}>
                <Link href={`/chamados/${t.id}`} className="block space-y-1.5 px-4 py-3">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-sm font-medium break-words">
                      <span className="font-mono text-xs text-muted-foreground">#{t.numero}</span> {t.titulo}
                    </span>
                    <span className="shrink-0">
                      <BadgeStatusChamado status={t.status} />
                    </span>
                  </span>
                  <BadgeTipo subcategoria={t.subcategoria} categoria={t.categoria} />
                  <span className="block text-xs text-muted-foreground">
                    {t.unidade ? `${t.unidade.codigo} ${t.unidade.nome} · ` : ""}
                    {t.quem_atende?.nome ?? "sem responsável"}
                  </span>
                  <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${COR_SLA[sla.estado]}`}>{sla.texto}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">Nº</TableHead>
                <TableHead>Chamado</TableHead>
                <TableHead>Unidade</TableHead>
                <TableHead className="hidden lg:table-cell">Solicitante</TableHead>
                <TableHead className="hidden lg:table-cell">Responsável</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>SLA (1ª resposta)</TableHead>
                <TableHead className="hidden xl:table-cell">Atualizado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {resultado.itens.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="vazio">
                    Nenhum chamado encontrado.
                  </TableCell>
                </TableRow>
              ) : (
                resultado.itens.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">#{t.numero}</TableCell>
                    <TableCell className="whitespace-normal">
                      <Link href={`/chamados/${t.id}`} className="font-medium break-words hover:underline">
                        {t.titulo}
                      </Link>
                      <div className="mt-0.5">
                        <BadgeTipo subcategoria={t.subcategoria} categoria={t.categoria} />
                      </div>
                    </TableCell>
                    <TableCell>
                      {t.unidade ? (
                        <>
                          <span className="font-mono text-xs text-fct-tinta">{t.unidade.codigo}</span> {t.unidade.nome}
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">{t.quem_abriu?.nome ?? "—"}</TableCell>
                    <TableCell className="hidden lg:table-cell">{t.quem_atende?.nome ?? <span className="text-muted-foreground">sem responsável</span>}</TableCell>
                    <TableCell>
                      <BadgeStatusChamado status={t.status} />
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const sla = situacaoSla(t);
                        return <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${COR_SLA[sla.estado]}`}>{sla.texto}</span>;
                      })()}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground xl:table-cell">{formatarDataHora(t.updated_at)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <div className="border-t px-4 py-3">
          <Paginacao pagina={resultado.pagina} paginas={resultado.paginas} total={resultado.total} tamanho={TAMANHO_PAGINA} params={params} />
        </div>
      </div>
    </>
  );
}
