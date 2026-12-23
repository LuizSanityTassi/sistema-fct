import { Suspense } from "react";
import Link from "next/link";
import { CircleCheckBig, LayoutGrid } from "lucide-react";
import { AvisoFalhas } from "@/components/layout/aviso";
import { DadosAtualizados } from "@/components/layout/dados-atualizados";
import { AvisoVerificacaoIncompleta, PendenciasIndisponiveis } from "@/components/layout/aviso-pendencias";
import { EstadoVazio, LinkPainel, Painel } from "@/components/layout/painel";
import { SetaLink } from "@/components/layout/seta-link";
import { Esqueleto } from "@/components/ui/skeleton";
import { acoesDaPessoa } from "@/lib/acoes-rapidas";
import { getSessao, type Sessao } from "@/lib/auth/session";
import { ACOES_AUDITADAS, ENTIDADES_AUDITADAS } from "@/lib/data/auditoria";
import { dados, mensagemDoErro } from "@/lib/data/consulta";
import { carregarComparativos, periodos } from "@/lib/data/dashboard-comparativos";
import { carregarPendencias } from "@/lib/data/pendencias";
import { formatarDataHora, pluralizar } from "@/lib/formatos";
import { indicadoresDoInicio } from "@/lib/inicio";
import { fontesDoPainel } from "@/lib/integracoes/frescor";
import { grupoDaRota, navParaPapel, podeAcessar } from "@/lib/nav";
import type { CentralPendencias, EstadoModulo } from "@/lib/pendencias/central";
import { CHAVES_RECURSOS } from "@/lib/recursos";
import { rotuloCargo } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { CartaoComparativo } from "../dashboard/cartao-comparativo";
import { ListaPrioridades } from "../dashboard/prioridades";
import { SuasTelas } from "./suas-telas";

export const metadata = { title: "Portal de Gestão" };

type Central = Promise<CentralPendencias>;
const NO_INICIO = 6;

