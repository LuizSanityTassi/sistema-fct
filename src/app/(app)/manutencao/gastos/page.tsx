import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Search } from "lucide-react";
import { SelectNativo } from "@/components/form/campo";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { Paginacao } from "@/components/layout/paginacao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { exigirAcesso } from "@/lib/auth/session";
import { mesAtual, podeAprovarGastos, podeExcluirGastos, podeVerGastos, SECAO_GASTO_LABEL, SECOES_GASTO, type SituacaoGasto } from "@/lib/chamados/gastos";
import { ajustarLoja, lerFiltrosListaGastos, listarGastosDaAba, listarLojasComRegional, TAMANHO_PAGINA_GASTOS } from "@/lib/data/gastos";
import { formatarData, formatarMoeda, pluralizar } from "@/lib/formatos";
import { aprovarGasto, aprovarGastosEmLote, editarGasto, removerGasto } from "../../chamados/gastos-actions";
import { AprovarGasto } from "../../chamados/aprovar-gasto";
import { EditarGasto } from "../../chamados/editar-gasto";
import { AprovarLote, FORM_LOTE } from "./aprovar-lote";

export const metadata = { title: "Gastos · Manutenção" };

const NOME_MES = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

const ABAS: Record<SituacaoGasto, { rotulo: string; total: string; explica: string }> = {
  aprovados: { rotulo: "Aprovados", total: "Total aprovado", explica: "Só estes gastos entram nos totais da manutenção." },
  pendentes: { rotulo: "Não aprovados", total: "Aguardando aprovação", explica: "Não somam no total. Entram depois que a Equipe de manutenção aprova." },
  cancelados: { rotulo: "De chamado cancelado", total: "Em chamados cancelados", explica: "Não somam no total, mesmo os que já estavam aprovados." },
};

