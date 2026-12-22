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
import { linkChamados, SITUACOES } from "@/lib/chamados/situacoes";
import { TIPOS_CHAMADO } from "@/lib/chamados/tipos";
import { COR_SLA, situacaoSla } from "@/lib/chamados/sla";
import { podeAcessar } from "@/lib/nav";
import { CARTOES_CHAMADOS, lerFiltrosChamados, listarChamados, resumoChamados, TAMANHO_PAGINA } from "@/lib/data/chamados";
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
    prioridade: filtros.prioridade.join(",") || undefined,
    filial: filtros.filial.join(",") || undefined,
  };
  const temFiltro = Boolean(filtros.q || filtros.categoria.length || filtros.tipo.length || filtros.prioridade.length || filtros.filial.length || filtros.status !== "abertos" || filtros.visao !== "todos");

  // cada cartão conta e abre a mesma situação: o número é o tamanho da lista
  const VISUAL_CARTAO: Record<(typeof CARTOES_CHAMADOS)[number], { rotulo: string; classe: string }> = {
    sla_estourado: { rotulo: "SLA estourado", classe: resumo.sla_estourado ? "text-red-700" : "text-emerald-700" },
    sem_responsavel: { rotulo: "Abertos sem responsável", classe: "text-amber-700" },
    em_andamento: { rotulo: "Em andamento", classe: "text-sky-700" },
    aguardando: { rotulo: "Aguardando", classe: "text-violet-700" },
    resolvidos_30: { rotulo: "Resolvidos (30 dias)", classe: "text-emerald-700" },
  };
  const cartoes = CARTOES_CHAMADOS.map((situacao) => ({ ...VISUAL_CARTAO[situacao], situacao, valor: resumo[situacao], href: linkChamados({ situacao }) }));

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

      <form method="get" className="mb-4 grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[1fr_auto_auto_auto_auto_auto_auto_auto_auto] xl:items-center">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input name="q" defaultValue={filtros.q ?? ""} placeholder="Número ou título" className="pl-8" aria-label="Buscar chamado" />
        </div>
        <SelectNativo name="visao" defaultValue={filtros.visao} aria-label="Visão" className="xl:w-36">
          <option value="todos">Todos que vejo</option>
          <option value="meus">Abertos por mim</option>
          <option value="atendo">Que eu atendo</option>
        </SelectNativo>
        <SelectNativo name="status" defaultValue={filtros.status} aria-label="Situação" className="xl:w-44">
          {Object.entries(SITUACOES).map(([valor, { rotulo }]) => (
            <option key={valor} value={valor}>
              {rotulo}
            </option>
          ))}
          <option value="todos">Todas as situações</option>
          <optgroup label="Etapa">
            {Object.entries(STATUS_CHAMADO_LABEL).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
          </optgroup>
        </SelectNativo>
        <MultiSelecao
          name="tipo"
          vazio="Todos os tipos"
          plural="tipos"
          aria-label="Tipo do chamado"
          className="xl:w-40"
          defaultValue={filtros.tipo}
          opcoes={TIPOS_CHAMADO.map((t) => ({ valor: t.valor, rotulo: t.rotulo }))}
        />
        <MultiSelecao
          name="categoria"
          vazio="Todo setor"
          plural="setores"
          aria-label="Setor que atende"
          className="xl:w-32"
          defaultValue={filtros.categoria}
          opcoes={Object.entries(CATEGORIA_CHAMADO_LABEL).map(([valor, rotulo]) => ({ valor, rotulo }))}
        />
        <MultiSelecao
          name="prioridade"
          vazio="Toda prioridade"
          plural="prioridades"
          aria-label="Prioridade"
          className="xl:w-36"
          defaultValue={filtros.prioridade}
          opcoes={Object.entries(PRIORIDADE_LABEL).map(([valor, rotulo]) => ({ valor, rotulo }))}
        />
        <MultiSelecao
          name="filial"
          vazio="Toda unidade"
          plural="unidades"
          aria-label="Unidade"
          className="xl:w-36"
          defaultValue={filtros.filial}
          opcoes={unidades.map((u) => ({ valor: u.id, rotulo: `${u.codigo} — ${u.nome}` }))}
        />
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
        {temFiltro ? (
          <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/chamados" />}>
            Limpar
          </Button>
        ) : (
          <span />
        )}
      </form>

      <div className="rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">Nº</TableHead>
              <TableHead>Chamado</TableHead>
              <TableHead className="hidden md:table-cell">Unidade</TableHead>
              <TableHead className="hidden lg:table-cell">Solicitante</TableHead>
              <TableHead className="hidden lg:table-cell">Responsável</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead className="hidden md:table-cell">SLA (1ª resposta)</TableHead>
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
                  <TableCell>
                    <Link href={`/chamados/${t.id}`} className="font-medium hover:underline">
                      {t.titulo}
                    </Link>
                    <div className="mt-0.5">
                      <BadgeTipo subcategoria={t.subcategoria} categoria={t.categoria} />
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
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
                  <TableCell className="hidden md:table-cell">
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
        <div className="border-t px-4 py-3">
          <Paginacao pagina={resultado.pagina} paginas={resultado.paginas} total={resultado.total} tamanho={TAMANHO_PAGINA} params={params} />
        </div>
      </div>
    </>
  );
}