/** Página inicial: o que fazer agora, as telas que a pessoa usa e os números do cargo dela. As consultas entram conforme chegam. */
export default async function PortalPage() {
  const sessao = await getSessao();
  const pode = (rota: string) => podeAcessar(sessao.papel, rota, sessao.telasExtras, sessao.bloqueios);
  const central = carregarPendencias(sessao); // uma leitura só para a lista, as ações e os módulos
  const agora = new Date();
  const hojeTexto = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(agora);
  const hora = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hour12: false, timeZone: "America/Sao_Paulo" }).format(agora));
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const administra = sessao.papel === "admin";

  return (
    <>
      <header className="mb-5 border-l-[3px] border-fct-red pl-4">
        <h1 className="text-[1.375rem] leading-7 sm:text-2xl sm:leading-8">
          {saudacao}, {sessao.nome.split(" ")[0]}
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {hojeTexto.charAt(0).toUpperCase() + hojeTexto.slice(1)} · {rotuloCargo(sessao.cargo, sessao.adminSistema, sessao.equipeManutencao)}
        </p>
      </header>

      <div className="mb-8 grid items-start gap-4 lg:grid-cols-3">
        <Suspense fallback={<Esqueleto className="h-96 rounded-xl lg:col-span-2" />}>
          <ParaFazer central={central} verTodas={pode("/pendencias")} />
        </Suspense>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <Painel id="telas" titulo="Suas telas">
            <SuasTelas usuario={sessao.id} papel={sessao.papel} telasExtras={sessao.telasExtras} bloqueios={sessao.bloqueios} />
          </Painel>
          <Suspense fallback={<Esqueleto className="h-52 rounded-xl" />}>
            <AcoesRapidas sessao={sessao} central={central} />
          </Suspense>
        </div>
      </div>

      <Suspense fallback={<Esqueleto className="mb-8 h-44 rounded-xl" />}>
        <NumerosDoMes sessao={sessao} painelGeral={pode("/dashboard")} />
      </Suspense>

      {administra && (pode("/configuracoes/auditoria") || pode("/configuracoes/recursos")) && (
        <Suspense fallback={<Esqueleto className="mb-8 h-64 rounded-xl" />}>
          <Administracao auditoria={pode("/configuracoes/auditoria")} recursos={pode("/configuracoes/recursos")} />
        </Suspense>
      )}

      <section aria-labelledby="modulos">
        <h2 id="modulos" className="mb-3 text-base font-semibold">
          Módulos
        </h2>
        <ul className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 xl:grid-cols-3">
          {navParaPapel(sessao.papel, sessao.telasExtras, sessao.bloqueios).map((m) => {
            const Icone = m.icone ?? LayoutGrid;
            const visiveis = m.itens.slice(0, 4);
            const resto = m.itens.length - visiveis.length;
            return (
              <li key={m.titulo ?? m.itens[0].href} className="flex gap-3 bg-card p-4">
                <Icone className="mt-0.5 size-4 shrink-0 text-fct-red" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      <Link href={m.itens[0].href} className="rounded outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring">
                        {m.titulo}
                      </Link>
                    </h3>
                    <Suspense>
                      <PendenciasDoModulo central={central} titulo={m.titulo} />
                    </Suspense>
                  </div>
                  <ul aria-label={`Telas de ${m.titulo}`} className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                    {visiveis.map((i) => (
                      <li key={i.href}>
                        <Link href={i.href} className="rounded outline-none hover:text-foreground hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring">
                          {i.label}
                        </Link>
                      </li>
                    ))}
                    {resto > 0 && <li>e mais {resto} no menu</li>}
                  </ul>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

const ESTADO: Record<EstadoModulo, { ponto: string; texto: string }> = {
  em_dia: { ponto: "bg-emerald-500", texto: "em dia" },
  com_pendencias: { ponto: "bg-orange-500", texto: "com pendências" },
  nao_verificado: { ponto: "bg-muted-foreground/40", texto: "não verificado" },
};

async function ParaFazer({ central: pedido, verTodas }: { central: Central; verTodas: boolean }) {
  const central = await pedido;
  const { itens, modulos } = central;
  const minhas = itens.filter((p) => p.minha).length;
  const criticas = itens.filter((p) => p.severidade === "critico").length;
  const resumo = [pluralizar(itens.length, "assunto", "assuntos"), criticas ? pluralizar(criticas, "crítico", "críticos") : null, minhas ? `${minhas} com você` : null].filter(Boolean).join(" · ");
  return (
    <Painel
      id="para-fazer"
      titulo="Para fazer agora"
      descricao={itens.length ? resumo : undefined}
      acao={verTodas && itens.length > NO_INICIO && <LinkPainel href="/pendencias">Ver todas ({itens.length})</LinkPainel>}
      className="lg:col-span-2"
    >
      {central.estado === "erro" ? (
        <PendenciasIndisponiveis compacto className="border-t" />
      ) : (
        <>
          <AvisoVerificacaoIncompleta central={central} className="mx-5 mb-4" />
          {itens.length > 0 ? (
            <ListaPrioridades pendencias={itens.slice(0, NO_INICIO)} />
          ) : (
            central.estado === "sem_pendencias" && <EstadoVazio compacto icone={CircleCheckBig} titulo="Nada pendente" descricao="O que precisar de você aparece aqui." className="border-t" />
          )}
          {modulos.length > 0 && (
            <ul aria-label="Situação de cada área" className="flex flex-wrap gap-x-4 gap-y-1.5 border-t px-5 py-3 text-xs">
              {modulos.map((m) => (
                <li key={m.area}>
                  <Link href={m.href} className="inline-flex items-center gap-1.5 rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    <span className={cn("size-1.5 rounded-full", ESTADO[m.estado].ponto)} aria-hidden />
                    {m.area}
                    <span className={m.estado === "nao_verificado" ? undefined : "sr-only"}>{ESTADO[m.estado].texto}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Painel>
  );
}

async function AcoesRapidas({ sessao, central }: { sessao: Sessao; central: Central }) {
  const acoes = acoesDaPessoa(sessao, (await central).itens, 5);
  if (!acoes.length) return null;
  return (
    <Painel id="acoes" titulo="Ações rápidas">
      <ul className="px-2 pb-3">
        {acoes.map(({ href, rotulo, icone: Icone, esperando }) => (
          <li key={href}>
            <Link href={href} className="group flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
              <Icone className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{rotulo}</span>
              {esperando > 0 && (
                <span className="text-xs font-semibold tabular-nums">
                  {esperando.toLocaleString("pt-BR")}
                  <span className="sr-only"> esperando</span>
                </span>
              )}
              <SetaLink className="size-3.5" />
            </Link>
          </li>
        ))}
      </ul>
    </Painel>
  );
}

async function NumerosDoMes({ sessao, painelGeral }: { sessao: Sessao; painelGeral: boolean }) {
  const { cartoes, falhas } = await carregarComparativos(sessao, indicadoresDoInicio(sessao.cargo, sessao.papel));
  if (!cartoes.length && !falhas.length) return null;
  const { rotulo } = periodos();
  // só as fontes dos cartões que aparecem
  const mostra = (id: string) => cartoes.some((c) => c.id.startsWith(id));
  const fontes = fontesDoPainel((rota) => (rota === "/vendas" ? mostra("venda") : rota === "/conciliacao" ? mostra("conc-") : rota === "/financeiro/diferenca-caixa" && mostra("caixa")));
  return (
    <section aria-labelledby="mes" className="mb-8">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 id="mes" className="text-base font-semibold">
            Como está o mês
          </h2>
          <p className="text-xs text-muted-foreground">{rotulo}, comparado ao mesmo período do mês anterior</p>
        </div>
        {painelGeral && <LinkPainel href="/dashboard">Painel geral</LinkPainel>}
      </div>
      <AvisoFalhas falhas={falhas} className="mb-4" />
      {fontes.length > 0 && <DadosAtualizados fontes={fontes} />}
      <div className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
        {cartoes.map((c) => (
          <CartaoComparativo key={c.id} c={c} rotuloMes={rotulo} />
        ))}
      </div>
    </section>
  );
}

/** Só do administrador: o que mudou no portal e o que espera decisão. */
async function Administracao({ auditoria, recursos }: { auditoria: boolean; recursos: boolean }) {
  const supabase = await createClient();
  const [mudancas, ligados] = await Promise.all([
    auditoria
      ? dados(supabase.from("audit_logs").select("id, acao, entidade, created_at, autor_nome, usuario:profiles(nome)").is("origem", null).order("created_at", { ascending: false }).order("id").limit(5)).catch(
          (e: unknown) => void console.error("[portal] atividades recentes:", mensagemDoErro(e)),
        )
      : [],
    recursos ? dados(supabase.rpc("recursos_ligados")).catch((e: unknown) => void console.error("[portal] recursos:", mensagemDoErro(e))) : ([] as string[]),
  ]);
  const esperando = ligados ? CHAVES_RECURSOS.filter((r) => !ligados.includes(r)).length : null;
  return (
    <div className="mb-8 grid items-start gap-4 lg:grid-cols-3">
      {auditoria && (
        <Painel id="atividades" titulo="Atividades recentes" acao={<LinkPainel href="/configuracoes/auditoria">Auditoria</LinkPainel>} className="lg:col-span-2">
          {!mudancas ? (
            <p className="border-t px-5 py-4 text-sm text-amber-800">Não foi possível consultar as atividades agora.</p>
          ) : mudancas.length === 0 ? (
            <p className="border-t px-5 py-4 text-sm text-muted-foreground">Nenhuma atividade registrada.</p>
          ) : (
            <ul className="divide-y border-t text-sm">
              {mudancas.map((m) => (
                <li key={m.id} className="flex items-baseline justify-between gap-4 px-5 py-2.5">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{m.usuario?.nome ?? (m.autor_nome ? `${m.autor_nome} (excluído)` : "Sem autor registrado")}</span> {(ACOES_AUDITADAS[m.acao] ?? m.acao).toLowerCase()} em {ENTIDADES_AUDITADAS[m.entidade] ?? m.entidade}
                  </span>
                  <time dateTime={m.created_at} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {formatarDataHora(m.created_at)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </Painel>
      )}
      {recursos && esperando !== 0 && (
        <Painel id="recursos" titulo="Esperando decisão" acao={<LinkPainel href="/configuracoes/recursos">Recursos</LinkPainel>}>
          <p className="border-t px-5 py-4 text-sm">
            {esperando === null
              ? "Não foi possível consultar os recursos agora."
              : `${pluralizar(esperando, "recurso pronto e ainda não ligado", "recursos prontos e ainda não ligados")} para todas as filiais. Cada um diz o que muda e o que conferir antes.`}
          </p>
        </Painel>
      )}
    </div>
  );
}

async function PendenciasDoModulo({ central, titulo }: { central: Central; titulo?: string }) {
  const n = (await central).itens.filter((p) => titulo && grupoDaRota(p.href.split(/[?#]/)[0])?.titulo === titulo).length;
  return n ? <span className="shrink-0 text-xs font-medium text-amber-800">{pluralizar(n, "pendência", "pendências")}</span> : null;
}
