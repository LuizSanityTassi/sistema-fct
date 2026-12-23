import Link from "next/link";
import {
  Banknote,
  Building2,
  CalendarX2,
  CircleCheckBig,
  ClipboardCheck,
  FileUp,
  HandCoins,
  KeyRound,
  LifeBuoy,
  ListChecks,
  MonitorCog,
  Scale,
  Stethoscope,
  TriangleAlert,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { BarraProporcao, BarrasDuplas } from "@/components/graficos";
import { AvisoFalhas } from "@/components/layout/aviso";
import { AvisoVerificacaoIncompleta, PendenciasIndisponiveis } from "@/components/layout/aviso-pendencias";
import { BoasVindas, type SituacaoFaixa } from "@/components/layout/boas-vindas";
import { Indisponivel } from "@/components/layout/indisponivel";
import { DadosAtualizados } from "@/components/layout/dados-atualizados";
import { EstadoVazio, Indicador, LinkPainel, Painel, type VariacaoIndicador } from "@/components/layout/painel";
import { SetaLink } from "@/components/layout/seta-link";
import { Status } from "@/components/layout/status";
import { exigirAcesso } from "@/lib/auth/session";
import { linkCaixa } from "@/lib/caixa/situacoes";
import { PRIORIDADE_LABEL, STATUS_CHAMADO_LABEL } from "@/lib/chamados/rotulos";
import { linkChamados } from "@/lib/chamados/situacoes";
import { carregarDashboard } from "@/lib/data/dashboard";
import { carregarComparativos, periodos, type Comparativo } from "@/lib/data/dashboard-comparativos";
import { carregarFiliaisOperacao } from "@/lib/data/dashboard-filiais";
import { carregarPendencias } from "@/lib/data/pendencias";
import { horaNoBrasil, MESES as MESES_NOME } from "@/lib/data/vendas";
import { formatarData, formatarMoeda, pluralizar } from "@/lib/formatos";
import { moduloBloqueado, podeAcessar } from "@/lib/nav";
import type { AppRole } from "@/lib/roles";
import { rotuloCargo } from "@/lib/roles";
import { fontesDoPainel } from "@/lib/integracoes/frescor";
import { linkAso } from "@/lib/rh/aso";
import { rotuloCompetencia } from "@/lib/rh/competencia";
import { ASO_TIPO_LABEL } from "@/lib/rh/rotulos";
import { BadgeAso } from "../rh/funcionarios/[id]/documentos-aso";
import { contarStatus, moedaInteira, pctTexto, TabelaFiliais } from "./desempenho-filiais";
import { ListaPrioridades, NiveisPrioridade, resumirNiveis } from "./prioridades";
import { ResumoExecutivo, type MetricaResumo } from "./resumo-executivo";

export const metadata = { title: "Painel geral" };

/** Atalhos para o que cada perfil faz todo dia (só aparecem os que o papel abre), na ordem de uso; o que tem pendência
 * esperando sobe para o topo e mostra quantas. */
const ACOES: { rotulo: string; href: string; icone: LucideIcon; papeis?: AppRole[]; pendencias?: string[] }[] = [
  { rotulo: "Justificar quebras", href: "/caixa", icone: Banknote, papeis: ["gerente"], pendencias: ["caixa-justificar"] },
  { rotulo: "Quebras da regional", href: "/caixa", icone: Banknote, papeis: ["coordenador"], pendencias: ["caixa-regional"] },
  { rotulo: "Lançar sangria", href: "/sangrias/nova", icone: HandCoins, papeis: ["gerente", "usuario"] },
  { rotulo: "Buscar caixas no Trier", href: "/financeiro/diferenca-caixa", icone: Banknote, pendencias: ["caixa-ontem"] },
  { rotulo: "Conferir sangrias", href: "/financeiro/sangrias", icone: ClipboardCheck, papeis: ["admin", "financeiro"], pendencias: ["sangrias-conferir"] },
  { rotulo: "Nova conciliação", href: "/conciliacao/nova", icone: Scale, papeis: ["admin", "financeiro"] },
  { rotulo: "Enviar arquivos do banco", href: "/conciliacao/arquivos", icone: FileUp, papeis: ["admin", "financeiro"] },
  { rotulo: "Lançar quebra manual", href: "/financeiro/diferenca-caixa/nova", icone: Banknote },
  { rotulo: "Lançamentos da folha", href: "/rh/lancamentos", icone: ListChecks, pendencias: ["folha-obs-anterior", "folha-obs-atual"] },
  { rotulo: "Novo funcionário", href: "/rh/funcionarios/novo", icone: UserPlus, papeis: ["admin", "rh"] },
  { rotulo: "Novo equipamento", href: "/ti/ativos/novo", icone: MonitorCog },
  { rotulo: "Pedir acesso a sistema", href: "/ti/acessos/novo", icone: KeyRound, papeis: ["gerente", "usuario", "rh", "financeiro", "contador", "coordenador", "manutencao", "compras", "marketing"] },
  { rotulo: "Abrir chamado", href: "/chamados/novo", icone: LifeBuoy },
];

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesCurto = (c: string) => `${MESES[Number(c.slice(5, 7)) - 1]}/${c.slice(2, 4)}`;

function valorComparativo(c: Comparativo, v: number) {
  if (c.formato === "moeda") return formatarMoeda(v);
  if (c.formato === "pct") return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  return v.toLocaleString("pt-BR");
}

/** Variação contra o período anterior: verde quando melhorou, vermelho quando piorou, cinza quando é só informativo. */
function variacaoDe(c: Comparativo): VariacaoIndicador | null {
  if (c.anterior === null) return null;
  const dif = c.atual - c.anterior;
  if (Math.abs(dif) < 0.005) return { texto: "igual", direcao: "igual", tom: "neutro" };
  const subiu = dif > 0;
  const bom = c.melhor === "neutro" ? null : (c.melhor === "maior") === subiu;
  const quanto =
    c.formato === "pct"
      ? `${Math.abs(dif).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p.`
      : c.anterior === 0 || Math.sign(c.atual) !== Math.sign(c.anterior) // virou de sinal: porcentagem não diz nada
        ? valorComparativo(c, Math.abs(dif))
        : `${Math.abs((100 * dif) / Math.abs(c.anterior)).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`;
  return {
    texto: quanto,
    direcao: subiu ? "sobe" : "desce",
    tom: bom === null ? "neutro" : bom ? "sucesso" : "perigo",
    dica: `${subiu ? "Subiu" : "Caiu"} ${quanto} em relação a ${c.comparadoCom} (${valorComparativo(c, c.anterior)})`,
  };
}

/** Linha do painel "Agora": ícone, nome, número e uma nota curta. `valor` null = a consulta falhou. */
function LinhaAgora({ icone: Icone, rotulo, valor, nota, href, tom }: { icone: LucideIcon; rotulo: string; valor: number | string | null; nota?: string | null; href: string; tom?: string }) {
  return (
    <li>
      <Link href={href} className="group flex items-center gap-3 px-5 py-3 transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted/50">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors group-hover:text-foreground">
          <Icone className="size-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{rotulo}</span>
          {valor === null ? <span className="block text-xs text-amber-800">não deu para consultar agora</span> : nota && <span className="block text-xs text-muted-foreground">{nota}</span>}
        </span>
        <span className={`numero-sm ${valor === null ? "text-muted-foreground" : (tom ?? "")}`}>{valor === null ? "—" : typeof valor === "number" ? valor.toLocaleString("pt-BR") : valor}</span>
      </Link>
    </li>
  );
}

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const [sessao, params] = await Promise.all([exigirAcesso("/dashboard"), searchParams]);
  const erro = typeof params.erro === "string" ? params.erro : undefined;
  const primeiroNome = sessao.nome.split(" ")[0];
  // módulo bloqueado para a pessoa também não aparece aqui
  const aberto = (rota: string) => !moduloBloqueado(rota, sessao.bloqueios);
  const veRh = (sessao.papel === "admin" || sessao.papel === "rh" || sessao.papel === "gerente") && aberto("/rh/aso");
  const veFolha = (sessao.papel === "admin" || sessao.papel === "rh") && aberto("/rh/folha");
  const veChamados = aberto("/chamados");
  const [d, central, { cartoes: comparativos, falhas: falhasDoMes }, operacao] = await Promise.all([
    carregarDashboard({ incluirRh: veRh, incluirFolha: veFolha, incluirChamados: veChamados }),
    carregarPendencias(sessao),
    carregarComparativos(sessao),
    carregarFiliaisOperacao(sessao),
  ]);
  const pendencias = central.itens;
  const pode = (rota: string) => podeAcessar(sessao.papel, rota, sessao.telasExtras, sessao.bloqueios);
  const quantasEsperando = (ids?: string[]) => (ids ?? []).reduce((s, id) => s + (pendencias.find((p) => p.id === id)?.quantidade ?? 0), 0);
  const acoes = ACOES.filter((a) => (!a.papeis || a.papeis.includes(sessao.papel)) && pode(a.href))
    .map((a) => ({ ...a, esperando: quantasEsperando(a.pendencias) }))
    .sort((a, b) => Number(b.esperando > 0) - Number(a.esperando > 0))
    .slice(0, 6);
  const hojeTexto = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(new Date());
  const hoje = hojeTexto.charAt(0).toUpperCase() + hojeTexto.slice(1);
  const hora = Number(new Intl.DateTimeFormat("pt-BR", { hour: "numeric", hour12: false, timeZone: "America/Sao_Paulo" }).format(new Date()));
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const mensal = comparativos.find((c) => c.mensal?.length)?.mensal;
  const niveis = resumirNiveis(pendencias, central.modulos);
  const qtdNivel = (n: (typeof niveis)[number]["nivel"]) => niveis.find((x) => x.nivel === n)?.quantidade ?? 0;
  const rotuloMes = periodos().rotulo;

  // ---------- como está a operação agora: resumo executivo e a frase da faixa ----------
  const contagem = contarStatus(operacao.linhas);
  const mostraFiliais = !operacao.erro && contagem.total >= 2;
  const nomeMesAtual = MESES_NOME[Number(periodos().hoje.slice(5, 7)) - 1].toLowerCase();
  const vencidas = pendencias.filter((p) => p.prazo === "vencido");
  const totalVencidas = vencidas.reduce((s, p) => s + p.quantidade, 0);
  const cartao = (id: string) => comparativos.find((c) => c.id === id);
  const metricas: MetricaResumo[] = [];
  const cartaoCaixa = cartao("caixa");
  const quebrasAbertas = operacao.linhas.reduce((s, l) => s + l.quebrasAbertas, 0);
  const quebrasTotal = operacao.linhas.reduce((s, l) => s + l.quebrasTotal, 0);
  if (cartaoCaixa && quebrasTotal > 0)
    metricas.push({
      chave: "quebras",
      rotulo: "Quebras em aberto",
      icone: Banknote,
      valor: moedaInteira(operacao.linhas.reduce((s, l) => s + l.quebrasValor, 0)),
      contexto: `${pluralizar(quebrasAbertas, "quebra", "quebras")} · ${pctTexto((100 * quebrasAbertas) / quebrasTotal)} do total`,
      variacao: variacaoDe(cartaoCaixa),
      comparado: `novas em ${nomeMesAtual}: ${moedaInteira(cartaoCaixa.atual)}${cartaoCaixa.anterior === null ? " (sem base para comparar)" : ""}`,
      href: pode("/financeiro/diferenca-caixa") ? linkCaixa("em_aberto") : cartaoCaixa.href,
    });
  const cartaoConc = cartao("conc-auto");
  if (cartaoConc)
    metricas.push({
      chave: "conciliacao",
      rotulo: "DDA x Trier",
      icone: Scale,
      valor: pctTexto(cartaoConc.atual),
      tom: cartaoConc.atual < 50 ? "perigo" : undefined,
      contexto: cartaoConc.nota,
      variacao: variacaoDe(cartaoConc),
      comparado: cartaoConc.anterior === null ? "sem base para comparar" : `vs. ${cartaoConc.comparadoCom}`,
      href: cartaoConc.href,
    });
  // os prazos vêm de RH (ASO) e Alvarás: sem conferir os dois, zero não quer dizer "nenhum prazo estourado"
  const prazosSemConferir = central.falhas.some((f) => f.area === "RH" || f.area === "Alvarás");
  if (vencidas.length || pode("/filiais/alvaras") || pode("/rh/aso"))
    metricas.push({
      chave: "vencidas",
      rotulo: "Pendências vencidas",
      icone: CalendarX2,
      valor: totalVencidas || !prazosSemConferir ? totalVencidas.toLocaleString("pt-BR") : "—",
      tom: totalVencidas ? "perigo" : prazosSemConferir ? undefined : "sucesso",
      contexto: [totalVencidas ? vencidas.map((p) => `${p.quantidade} em ${p.area}`).join(" · ") : prazosSemConferir ? null : "Nenhum prazo estourado", prazosSemConferir ? "não deu para conferir todos os prazos" : null].filter(Boolean).join(" · "),
      href: "/pendencias?prazo=vencido",
    });
  const fontes = fontesDoPainel(pode);
  const filiaisResumo = mostraFiliais
    ? {
        contagem,
        meta: operacao.comMeta ? (
          <>
            <strong className="font-medium text-foreground tabular-nums">
              {operacao.dentroMeta} de {operacao.comMeta}
            </strong>{" "}
            filiais com meta estão dentro do ritmo de venda.
          </>
        ) : (
          <>
            Nenhuma filial com meta de venda em {nomeMesAtual}.{" "}
            {pode("/vendas/metas") && (
              <Link href="/vendas/metas" className="font-medium text-foreground underline underline-offset-2">
                Cadastrar metas
              </Link>
            )}
          </>
        ),
      }
    : null;
  const motivos = [contagem.critica && mostraFiliais ? pluralizar(contagem.critica, "filial crítica", "filiais críticas") : null, totalVencidas ? pluralizar(totalVencidas, "pendência vencida", "pendências vencidas") : null].filter(Boolean).join(" · ");
  // "em dia" só com tudo verificado: consulta que falhou não é sinal verde
  const situacao: SituacaoFaixa =
    qtdNivel("critico") || (mostraFiliais && contagem.critica)
      ? { tom: "perigo", rotulo: "Exige ação", texto: motivos || niveis[0].texto }
      : central.estado === "erro"
        ? { tom: "atencao", rotulo: "Situação não verificada", texto: "não consegui consultar as pendências agora" }
        : qtdNivel("atencao") || qtdNivel("vencendo") || (mostraFiliais && contagem.atencao)
          ? { tom: "atencao", rotulo: "Pontos de atenção", texto: pluralizar(pendencias.length, "assunto em aberto", "assuntos em aberto") }
          : central.estado === "parcial" || operacao.erro
            ? { tom: "atencao", rotulo: "Verificação incompleta", texto: "nada pendente no que deu para consultar" }
            : { tom: "sucesso", rotulo: "Operação em dia", texto: "nada pendente agora" };

  return (
    <>
      <BoasVindas data={hoje} titulo={`${saudacao}, ${primeiroNome}`} situacao={situacao}>
        {rotuloCargo(sessao.cargo, sessao.adminSistema, sessao.equipeManutencao)} · {sessao.papel === "coordenador" ? `números da regional ${sessao.regional ?? "—"}` : sessao.papel === "gerente" || sessao.papel === "usuario" ? "números das suas unidades" : sessao.papel === "manutencao" || sessao.papel === "compras" || sessao.papel === "marketing" ? "chamados do seu setor em todas as lojas" : "números de todas as unidades"}
      </BoasVindas>

      {erro === "sem_permissao" && (
        <div role="alert" className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            <strong>Acesso não permitido.</strong> Seu perfil não tem permissão para a página solicitada.
          </p>
        </div>
      )}

      {/* 1. como está a operação agora */}
      {(filiaisResumo || metricas.length >= 2) && <ResumoExecutivo filiais={filiaisResumo} metricas={metricas} atualizadoAs={horaNoBrasil(new Date().toISOString())} />}

      {/* 2. o que precisa de ação */}
      <div className="mb-8 grid gap-4 lg:grid-cols-3">
        <Painel
          id="atencao"
          titulo={<span className="text-base">Central de prioridades</span>}
          descricao="O que precisa da sua atenção. Clique em um nível para abrir a lista filtrada."
          acao={<LinkPainel href="/pendencias">{pendencias.length > 4 ? `Ver todas (${pendencias.length})` : "Central"}</LinkPainel>}
          className="lg:col-span-2"
        >
          {central.estado === "erro" ? (
            <PendenciasIndisponiveis compacto className="border-t" />
          ) : (
            <>
              <NiveisPrioridade resumo={niveis} className="px-5 pb-4" />
              <AvisoVerificacaoIncompleta central={central} className="mx-5 mb-4" />
              {pendencias.length > 0 ? (
                <ListaPrioridades pendencias={pendencias.slice(0, 4)} />
              ) : (
                central.estado === "sem_pendencias" && <EstadoVazio compacto icone={CircleCheckBig} titulo="Tudo em dia" descricao="Nenhuma pendência nos módulos que você usa." className="border-t" />
              )}
            </>
          )}
        </Painel>

        <Painel id="acoes" titulo={<span className="text-base">Ações rápidas</span>} descricao="Atalhos para o que você mais faz no dia a dia">
          <ul className="grid gap-0.5 px-2 pb-2">
            {acoes.map((a) => {
              const Icone = a.icone;
              return (
                <li key={a.href}>
                  <Link href={a.href} className="group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99] active:bg-muted">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors group-hover:bg-fct-red-fundo group-hover:text-white">
                      <Icone className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 font-medium">{a.rotulo}</span>
                    {a.esperando > 0 && (
                      <span className="rounded-full bg-fct-tinta/8 px-2 py-0.5 text-xs font-semibold text-fct-tinta tabular-nums" title={`${a.esperando} esperando`}>
                        {a.esperando.toLocaleString("pt-BR")}
                      </span>
                    )}
                    <SetaLink className="size-3.5" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Painel>
      </div>

      {/* 3. tendência do mês */}
      {(comparativos.length > 0 || falhasDoMes.length > 0) && (
        <section aria-labelledby="t-mes" className="mb-8">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2 id="t-mes" className="text-base font-semibold">
                Como está o mês
              </h2>
              <p className="text-xs text-muted-foreground">{rotuloMes} comparado ao mesmo período do mês anterior</p>
            </div>
          </div>
          <AvisoFalhas falhas={falhasDoMes} className="mb-4" />
          {fontes.length > 0 && <DadosAtualizados fontes={fontes} />}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {comparativos.map((c) => {
              const v = variacaoDe(c);
              return (
                <Indicador
                  key={c.id}
                  href={c.href}
                  rotulo={c.titulo}
                  valor={valorComparativo(c, c.atual)}
                  variacao={v}
                  comparadoCom={c.anterior === null ? "sem base para comparar ainda" : `${v?.tom === "sucesso" ? "melhor que" : v?.tom === "perigo" ? "pior que" : "vs."} ${c.comparadoCom}`}
                  detalhe={[c.periodo !== rotuloMes ? c.periodo : null, c.nota].filter(Boolean).join(" · ") || null}
                  meta={c.meta ? { texto: moedaInteira(c.meta.valor), pct: c.meta.pct, ritmo: c.meta.ritmo } : undefined}
                  serie={c.serie}
                />
              );
            })}
          </div>
        </section>
      )}

      {/* 4. desempenho por filial */}
      {(operacao.erro || mostraFiliais) && (
        <Painel
          id="desempenho"
          titulo={<span className="text-base">Desempenho por filial</span>}
          descricao={operacao.erro ? undefined : `As ${Math.min(8, contagem.total)} que mais pedem atenção agora`}
          acao={operacao.erro ? undefined : <LinkPainel href="/dashboard/filiais">Ver todas as filiais ({contagem.total})</LinkPainel>}
          className="mb-8"
        >
          {operacao.erro ? (
            <Indisponivel oque="as filiais" />
          ) : (
            <TabelaFiliais linhas={operacao.linhas.slice(0, 8)} veQuebras={operacao.ve.quebras} veConciliacao={pode("/conciliacao")} abreFicha={pode("/filiais")} />
          )}
        </Painel>
      )}

      {/* 5. financeiro + situação agora */}
      <div className="mb-8 grid gap-4 lg:grid-cols-3">
        {mensal && mensal.length > 1 && (
          <Painel
            id="financeiro"
            titulo="Receitas × despesas"
            descricao={`Últimos ${mensal.length} meses lançados no financeiro`}
            acao={<LinkPainel href="/financeiro">Financeiro</LinkPainel>}
            className="lg:col-span-2"
          >
            <div className="px-5 pb-5">
              <BarrasDuplas
                titulo="Receitas e despesas por mês"
                rotuloA="Receitas"
                rotuloB="Despesas"
                dados={mensal.map((m) => ({ rotulo: mesCurto(m.competencia), a: m.receber, b: m.pagar, textoA: formatarMoeda(m.receber), textoB: formatarMoeda(m.pagar) }))}
              />
            </div>
          </Painel>
        )}

        <Painel id="agora" titulo="Agora" descricao="Situação neste momento" className={mensal && mensal.length > 1 ? undefined : "lg:col-span-3"}>
          <ul className={`divide-y border-t ${mensal && mensal.length > 1 ? "" : "lg:grid lg:grid-cols-2 lg:divide-y-0 xl:grid-cols-3"}`}>
            {veRh && (
              <LinhaAgora
                icone={Users}
                rotulo="Funcionários em atividade"
                valor={d.funcionarios?.emAtividade ?? null}
                nota={d.funcionarios && d.funcionarios.afastado + d.funcionarios.ferias > 0 ? `${d.funcionarios.afastado} afastados · ${d.funcionarios.ferias} em férias` : null}
                href="/rh/funcionarios"
              />
            )}
            <LinhaAgora icone={Building2} rotulo="Unidades ativas" valor={d.unidadesAtivas} href="/filiais" />
            {veChamados && (
              <LinhaAgora
                icone={LifeBuoy}
                rotulo="Chamados em aberto"
                valor={d.chamados?.abertos ?? null}
                nota={d.chamados?.abertos ? `${d.chamados.semResponsavel} sem responsável · ${d.chamados.urgentes} alta/crítica` : "nenhum pendente"}
                href="/chamados"
                tom={d.chamados?.urgentes ? "text-amber-700" : undefined}
              />
            )}
            {veRh && (
              <LinhaAgora
                icone={Stethoscope}
                rotulo="Funcionários com ASO vencido"
                valor={d.aso?.resumo.vencido ?? null}
                nota={d.aso ? `${d.aso.resumo.vencendo} vencem em 30 dias · ${d.aso.resumo.sem_aso} sem ASO${d.aso.resumo.sem_validade ? ` · ${d.aso.resumo.sem_validade} sem validade` : ""}` : null}
                href={linkAso("vencido")}
                tom={d.aso?.resumo.vencido ? "text-red-700" : undefined}
              />
            )}
            {veFolha && (
              <LinhaAgora
                icone={Wallet}
                rotulo={`Folha ${rotuloCompetencia(d.competencia)}`}
                valor={!d.folha ? null : d.folha.total === 0 ? "—" : formatarMoeda(d.folha.liquido)}
                nota={
                  !d.folha
                    ? null
                    : d.folha.total === 0
                    ? "ainda não gerada"
                    : d.folha.paga === d.folha.total
                      ? `${d.folha.total} registros · paga`
                      : d.folha.rascunho === 0
                        ? `${d.folha.total} registros · fechada`
                        : `${d.folha.total} registros · em elaboração`
                }
                href={`/rh/folha?competencia=${d.competencia}`}
              />
            )}
          </ul>
        </Painel>
      </div>

      {/* 6. listas de acompanhamento */}
      <div className="grid gap-4 lg:grid-cols-3">
        {veRh && (
          <Painel id="aso" titulo="ASO para resolver" descricao="Vencidos e vencendo nos próximos 30 dias" acao={<LinkPainel href="/rh/aso">Ver todos</LinkPainel>}>
            {!d.aso ? (
              <Indisponivel oque="os ASOs" />
            ) : d.aso.paraResolver.length === 0 ? (
              <EstadoVazio
                compacto
                icone={Stethoscope}
                titulo="Nada vencendo"
                descricao={d.aso.resumo.sem_aso > 0 ? `Mas ${pluralizar(d.aso.resumo.sem_aso, "funcionário está", "funcionários estão")} sem ASO registrado.` : "Nenhum ASO vence nos próximos 30 dias."}
                acao={
                  d.aso.resumo.sem_aso > 0 ? (
                    <Link href={linkAso("sem_aso")} className="text-sm font-medium underline underline-offset-2">
                      Ver quem está sem ASO
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <ul className="divide-y border-t">
                {d.aso.paraResolver.map(({ funcionario, exame }) => (
                  <li key={funcionario.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                    <div className="min-w-0">
                      <Link href={`/rh/funcionarios/${funcionario.id}?aba=documentos#aso`} className="block truncate font-medium hover:underline">
                        {funcionario.nome}
                      </Link>
                      {exame && (
                        <p className="text-xs text-muted-foreground">
                          {ASO_TIPO_LABEL[exame.tipo]} · {formatarData(exame.data_validade)}
                        </p>
                      )}
                    </div>
                    <BadgeAso validade={exame?.data_validade ?? null} />
                  </li>
                ))}
              </ul>
            )}
          </Painel>
        )}

        {veChamados && (
          <Painel id="urgentes" titulo="Chamados urgentes" descricao="Prioridade alta ou crítica, mais antigos primeiro" acao={<LinkPainel href={linkChamados({ prioridade: "urgente" })}>Ver fila</LinkPainel>}>
            {!d.chamadosUrgentes ? (
              <Indisponivel oque="os chamados urgentes" />
            ) : d.chamadosUrgentes.length === 0 ? (
              <EstadoVazio compacto icone={LifeBuoy} titulo="Nenhum chamado urgente" descricao="Nada de prioridade alta ou crítica em aberto." />
            ) : (
              <ul className="divide-y border-t">
                {d.chamadosUrgentes.map((c) => (
                  <li key={c.id}>
                    <Link href={`/chamados/${c.id}`} className="block px-5 py-2.5 text-sm transition-colors hover:bg-muted/50">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">#{c.numero}</span>
                        <span className="min-w-0 flex-1 truncate font-medium">{c.titulo}</span>
                        <Status tom={c.prioridade === "critica" ? "perigo" : "alerta"}>{PRIORIDADE_LABEL[c.prioridade]}</Status>
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {STATUS_CHAMADO_LABEL[c.status]}
                        {c.unidade ? ` · ${c.unidade.codigo}` : ""} · aberto em {formatarData(c.created_at)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Painel>
        )}

        {veRh && !d.funcionarios && (
          <Painel id="regionais" titulo="Funcionários por regional">
            <Indisponivel oque="os funcionários" />
          </Painel>
        )}
        {veRh && d.funcionarios && d.funcionarios.regionais.length > 0 && (
          <Painel id="regionais" titulo="Funcionários por regional" descricao={`${d.funcionarios.emAtividade} em atividade`}>
            <ul className="space-y-3 border-t px-5 py-4">
              {d.funcionarios.regionais.map(([regional, qtd]) => {
                const pct = Math.round((qtd / (d.funcionarios?.emAtividade || 1)) * 100);
                return (
                  <li key={regional} className="text-sm">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span>{regional}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {qtd} <span className="text-xs">· {pct}%</span>
                      </span>
                    </div>
                    <BarraProporcao pct={pct} />
                  </li>
                );
              })}
            </ul>
          </Painel>
        )}
      </div>
    </>
  );
}
