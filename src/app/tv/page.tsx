// Painel da TV (pedido do Luiz em 04/12/2026, item 3 de "faz os 6 em ordem", ideia da NGV): tela cheia, sem menu, para
// a TV da loja ou do escritório. Venda de hoje (o robô lê a cada 10 min), meta do dia e do mês e o ranking: dos
// vendedores, quando é uma loja; das lojas, quando é a rede ou uma regional. Atualiza sozinha a cada 5 minutos.
// Quem vê: quem vê o Painel de vendas; o banco filtra (gerente só a loja dele, coordenador só a regional dele).
import Image from "next/image";
import Link from "next/link";
import { AtualizaSozinho } from "@/app/(app)/vendas/atualiza-sozinho";
import { exigirAcesso } from "@/lib/auth/session";
import {
  chaveMetaFilial,
  chaveMetaVendedor,
  ehRegionalVendas,
  ehTele,
  horaNoBrasil,
  metasDoMes,
  REGIONAIS_VENDAS,
  somar,
  ultimoDia,
  ultimoDiaVendas,
  vendasPorFilial,
  vendedoresNoPeriodo,
  type LinhaFilialVendas,
  type RegionalVendas,
} from "@/lib/data/vendas";
import { cn } from "cn";
import { RelogioTv, TelaCheia } from "./relogio-tv";

