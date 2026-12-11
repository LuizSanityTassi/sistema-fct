import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { exigirAcesso } from "@/lib/auth/session";
import { rotuloTipo } from "@/lib/chamados/tipos";
import { descreverHorasMedias, filaSetor, resumoFilaSetor } from "@/lib/data/fila-setor";
import { descreverPeriodo } from "@/lib/formatos";
import { BadgePrioridade, BadgeStatusChamado } from "../chamados/badges-chamado";

export const metadata = { title: "Manutenção" };

const LISTA = "/chamados?categoria=manutencao";

function Kpi({ rotulo, valor, nota, href, tom }: { rotulo: string; valor: string | number; nota?: string | null; href: string; tom?: string }) {
  return (
    <Link href={href} className="block rounded-xl border bg-card p-4 transition-colors hover:border-primary/40">
      <p className="rotulo">{rotulo}</p>
      <p className={`mt-1 numero ${tom ?? ""}`}>{valor}</p>
      {nota && <p className="text-xs text-muted-foreground">{nota}</p>}
    </Link>
  );
}

export default async function ManutencaoPage() {
  await exigirAcesso("/manutencao");
  const [fila, chamados] = await Promise.all([resumoFilaSetor("manutencao"), filaSetor("manutencao", 10)]);

  return (
    <>
      <PageHeader
        eyebrow="Manutenção"
        titulo="Manutenção"
        descricao="Fila de chamados de manutenção das lojas: elétrica, ar-condicionado, geladeira, fachada e reparos."
        acoes={
          <Button nativeButton={false} render={<Link href="/chamados/novo?categoria=manutencao&tipo=manutencoes" />}>
            <Plus data-icon="inline-start" />
            Novo chamado
          </Button>
        }
      />

      <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi rotulo="Chamados em aberto" valor={fila.abertos} nota={`${fila.semResponsavel} sem responsável`} href={LISTA} />
        <Kpi
          rotulo="Urgentes"
          valor={fila.urgentes}
          nota={fila.criticos > 0 ? `${fila.criticos} crítico(s)` : "prioridade alta ou crítica"}
          href={`${LISTA}&prioridade=${fila.criticos > 0 ? "critica" : "alta"}`}
          tom={fila.urgentes > 0 ? "text-red-700" : undefined}
        />
        <Kpi rotulo="Aguardando" valor={fila.aguardando} nota={`${fila.aguardandoTerceiro} com terceiro (fornecedor, técnico)`} href={`${LISTA}&status=aguardando_terceiro`} />
        <Kpi rotulo="Resolvidos (30 dias)" valor={fila.resolvidos30} nota={descreverHorasMedias(fila.horasMedias)} href={`${LISTA}&status=resolvido`} tom="text-emerald-700" />
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border bg-card lg:col-span-2">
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
                      {c.quem_atende?.nome ?? "sem responsável"} · há {descreverPeriodo(c.created_at) ?? "pouco"}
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

        <section className="rounded-xl border bg-card">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-sm font-semibold">Em aberto por loja</h2>
            <Link href="/chamados/indicadores" className="text-xs text-fct-tinta underline">
              indicadores
            </Link>
          </div>
          {fila.porLoja.length === 0 ? (
            <p className="border-t px-5 py-5 text-sm text-muted-foreground">Nenhuma loja com chamado em aberto.</p>
          ) : (
            <ul className="space-y-1 border-t px-5 py-4 text-sm">
              {fila.porLoja.slice(0, 12).map((l) => (
                <li key={l.id ?? "-"} className="flex justify-between gap-3">
                  {l.id ? (
                    <Link href={`${LISTA}&filial=${l.id}`} className="truncate hover:underline" title={l.nome}>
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
