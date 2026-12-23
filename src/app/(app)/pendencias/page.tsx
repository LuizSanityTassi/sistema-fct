import Link from "next/link";
import { ArrowRight, CircleCheckBig, CircleHelp } from "lucide-react";
import { AvisoVerificacaoIncompleta, PendenciasIndisponiveis } from "@/components/layout/aviso-pendencias";
import { PageHeader } from "@/components/layout/page-header";
import { exigirAcesso } from "@/lib/auth/session";
import { carregarPendencias } from "@/lib/data/pendencias";
import { COR_SEVERIDADE, ehNivel, nivelDaPendencia, ROTULO_SEVERIDADE } from "@/lib/pendencias-visual";
import { NiveisPrioridade, resumirNiveis } from "../dashboard/prioridades";

export const metadata = { title: "Central de pendências" };

export default async function PendenciasPage({ searchParams }: PageProps<"/pendencias">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/pendencias"), searchParams]);
  const central = await carregarPendencias(sessao);
  const { itens: todas, modulos } = central;
  const soMinhas = sp.minhas === "1";
  const areas = [...new Set(todas.map((p) => p.area))];
  const area = areas.find((a) => a === sp.area) ?? "";
  const nivel = ehNivel(sp.nivel) ? sp.nivel : "";
  const prazo = sp.prazo === "vencido" ? sp.prazo : "";
  const lista = todas.filter((p) => (!prazo || p.prazo === prazo) && (!soMinhas || p.minha) && (!area || p.area === area) && (!nivel || nivelDaPendencia(p) === nivel));
  const emDia = modulos.filter((m) => m.estado === "em_dia");
  const semVerificar = modulos.filter((m) => m.estado === "nao_verificado");
  const link = (extra: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const v = { minhas: soMinhas ? "1" : undefined, area: area || undefined, nivel: nivel || undefined, prazo: prazo || undefined, ...extra };
    for (const [k, x] of Object.entries(v)) if (x) q.set(k, x);
    const s = q.toString();
    return s ? `/pendencias?${s}` : "/pendencias";
  };
  const chip = (ativo: boolean) => `rounded-full border px-3 py-1 text-sm ${ativo ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40"}`;

  const cabecalho = <PageHeader eyebrow="Início" titulo="Central de pendências" descricao="O que precisa de ação agora, de todos os módulos que você usa. Clique para abrir a tela já filtrada." />;
  if (central.estado === "erro")
    return (
      <>
        {cabecalho}
        <PendenciasIndisponiveis className="rounded-xl border bg-card" />
      </>
    );

  return (
    <>
      {cabecalho}
      <AvisoVerificacaoIncompleta central={central} className="mb-4" />

      <section aria-label="Resumo">
        <NiveisPrioridade resumo={resumirNiveis(todas, modulos)} ativo={nivel} className="mb-4" />
      </section>

      <nav aria-label="Filtros" className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={link({ minhas: undefined, nivel: undefined, prazo: undefined })} aria-current={!soMinhas && !nivel && !prazo ? "page" : undefined} className={chip(!soMinhas && !nivel && !prazo)}>
          Todas ({todas.length})
        </Link>
        <Link href={link({ minhas: "1" })} aria-current={soMinhas ? "page" : undefined} className={chip(soMinhas)}>
          Minha responsabilidade ({todas.filter((p) => p.minha).length})
        </Link>
        {todas.some((p) => p.prazo === "vencido") && (
          <Link href={link({ nivel: undefined, prazo: prazo ? undefined : "vencido" })} aria-current={prazo ? "page" : undefined} className={chip(!!prazo)}>
            Prazo vencido ({todas.filter((p) => p.prazo === "vencido").length})
          </Link>
        )}
        {areas.length > 1 && <span className="mx-1 h-5 w-px bg-border" aria-hidden />}
        {areas.length > 1 &&
          [{ v: "", r: "Todos os módulos" }, ...areas.map((a) => ({ v: a, r: a }))].map((x) => (
            <Link key={x.v || "todas"} href={link({ area: x.v || undefined })} aria-current={area === x.v ? "page" : undefined} className={chip(area === x.v)}>
              {x.r}
            </Link>
          ))}
      </nav>

      {nivel === "em_dia" ? (
        emDia.length || semVerificar.length ? (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {semVerificar.map((m) => (
              <li key={m.area}>
                <Link href={m.href} className="cartao-interativo group flex items-center gap-3 rounded-xl border border-l-4 border-l-border bg-card px-4 py-3">
                  <CircleHelp className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="flex-1 text-sm font-semibold">{m.area}</span>
                  <span className="text-xs text-amber-800">não verificado</span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
            {emDia.map((m) => (
              <li key={m.area}>
                <Link href={m.href} className="cartao-interativo group flex items-center gap-3 rounded-xl border border-l-4 border-l-emerald-500 bg-card px-4 py-3">
                  <CircleCheckBig className="size-4 shrink-0 text-emerald-700" aria-hidden />
                  <span className="flex-1 text-sm font-semibold">{m.area}</span>
                  <span className="text-xs text-muted-foreground">nada pendente</span>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center">
            <p className="text-base font-semibold">Todos os módulos têm alguma pendência</p>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">Quando um módulo ficar sem pendência, ele aparece aqui.</p>
          </div>
        )
      ) : lista.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center">
          {central.estado === "parcial" ? <CircleHelp className="mb-3 size-10 text-muted-foreground" aria-hidden /> : <CircleCheckBig className="mb-3 size-10 text-emerald-600" aria-hidden />}
          <p className="text-base font-semibold">{todas.length ? "Nada nesse filtro" : central.estado === "parcial" ? "Nada pendente no que deu para verificar" : "Tudo certo por aqui"}</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {todas.length ? "Nenhuma pendência nesse filtro." : central.estado === "parcial" ? "Parte das consultas falhou; veja o aviso acima." : "Nenhuma pendência nos módulos que você usa. Quando algo precisar de ação, aparece aqui."}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {lista.map((p) => (
            <li key={p.id}>
              <Link href={p.href} className={`group flex items-center gap-4 rounded-xl border border-l-4 bg-card px-4 py-3 hover:border-primary/40 ${COR_SEVERIDADE[p.severidade].borda}`}>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${COR_SEVERIDADE[p.severidade].selo}`}>{ROTULO_SEVERIDADE[p.severidade]}</span>
                    <span className="text-xs text-muted-foreground">{p.area}</span>
                    {p.minha && <span className="rounded-full bg-fct-tinta/8 px-2 py-0.5 text-[11px] font-medium text-fct-tinta">sua</span>}
                  </span>
                  <span className="mt-1 block text-sm font-semibold">{p.titulo}</span>
                  {p.detalhe && <span className="block text-sm text-muted-foreground">{p.detalhe}</span>}
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