export const metadata = { title: "Painel da TV" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`;
const MEDALHA = ["bg-fct-yellow text-fct-tinta", "bg-slate-200 text-slate-900", "bg-amber-700 text-white"];

/** Barra de progresso da meta, com a marca de onde deveria estar hoje. */
function Barra({ valor, meta, esperado }: { valor: number; meta: number; esperado?: number }) {
  const p = meta > 0 ? Math.min(100, (valor / meta) * 100) : 0;
  const e = esperado && meta > 0 ? Math.min(100, (esperado / meta) * 100) : null;
  const noRitmo = e === null || p >= e;
  return (
    <div className="relative h-[1.6vh] overflow-visible rounded-full bg-white/10">
      <div className={cn("h-full rounded-full", noRitmo ? "bg-emerald-400" : "bg-fct-yellow")} style={{ width: `${p}%` }} />
      {e !== null && <div className="absolute -top-[0.6vh] h-[2.8vh] w-[0.25vw] rounded bg-white" style={{ left: `calc(${e}% - 0.12vw)` }} title="onde deveria estar hoje" />}
    </div>
  );
}

export default async function TvPage({ searchParams }: PageProps<"/tv">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/tv"), searchParams]);
  const soLoja = sessao.papel === "gerente";
  const coord = sessao.papel === "coordenador";
  const minhaRegional: RegionalVendas | null = coord && ehRegionalVendas(sessao.regional) ? sessao.regional : null;
  const filialPedida = typeof sp.filial === "string" && UUID.test(sp.filial) ? sp.filial : "";
  const regPedida = typeof sp.regional === "string" && ehRegionalVendas(sp.regional) ? sp.regional : "";

  // o dia da tela: hoje (parcial) quando o robô de hoje já leu; senão ontem
  const ultimo = await ultimoDiaVendas();
  const dia = ultimo.dia;
  const inicioMes = `${dia.slice(0, 7)}-01`;
  const querVendedores = !!filialPedida || soLoja;
  const [listaDia, listaMes, metas, vendDia, vendMes] = await Promise.all([
    vendasPorFilial(dia, dia),
    vendasPorFilial(inicioMes, dia),
    metasDoMes(inicioMes),
    querVendedores ? vendedoresNoPeriodo(dia, dia) : Promise.resolve([]),
    querVendedores ? vendedoresNoPeriodo(inicioMes, dia) : Promise.resolve([]),
  ]);

  // as lojas que a pessoa vê (o banco já filtrou), sem as centrais de televendas
  const lojas = [...new Map([...listaMes, ...listaDia].filter((l) => !ehTele(l)).map((l) => [l.branchId, l])).values()].sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
  let filial = filialPedida && lojas.some((l) => l.branchId === filialPedida) ? filialPedida : "";
  if (!filial && soLoja && lojas.length === 1) filial = lojas[0].branchId;
  const regional: RegionalVendas | "" = filial ? "" : coord ? (minhaRegional ?? "") : regPedida;
  const noEscopo = (l: LinhaFilialVendas) => (filial ? l.branchId === filial : regional ? l.regional === regional : true);
  const diaEsc = listaDia.filter(noEscopo);
  const mesEsc = listaMes.filter(noEscopo);
  const tDia = somar(diaEsc);
  const tMes = somar(mesEsc);
  const metaMes = mesEsc.reduce((s, l) => s + (metas.get(chaveMetaFilial(l)) ?? 0), 0);
  const loja = filial ? lojas.find((l) => l.branchId === filial) : undefined;
  const escopo = loja ? `${loja.codigo} · ${loja.nome}` : regional ? `Regional ${regional}` : soLoja ? "Suas lojas" : "Rede FCT";

  // meta do dia = o que falta da meta (até ontem) dividido pelos dias que sobram, contando hoje
  const [ano, mes] = dia.split("-").map(Number);
  const diasNoMes = ultimoDia(ano, mes);
  const diaNum = Number(dia.slice(8, 10));
  const restantes = diasNoMes - diaNum + 1;
  const ateOntem = tMes.venda - tDia.venda;
  const metaDia = ultimo.parcial && metaMes > 0 ? Math.max(0, metaMes - ateOntem) / restantes : null;
  const esperadoMes = metaMes > 0 ? (metaMes * diaNum) / diasNoMes : 0;
  const faltaMes = Math.max(0, metaMes - tMes.venda);
  const porDiaFalta = restantes - (ultimo.parcial ? 1 : 0) > 0 ? faltaMes / (restantes - (ultimo.parcial ? 1 : 0)) : 0;

  // ranking: vendedores da loja ou lojas do escopo
  const metaVendMes = new Map(vendMes.map((v) => [v.vendedorCodigo, v.venda]));
  const rankingVend = filial
    ? vendDia
        .filter((v) => v.branchId === filial && !v.televendas && v.venda > 0)
        .sort((a, b) => b.venda - a.venda)
        .slice(0, 10)
        .map((v) => {
          const meta = metas.get(chaveMetaVendedor(v.vendedorCodigo)) ?? 0;
          return { chave: String(v.vendedorCodigo), nome: v.vendedorNome, venda: v.venda, sub: `${v.atendimentos} atend.`, metaPct: meta > 0 ? ((metaVendMes.get(v.vendedorCodigo) ?? 0) / meta) * 100 : null };
        })
    : [];
  const mesPorLoja = new Map(listaMes.map((l) => [l.branchId, l]));
  const rankingLojas = !filial
    ? diaEsc
        .filter((l) => !ehTele(l) && l.venda > 0)
        .sort((a, b) => b.venda - a.venda)
        .slice(0, 12)
        .map((l) => {
          const meta = metas.get(chaveMetaFilial(l)) ?? 0;
          return { chave: l.branchId, nome: `${l.codigo} ${l.nome}`, venda: l.venda, sub: `${l.atendimentos} atend.`, metaPct: meta > 0 ? ((mesPorLoja.get(l.branchId)?.venda ?? 0) / meta) * 100 : null };
        })
    : [];
  const ranking = filial ? rankingVend : rankingLojas;
  const topo = ranking[0]?.venda ?? 0;
  // rede inteira: as 3 regionais lado a lado
  const regionais =
    !filial && !regional && !soLoja && !coord
      ? REGIONAIS_VENDAS.map((r) => {
          const ls = listaMes.filter((l) => l.regional === r);
          const m = ls.reduce((s, l) => s + (metas.get(chaveMetaFilial(l)) ?? 0), 0);
          return { r, hoje: somar(listaDia.filter((l) => l.regional === r)).venda, mes: somar(ls).venda, meta: m };
        })
      : [];
  const trocar = (q: Record<string, string>) => `/tv?${new URLSearchParams(q).toString()}`;
  const podeTrocar = lojas.length > 1 || (!soLoja && !coord);

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#0e1522] text-white">
      <AtualizaSozinho minutos={5} />
      <header className="flex h-[11vh] shrink-0 items-center justify-between gap-[2vw] border-b-[0.6vh] border-fct-red bg-[#121b2b] px-[2.5vw]">
        <div className="flex min-w-0 items-center gap-[1.5vw]">
          <Image src="/marca/fct-emblema.png" alt="FCT" width={96} height={96} className="h-[7vh] w-auto" priority />
          <div className="min-w-0">
            <p className="text-[1.1vw] font-medium tracking-wide text-fct-yellow uppercase">{ultimo.parcial ? "Vendas de hoje" : "Vendas de ontem"}</p>
            <h1 className="truncate font-heading text-[2.4vw] leading-tight">{escopo}</h1>
          </div>
        </div>
        <RelogioTv />
      </header>

      {!listaMes.length ? (
        <main className="flex flex-1 items-center justify-center text-[2vw] text-white/60">Ainda sem vendas guardadas para este mês.</main>
      ) : (
        <main className="grid min-h-0 flex-1 grid-cols-[1.05fr_1fr] gap-[2vw] p-[2.2vw]">
          <section className="flex min-h-0 flex-col gap-[2vh]">
            <div className="rounded-[1.2vw] bg-white/[0.06] p-[2vw]">
              <p className="text-[1.3vw] text-white/60">{ultimo.parcial ? `Hoje, até ${ultimo.lidoEm ? horaNoBrasil(ultimo.lidoEm) : "agora"}` : "Ontem (o robô de hoje ainda não leu)"}</p>
              <p className="font-heading text-[6.5vw] leading-none tabular-nums">{reais(tDia.venda)}</p>
              <div className="mt-[1.5vh] flex flex-wrap gap-x-[2.5vw] gap-y-[0.5vh] text-[1.5vw] text-white/80">
                <span>
                  <strong className="tabular-nums text-white">{tDia.atendimentos.toLocaleString("pt-BR")}</strong> atendimentos
                </span>
                {tDia.ticket !== null && (
                  <span>
                    ticket <strong className="tabular-nums text-white">{tDia.ticket.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</strong>
                  </span>
                )}
              </div>
              {metaDia !== null && metaDia > 0 && (
                <div className="mt-[2.5vh] space-y-[1vh]">
                  <div className="flex items-baseline justify-between text-[1.4vw]">
                    <span className="text-white/60">Meta do dia {reais(metaDia)}</span>
                    <strong className={cn("tabular-nums", tDia.venda >= metaDia ? "text-emerald-300" : "text-fct-yellow")}>{pct((tDia.venda / metaDia) * 100)}</strong>
                  </div>
                  <Barra valor={tDia.venda} meta={metaDia} />
                </div>
              )}
            </div>

            <div className="rounded-[1.2vw] bg-white/[0.06] p-[2vw]">
              <div className="flex items-baseline justify-between gap-4">
                <p className="text-[1.3vw] text-white/60">No mês</p>
                {metaMes > 0 && <p className="text-[1.3vw] text-white/60">meta {reais(metaMes)}</p>}
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <p className="font-heading text-[4vw] leading-tight tabular-nums">{reais(tMes.venda)}</p>
                {metaMes > 0 && <p className={cn("font-heading text-[3.2vw] tabular-nums", tMes.venda >= esperadoMes ? "text-emerald-300" : "text-fct-yellow")}>{pct((tMes.venda / metaMes) * 100)}</p>}
              </div>
              {metaMes > 0 ? (
                <div className="mt-[1.5vh] space-y-[1.2vh]">
                  <Barra valor={tMes.venda} meta={metaMes} esperado={esperadoMes} />
                  <p className="text-[1.3vw] text-white/70">
                    {faltaMes > 0 ? (
                      <>
                        Faltam <strong className="text-white">{reais(faltaMes)}</strong>
                        {porDiaFalta > 0 && (
                          <>
                            {" "}
                            · <strong className="text-white">{reais(porDiaFalta)}</strong> por dia
                          </>
                        )}
                      </>
                    ) : (
                      <strong className="text-emerald-300">Meta do mês batida!</strong>
                    )}
                    <span className="text-white/50"> · a marca branca é onde deveria estar hoje</span>
                  </p>
                </div>
              ) : (
                <p className="mt-[1vh] text-[1.2vw] text-white/50">Sem meta cadastrada para este mês.</p>
              )}
            </div>

            {regionais.length > 0 && (
              <div className="grid grid-cols-3 gap-[1vw]">
                {regionais.map((g) => (
                  <div key={g.r} className="rounded-[1vw] bg-white/[0.06] p-[1.2vw]">
                    <p className="text-[1.2vw] text-white/60">{g.r}</p>
                    <p className="font-heading text-[2vw] tabular-nums">{reais(g.hoje)}</p>
                    {g.meta > 0 ? (
                      <div className="mt-[0.8vh] space-y-[0.6vh]">
                        <Barra valor={g.mes} meta={g.meta} esperado={(g.meta * diaNum) / diasNoMes} />
                        <p className="text-[1vw] text-white/60">mês {pct((g.mes / g.meta) * 100)} da meta</p>
                      </div>
                    ) : (
                      <p className="text-[1vw] text-white/60">mês {reais(g.mes)}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="flex min-h-0 flex-col rounded-[1.2vw] bg-white/[0.06] p-[2vw]">
            <div className="mb-[1.5vh] flex items-baseline justify-between">
              <h2 className="font-heading text-[1.9vw]">{filial ? "Vendedores" : "Lojas"} {ultimo.parcial ? "hoje" : "ontem"}</h2>
              <span className="text-[1.1vw] text-white/50">% = meta do mês</span>
            </div>
            {ranking.length === 0 ? (
              <p className="flex flex-1 items-center justify-center text-[1.5vw] text-white/50">Ainda sem vendas no dia.</p>
            ) : (
              <ol className="flex min-h-0 flex-1 flex-col justify-start gap-[1vh]">
                {ranking.map((x, i) => (
                  <li key={x.chave} className="grid grid-cols-[3.2vw_1fr_auto_5vw] items-center gap-[1vw]">
                    <span className={cn("flex size-[2.8vw] items-center justify-center rounded-full font-heading text-[1.4vw]", MEDALHA[i] ?? "bg-white/10 text-white/80")}>{i + 1}</span>
                    <div className="min-w-0">
                      <p className="truncate text-[1.5vw] leading-tight">{x.nome}</p>
                      <div className="mt-[0.4vh] h-[0.7vh] rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-fct-red" style={{ width: `${topo > 0 ? Math.max(2, (x.venda / topo) * 100) : 0}%` }} />
                      </div>
                    </div>
                    <span className="text-right">
                      <span className="block font-heading text-[1.6vw] tabular-nums">{reais(x.venda)}</span>
                      <span className="block text-[0.9vw] text-white/50">{x.sub}</span>
                    </span>
                    <span className={cn("text-right text-[1.4vw] font-semibold tabular-nums", x.metaPct === null ? "text-white/30" : x.metaPct >= (diaNum / diasNoMes) * 100 ? "text-emerald-300" : "text-fct-yellow")}>
                      {x.metaPct === null ? "—" : pct(x.metaPct)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </main>
      )}

      <footer className="flex h-[4.5vh] shrink-0 items-center justify-between gap-4 px-[2.5vw] text-[0.9vw] text-white/40">
        <span>Atualiza sozinho a cada 5 minutos · venda do robô do Trier (a cada 10 min)</span>
        <span className="flex items-center gap-3">
          {podeTrocar && (
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-md border border-white/20 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">Trocar</summary>
              <div className="absolute right-0 bottom-9 z-10 grid max-h-[70vh] w-[34vw] grid-cols-2 gap-1 overflow-auto rounded-lg border border-white/15 bg-[#121b2b] p-2 text-xs text-white/80 shadow-xl">
                {!soLoja && !coord && (
                  <>
                    <Link href="/tv" className="rounded px-2 py-1 hover:bg-white/10">
                      Rede
                    </Link>
                    {REGIONAIS_VENDAS.map((r) => (
                      <Link key={r} href={trocar({ regional: r })} className="rounded px-2 py-1 hover:bg-white/10">
                        Regional {r}
                      </Link>
                    ))}
                  </>
                )}
                {(soLoja || coord) && (
                  <Link href="/tv" className="col-span-2 rounded px-2 py-1 hover:bg-white/10">
                    {coord ? `Regional ${minhaRegional ?? ""}` : "Todas as suas lojas"}
                  </Link>
                )}
                {lojas.map((l) => (
                  <Link key={l.branchId} href={trocar({ filial: l.branchId })} className="truncate rounded px-2 py-1 hover:bg-white/10">
                    {l.codigo} {l.nome}
                  </Link>
                ))}
              </div>
            </details>
          )}
          <Link href="/vendas" className="rounded-md border border-white/20 px-2.5 py-1 text-xs text-white/70 hover:bg-white/10">
            Voltar ao portal
          </Link>
          <TelaCheia />
        </span>
      </footer>
    </div>
  );
}