export default async function GastosPage({ searchParams }: PageProps<"/manutencao/gastos">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/manutencao/gastos"), searchParams]);
  // só Manutenção, admin e Equipe de manutenção (mesma regra do banco)
  if (!podeVerGastos(sessao)) notFound();

  const lojas = await listarLojasComRegional();
  const filtros = ajustarLoja(lerFiltrosListaGastos(sp), lojas);
  const lista = await listarGastosDaAba(filtros);
  const { aba } = filtros;
  const textos = ABAS[aba];
  const podeAprovar = podeAprovarGastos(sessao);
  const podeExcluir = podeExcluirGastos(sessao);
  const regionais = [...new Set(lojas.map((l) => l.regional).filter((r): r is string => !!r))].sort();
  const lojasDaRegional = filtros.regional ? lojas.filter((l) => l.regional === filtros.regional) : lojas;
  const periodo = filtros.mes ? `em ${NOME_MES.format(new Date(`${filtros.mes}-01T00:00:00Z`))}` : "em todos os meses";
  const params = {
    aba: aba === "aprovados" ? undefined : aba,
    q: filtros.q,
    mes: filtros.mes,
    regional: filtros.regional,
    filial: filtros.filial,
    secao: filtros.secao,
    autor: filtros.autor,
  };
  const inicio = aba === "aprovados" ? "/manutencao/gastos" : `/manutencao/gastos?aba=${aba}`;
  const temFiltro = Boolean(filtros.q || filtros.regional || filtros.filial || filtros.secao || filtros.autor || filtros.mes !== (aba === "aprovados" ? mesAtual() : undefined));
  const { resumo } = lista;

  return (
    <>
      <PageHeader
        eyebrow="Manutenção"
        titulo="Gastos"
        descricao="Gastos lançados nos chamados de manutenção. Busque, filtre, aprove, edite ou exclua."
        acoes={
          <Button variant="outline" nativeButton={false} render={<Link href="/manutencao" />}>
            <ArrowLeft data-icon="inline-start" />
            Painel
          </Button>
        }
      />

      <nav aria-label="Situação dos gastos" className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(ABAS) as SituacaoGasto[]).map((a) => (
          <Link
            key={a}
            href={a === "aprovados" ? "/manutencao/gastos" : `/manutencao/gastos?aba=${a}`}
            aria-current={a === aba ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${a === aba ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40"}`}
          >
            {ABAS[a].rotulo}
          </Link>
        ))}
      </nav>
      <p className="mb-4 text-sm text-muted-foreground">{textos.explica}</p>

      {/* key: quando os filtros mudam (inclusive em "Limpar"), os campos voltam a mostrar o que está valendo */}
      <form key={JSON.stringify(params)} method="get" className="mb-4 grid gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
        {params.aba && <input type="hidden" name="aba" value={params.aba} />}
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
        <Input type="month" name="mes" defaultValue={filtros.mes ?? ""} aria-label={aba === "aprovados" ? "Mês" : "Mês (vazio mostra todos)"} />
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
            <Button type="button" variant="ghost" nativeButton={false} render={<Link href={inicio} />}>
              Limpar
            </Button>
          )}
        </div>
      </form>

      <section className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <p className="rotulo">
            {textos.total} {periodo}
          </p>
          <p className={`mt-1 numero ${aba === "aprovados" ? "" : "text-amber-700"}`}>{formatarMoeda(resumo.total)}</p>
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
        {/* fica na tela mesmo com a lista vazia: é aqui que aparece o resultado da aprovação */}
        {aba === "pendentes" && podeAprovar && <AprovarLote action={aprovarGastosEmLote} />}
        <ul className="divide-y">
          {lista.itens.length === 0 && <li className="vazio">Nenhum gasto encontrado.</li>}
          {lista.itens.map((g) => {
            const visto = { id: g.id, ticket_id: g.ticketId, valor: String(g.valor), secao: g.secao, data_gasto: g.dataGasto, descricao: g.descricao ?? "" };
            const nome = `${SECAO_GASTO_LABEL[g.secao] ?? g.secao}: ${formatarMoeda(g.valor)} (chamado #${g.numero})`;
            return (
              <li key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
                {aba === "pendentes" && podeAprovar && (
                  <input type="checkbox" form={FORM_LOTE} name="gasto" value={JSON.stringify(visto)} aria-label={`Marcar ${nome}`} className="size-4 shrink-0 accent-[var(--primary)]" />
                )}
                <div className="min-w-0 flex-1 basis-56">
                  <Link href={`/chamados/${g.ticketId}`} className="font-medium break-words hover:underline">
                    #{g.numero} {g.titulo}
                  </Link>
                  {g.descricao && <p className="text-xs break-words">{g.descricao}</p>}
                  <p className="text-xs text-muted-foreground">
                    {formatarData(g.dataGasto)} · {SECAO_GASTO_LABEL[g.secao] ?? g.secao}
                    {g.unidade ? ` · ${g.unidade.codigo} ${g.unidade.nome}` : ""} · lançado por {g.autor ?? "—"}
                    {aba === "cancelados" ? ` · ${g.aprovado ? "estava aprovado" : "não aprovado"}` : ""}
                  </p>
                </div>
                <span className="ml-auto font-medium tabular-nums">{formatarMoeda(g.valor)}</span>
                <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
                  {aba === "pendentes" && podeAprovar && (
                    <AprovarGasto
                      gasto={{ id: g.id, ticketId: g.ticketId, secao: g.secao, valor: g.valor, dataGasto: g.dataGasto, descricao: g.descricao, aprovado: false }}
                      numero={g.numero}
                      action={aprovarGasto}
                    />
                  )}
                  <EditarGasto
                    gasto={{ id: g.id, secao: g.secao, valor: g.valor, descricao: g.descricao, dataGasto: g.dataGasto, aprovado: g.aprovado }}
                    action={editarGasto.bind(null, g.id)}
                  />
                  {podeExcluir && (
                    <ConfirmarAcao
                      titulo="Excluir este gasto?"
                      descricao={`${nome}. Não dá para desfazer.`}
                      rotuloBotao="Excluir"
                      rotuloConfirmar="Excluir"
                      variant="destructive"
                      action={removerGasto}
                      campos={{ id: g.id, ticket_id: g.ticketId }}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="border-t px-4 py-3">
          <Paginacao pagina={lista.pagina} paginas={lista.paginas} total={lista.total} tamanho={TAMANHO_PAGINA_GASTOS} params={params} />
        </div>
      </div>
    </>
  );
}
