import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Search } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { Paginacao } from "@/components/layout/paginacao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { mesAtual, podeExcluirGastos, podeVerGastos, SECAO_GASTO_LABEL, SECOES_GASTO } from "@/lib/chamados/gastos";
import { lerFiltrosListaGastos, listarGastosDoMes, listarLojasComRegional, TAMANHO_PAGINA_GASTOS } from "@/lib/data/gastos";
import { formatarData, formatarMoeda, pluralizar } from "@/lib/formatos";
import { editarGasto, removerGasto } from "../../chamados/gastos-actions";
import { EditarGasto } from "../../chamados/editar-gasto";

export const metadata = { title: "Gastos do mês · Manutenção" };

const NOME_MES = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function GastosDoMesPage({ searchParams }: PageProps<"/manutencao/gastos">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/manutencao/gastos"), searchParams]);
  // só Manutenção, admin e Equipe de manutenção (mesma regra do banco)
  if (!podeVerGastos(sessao)) notFound();

  const filtros = lerFiltrosListaGastos(sp);
  const [lista, lojas] = await Promise.all([listarGastosDoMes(filtros), listarLojasComRegional()]);
  const regionais = [...new Set(lojas.map((l) => l.regional).filter((r): r is string => !!r))].sort();
  const lojasDaRegional = filtros.regional ? lojas.filter((l) => l.regional === filtros.regional) : lojas;
  const nomeMes = NOME_MES.format(new Date(`${filtros.mes}-01T00:00:00Z`));
  const params = {
    q: filtros.q,
    mes: filtros.mes,
    regional: filtros.regional,
    filial: filtros.filial,
    secao: filtros.secao,
    autor: filtros.autor,
  };
  const temFiltro = Boolean(filtros.q || filtros.regional || filtros.filial || filtros.secao || filtros.autor || filtros.mes !== mesAtual());
  const { resumo } = lista;

  return (
    <>
      <PageHeader
        eyebrow="Manutenção"
        titulo="Gastos do mês"
        descricao="Todos os gastos lançados nos chamados de manutenção. Busque, filtre, edite ou exclua."
        acoes={
          <Button variant="outline" nativeButton={false} render={<Link href="/manutencao" />}>
            <ArrowLeft data-icon="inline-start" />
            Painel
          </Button>
        }
      />

      <form method="get" className="mb-4 grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2 lg:col-span-4">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            name="q"
            defaultValue={filtros.q ?? ""}
            placeholder="Buscar por descrição, nº ou título do chamado, loja ou quem lançou"
            className="pl-8"
            aria-label="Buscar gasto"
          />
        </div>
        <Input type="month" name="mes" defaultValue={filtros.mes} aria-label="Mês" />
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
        <SelectNativo name="secao" defaultValue={filtros.secao ?? ""} aria-label="Seção">
          <option value="">Todas as seções</option>
          {SECOES_GASTO.map((s) => (
            <option key={s.valor} value={s.valor}>
              {s.rotulo}
            </option>
          ))}
        </SelectNativo>
        <SelectNativo name="autor" defaultValue={filtros.autor ?? ""} aria-label="Lançado por" className="lg:col-span-2">
          <option value="">Lançado por qualquer pessoa</option>
          {lista.autores.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nome}
            </option>
          ))}
        </SelectNativo>
        <div className="flex gap-2 lg:col-span-2 lg:justify-end">
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
          {temFiltro && (
            <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/manutencao/gastos" />}>
              Limpar
            </Button>
          )}
        </div>
      </form>

      <section className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <p className="rotulo">Total em {nomeMes}</p>
          <p className="mt-1 numero">{formatarMoeda(resumo.total)}</p>
          <p className="text-xs text-muted-foreground">
            {pluralizar(resumo.quantidade, "gasto", "gastos")} em {pluralizar(resumo.chamados, "chamado", "chamados")}
          </p>
        </div>
        {SECOES_GASTO.map((s) => (
          <div key={s.valor} className="rounded-xl border bg-card p-4">
            <p className="rotulo">{s.rotulo}</p>
            <p className="mt-1 numero">{formatarMoeda(resumo.porSecao[s.valor])}</p>
          </div>
        ))}
      </section>

      <div className="rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">Data</TableHead>
              <TableHead>Chamado</TableHead>
              <TableHead className="hidden md:table-cell">Loja</TableHead>
              <TableHead>Seção</TableHead>
              <TableHead className="hidden lg:table-cell">Lançado por</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead className="w-40" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lista.itens.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="vazio">
                  Nenhum gasto encontrado.
                </TableCell>
              </TableRow>
            ) : (
              lista.itens.map((g) => (
                <TableRow key={g.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatarData(g.dataGasto)}</TableCell>
                  <TableCell>
                    <Link href={`/chamados/${g.ticketId}`} className="font-medium hover:underline">
                      #{g.numero} {g.titulo}
                    </Link>
                    {g.descricao && <p className="mt-0.5 text-xs text-muted-foreground">{g.descricao}</p>}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {g.unidade ? (
                      <>
                        <span className="font-mono text-xs text-fct-tinta">{g.unidade.codigo}</span> {g.unidade.nome}
                      </>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>{SECAO_GASTO_LABEL[g.secao] ?? g.secao}</TableCell>
                  <TableCell className="hidden lg:table-cell">{g.autor ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatarMoeda(g.valor)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <EditarGasto
                        gasto={{ id: g.id, secao: g.secao, valor: g.valor, descricao: g.descricao, dataGasto: g.dataGasto }}
                        action={editarGasto.bind(null, g.id)}
                      />
                      {podeExcluirGastos(sessao) && (
                        <ConfirmarAcao
                          titulo="Excluir este gasto?"
                          descricao={`${SECAO_GASTO_LABEL[g.secao] ?? g.secao}: ${formatarMoeda(g.valor)} (chamado #${g.numero}). Não dá para desfazer.`}
                          rotuloBotao="Excluir"
                          rotuloConfirmar="Excluir"
                          variant="destructive"
                          action={removerGasto}
                          campos={{ id: g.id, ticket_id: g.ticketId }}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <div className="border-t px-4 py-3">
          <Paginacao pagina={lista.pagina} paginas={lista.paginas} total={lista.total} tamanho={TAMANHO_PAGINA_GASTOS} params={params} />
        </div>
      </div>
    </>
  );
}
