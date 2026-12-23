import Link from "next/link";
import { Download, Search } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { PageHeader } from "@/components/layout/page-header";
import { Paginacao } from "@/components/layout/paginacao";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { carregarAso, lerFiltrosAso, TAMANHO_PAGINA } from "@/lib/data/aso";
import { listarUnidadesParaSelecao } from "@/lib/data/funcionarios";
import { formatarData, pluralizar } from "@/lib/formatos";
import { linkAso, ORDEM_ASO, SITUACAO_ASO } from "@/lib/rh/aso";
import { ASO_TIPO_LABEL } from "@/lib/rh/rotulos";
import { TEXTO } from "@/lib/tons";
import { BadgeAso } from "../funcionarios/[id]/documentos-aso";

export const metadata = { title: "ASO" };

export default async function AsoPage({ searchParams }: PageProps<"/rh/aso">) {
  const [, sp] = await Promise.all([exigirAcesso("/rh/aso"), searchParams]);
  const filtros = lerFiltrosAso(sp);
  const [unidades, { resumo, ...resultado }] = await Promise.all([listarUnidadesParaSelecao(), carregarAso(filtros)]);
  const situacaoUrl = filtros.situacao === "todos" ? undefined : SITUACAO_ASO[filtros.situacao].filtro;
  const params = { q: filtros.q, filial: filtros.filial, tipo: filtros.tipo, situacao: situacaoUrl };
  const temFiltro = Boolean(filtros.q || filtros.filial || filtros.tipo || situacaoUrl);

  return (
    <>
      <PageHeader
        eyebrow="Pessoas"
        titulo="ASO"
        descricao="Situação do Atestado de Saúde Ocupacional de cada funcionário em atividade. Vale o exame com a validade mais longa; o registro é feito na ficha de cada um."
      />

      <ul className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {ORDEM_ASO.map((s) => (
          <li key={s}>
            <Link
              href={linkAso(s)}
              aria-current={filtros.situacao === s ? "page" : undefined}
              className={`cartao-interativo flex h-full flex-col rounded-xl border bg-card p-4 ${filtros.situacao === s ? "ring-2 ring-ring" : ""}`}
            >
              <span className="rotulo">{SITUACAO_ASO[s].rotulo}</span>
              <span className={`mt-1 numero ${resumo[s] ? TEXTO[SITUACAO_ASO[s].tom] : "text-muted-foreground"}`}>{resumo[s].toLocaleString("pt-BR")}</span>
            </Link>
          </li>
        ))}
      </ul>

      <form method="get" className="mb-4 grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[minmax(12rem,1fr)_auto_auto_auto_auto_auto] xl:items-center">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input name="q" defaultValue={filtros.q ?? ""} placeholder="Nome do funcionário" className="pl-8" aria-label="Buscar por funcionário" />
        </div>
        <SelectNativo name="filial" defaultValue={filtros.filial ?? ""} aria-label="Unidade" className="xl:w-48">
          <option value="">Todas as unidades</option>
          {unidades.map((u) => (
            <option key={u.id} value={u.id}>
              {u.codigo} — {u.nome}
            </option>
          ))}
        </SelectNativo>
        <SelectNativo name="tipo" defaultValue={filtros.tipo ?? ""} aria-label="Tipo de exame" className="xl:w-40">
          <option value="">Todos os tipos</option>
          {Object.entries(ASO_TIPO_LABEL).map(([valor, rotulo]) => (
            <option key={valor} value={valor}>
              {rotulo}
            </option>
          ))}
        </SelectNativo>
        <SelectNativo name="situacao" defaultValue={situacaoUrl ?? ""} aria-label="Situação" className="xl:w-48">
          <option value="">Todas as situações</option>
          {ORDEM_ASO.map((s) => (
            <option key={s} value={SITUACAO_ASO[s].filtro}>
              {SITUACAO_ASO[s].rotulo}
            </option>
          ))}
        </SelectNativo>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
        {temFiltro && (
          <Button type="button" variant="ghost" nativeButton={false} render={<Link href="/rh/aso" />}>
            Limpar
          </Button>
        )}
      </form>

      <div className="rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Funcionário</TableHead>
              <TableHead className="hidden sm:table-cell">Unidade</TableHead>
              <TableHead className="hidden md:table-cell">Tipo</TableHead>
              <TableHead className="hidden lg:table-cell">Exame</TableHead>
              <TableHead className="hidden sm:table-cell">Validade</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead className="w-24 text-right">
                <span className="sr-only">Laudo</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {resultado.itens.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="vazio">
                  {temFiltro ? "Nenhum funcionário nesse filtro." : "Nenhum funcionário em atividade."}
                </TableCell>
              </TableRow>
            ) : (
              resultado.itens.map(({ funcionario: f, exame, situacao, anteriores }) => (
                <TableRow key={f.id}>
                  <TableCell>
                    <Link href={`/rh/funcionarios/${f.id}?aba=documentos#aso`} className="font-medium hover:underline">
                      {f.nome}
                    </Link>
                    {anteriores > 0 && <p className="text-xs text-muted-foreground">{pluralizar(anteriores, "outro exame na ficha", "outros exames na ficha")}</p>}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {f.branches ? (
                      <>
                        <span className="font-mono text-xs text-fct-tinta">{f.branches.codigo}</span> {f.branches.nome}
                      </>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{exame ? ASO_TIPO_LABEL[exame.tipo] : "—"}</TableCell>
                  <TableCell className="hidden lg:table-cell">{formatarData(exame?.data_realizacao)}</TableCell>
                  <TableCell className="hidden sm:table-cell">{formatarData(exame?.data_validade)}</TableCell>
                  <TableCell>{exame ? <BadgeAso validade={exame.data_validade} /> : <Status tom={SITUACAO_ASO[situacao].tom}>Sem ASO</Status>}</TableCell>
                  <TableCell className="text-right">
                    {exame?.storage_path && (
                      <a href={`/api/arquivos/aso/${exame.id}`} className="inline-flex items-center gap-1 text-sm text-fct-tinta underline">
                        <Download className="size-3.5" aria-hidden /> Laudo
                      </a>
                    )}
                  </TableCell>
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
