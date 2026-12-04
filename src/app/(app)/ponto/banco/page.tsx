import Link from "next/link";
import { CalendarClock, FileSignature, Hourglass, Scale, UserX } from "lucide-react";
import { ColunasResultado } from "@/components/graficos";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { Paginacao } from "@/components/layout/paginacao";
import { EstadoVazio, Indicador, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { administraPonto, bancoDeHoras, gerePonto, lerUuid, listarEquipe, meuFuncionario, MOVIMENTO_LABEL, obterFuncPonto, rotuloMes, type BancoFunc } from "@/lib/data/ponto";
import { listarAcordos, obterRegrasBanco, vencimentosDo, type AcordoBanco } from "@/lib/data/ponto-banco";
import { formatarData } from "@/lib/formatos";
import { ACORDO_LABEL, alertasBanco, comAdicional, diasAte, type RegrasBanco, type Vencimentos } from "@/lib/ponto/banco-regras";
import { duracao, hojeLocal, saldoTexto } from "@/lib/ponto/calculo";
import { cn } from "@/lib/utils";
import { BarraFiltrosPonto, lerFiltrosPonto } from "../_ui/filtros";
import { BotoesExportar } from "../_ui/exportar";
import { lancarMovimento, pagarVencidas, removerAcordoBanco, removerMovimento, salvarAcordoBanco, salvarRegrasBanco } from "./actions";
import { MovimentoForm } from "./movimento-form";
import { AcordoBancoForm, RegrasBancoForm } from "./regras-form";

export const metadata = { title: "Banco de horas" };

const TAMANHO = 50;
const SITUACOES = { todos: "Todos", vencidas: "Com horas vencidas", vencer: "Vencem em 30 dias", limite: "Fora do limite", sem_acordo: "Sem acordo assinado" } as const;
type Situacao = keyof typeof SITUACOES;
const tomSaldo = (m: number) => (m < 0 ? "text-red-700" : m > 0 ? "text-emerald-700" : "text-muted-foreground");

type Contexto = { regras: RegrasBanco; v: Vencimentos; acordo: AcordoBanco | null };

function Extrato({ b, podeLancar, hoje, regras, v, acordo }: { b: BancoFunc; podeLancar: boolean; hoje: string } & Contexto) {
  const alertas = alertasBanco({ total: b.total, v, regras, acordo: !!acordo, fmt: duracao });
  // linha do tempo: meses (abertos calculados, fechados pelo lançamento) + lançamentos manuais, com saldo acumulado
  type Item = { chave: string; data: string; titulo: string; detalhe?: string; minutos: number; fechado?: boolean; aberto?: boolean; id?: string; manual?: boolean };
  const itens: Item[] = [
    ...b.meses.filter((m) => !m.fechado).map((m) => ({ chave: `m${m.competencia}`, data: `${m.competencia}-31`, titulo: `Saldo de ${rotuloMes(m.competencia)}`, detalhe: "Mês aberto: calculado das marcações", minutos: m.saldo, aberto: true })),
    ...b.movimentos.map((m) => ({ chave: m.id, data: m.data, titulo: MOVIMENTO_LABEL[m.tipo] ?? m.tipo, detalhe: m.descricao ?? undefined, minutos: m.minutos, fechado: m.tipo === "fechamento", id: m.id, manual: m.tipo !== "fechamento" })),
  ].sort((a, c) => a.data.localeCompare(c.data));
  const linhas = itens.reduce<(Item & { acumulado: number })[]>((acc, i) => [...acc, { ...i, acumulado: (acc[acc.length - 1]?.acumulado ?? 0) + i.minutos }], []);
  return (
    <>
      <section className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Indicador rotulo="Saldo atual" icone={Hourglass} valor={saldoTexto(b.total)} tomValor={b.total < 0 ? "perigo" : b.total > 0 ? "sucesso" : undefined} />
        <Indicador rotulo="Horas positivas" valor={duracao(b.creditos)} tomValor="sucesso" />
        <Indicador rotulo="Horas negativas" valor={duracao(b.debitos)} tomValor={b.debitos ? "perigo" : undefined} />
        <Indicador rotulo="Meses em aberto" valor={saldoTexto(b.saldoAberto)} detalhe="Ainda podem mudar com ajustes" />
        <Indicador rotulo="Vencem em 30 dias" icone={CalendarClock} valor={duracao(v.aVencer30)} tomValor={v.aVencer30 ? "atencao" : undefined} detalhe={v.proximo ? `Próximo: ${formatarData(v.proximo.vence)}` : "Nada a vencer"} />
        <Indicador rotulo="Vencidas" valor={duracao(v.vencidas)} tomValor={v.vencidas ? "perigo" : undefined} detalhe={v.vencidas ? `Pagar com ${regras.adicionalPct}%: ${duracao(comAdicional(v.vencidas, regras.adicionalPct))}` : `Prazo: ${regras.prazoMeses} meses`} />
      </section>
      {alertas.length > 0 && (
        <ul className="mb-4 flex flex-wrap gap-2" aria-label="Alertas do banco de horas">
          {alertas.map((a) => (
            <li key={a.texto}>
              <Status tom={a.tom}>{a.texto}</Status>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <Painel titulo="Saldo por mês">
          {b.meses.length === 0 ? (
            <EstadoVazio icone={Hourglass} titulo="Sem meses apurados" descricao="O banco começa quando a jornada do funcionário é definida." compacto />
          ) : (
            <div className="border-t px-5 py-4">
              <ColunasResultado dados={b.meses.map((m) => ({ rotulo: rotuloMes(m.competencia).slice(0, 3), valor: m.saldo, texto: saldoTexto(m.saldo) }))} titulo="Saldo do banco por mês" rotuloValor="Saldo" />
              <ul className="mt-3 space-y-1 text-sm">
                {b.meses
                  .slice()
                  .reverse()
                  .map((m) => (
                    <li key={m.competencia} className="flex items-center justify-between gap-2">
                      <span className="first-letter:uppercase">{rotuloMes(m.competencia)}</span>
                      <span className="flex items-center gap-2">
                        {m.fechado ? <Status tom="info">Fechado</Status> : <Status tom="neutro">Aberto</Status>}
                        <span className={cn("w-16 text-right font-medium tabular-nums", tomSaldo(m.saldo))}>{saldoTexto(m.saldo)}</span>
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </Painel>
        <Painel titulo="Extrato" descricao="Do mais antigo ao mais recente, com o saldo depois de cada linha.">
          {linhas.length === 0 ? (
            <p className="border-t px-5 py-4 text-sm text-muted-foreground">Nada lançado ainda.</p>
          ) : (
            <ul className="border-t">
              {linhas.map((l) => (
                <li key={l.chave} className="grid grid-cols-[5.5rem_1fr_auto_auto] items-start gap-3 border-b px-5 py-2 text-sm last:border-0">
                  <span className="text-muted-foreground tabular-nums">{l.aberto ? "em aberto" : formatarData(l.data)}</span>
                  <span className="min-w-0">
                    <span className="font-medium">{l.titulo}</span>
                    {l.detalhe && <span className="block text-xs text-muted-foreground">{l.detalhe}</span>}
                  </span>
                  <span className={cn("text-right tabular-nums", tomSaldo(l.minutos))}>{saldoTexto(l.minutos)}</span>
                  <span className="flex items-center gap-2">
                    <span className="w-16 text-right font-semibold tabular-nums">{saldoTexto(l.acumulado)}</span>
                    {podeLancar && l.manual && l.id && (
                      <ConfirmarAcao titulo="Remover lançamento?" descricao={`${l.titulo} de ${saldoTexto(l.minutos)}. Fica registrado na auditoria.`} rotuloBotao="Remover" rotuloConfirmar="Remover lançamento" variant="outline" action={removerMovimento} campos={{ id: l.id }} />
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {podeLancar && <MovimentoForm action={lancarMovimento.bind(null, b.func.id)} hoje={hoje} />}
        </Painel>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Painel titulo="Vencimento das horas" icone={CalendarClock} descricao={`A hora mais antiga compensa primeiro. Cada saldo positivo vence em ${regras.prazoMeses} meses; o que vencer sem folga é pago em folha com ${regras.adicionalPct}%.`}>
          {v.lotes.length === 0 && !v.vencidas && !v.devendo ? (
            <p className="border-t px-5 py-4 text-sm text-muted-foreground">Nenhuma hora guardada no banco.</p>
          ) : (
            <ul className="border-t text-sm">
              {v.vencidas > 0 && (
                <li className="flex flex-wrap items-center justify-between gap-2 border-b bg-red-50/60 px-5 py-2">
                  <span>
                    <span className="font-medium text-red-800">Vencidas sem compensar</span>
                    <span className="block text-xs text-muted-foreground">Pagar em folha: {duracao(v.vencidas)} + {regras.adicionalPct}% = {duracao(comAdicional(v.vencidas, regras.adicionalPct))}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-semibold text-red-700 tabular-nums">{duracao(v.vencidas)}</span>
                    {podeLancar && (
                      <ConfirmarAcao
                        titulo="Lançar pagamento das horas vencidas?"
                        descricao={`Lança "Pago em folha" de ${duracao(v.vencidas)} hoje, tirando as horas do banco. Na folha entram ${duracao(comAdicional(v.vencidas, regras.adicionalPct))} (com ${regras.adicionalPct}%). O valor é recalculado na hora de lançar.`}
                        rotuloBotao="Lançar pagamento"
                        rotuloConfirmar="Lançar pagamento"
                        action={pagarVencidas}
                        campos={{ employee_id: b.func.id }}
                      />
                    )}
                  </span>
                </li>
              )}
              {v.lotes.map((l) => {
                const dias = diasAte(hoje, l.vence);
                return (
                  <li key={`${l.origem}-${l.vence}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b px-5 py-2 last:border-0">
                    <span>
                      <span className="font-medium">Horas de {formatarData(l.origem)}</span>
                      {l.minutos !== l.original && <span className="block text-xs text-muted-foreground">Restam {duracao(l.minutos)} de {duracao(l.original)}</span>}
                    </span>
                    <span className="text-right text-xs">
                      vence {formatarData(l.vence)}
                      <span className="block">{dias <= 30 ? <Status tom={dias <= 7 ? "perigo" : "atencao"}>{dias === 0 ? "hoje" : `em ${dias} dias`}</Status> : <span className="text-muted-foreground">em {dias} dias</span>}</span>
                    </span>
                    <span className="w-16 text-right font-semibold text-emerald-700 tabular-nums">{duracao(l.minutos)}</span>
                  </li>
                );
              })}
              {v.devendo > 0 && (
                <li className="flex items-center justify-between gap-2 px-5 py-2">
                  <span>
                    <span className="font-medium">Horas devidas pelo funcionário</span>
                    <span className="block text-xs text-muted-foreground">Compensa com as próximas horas a mais.</span>
                  </span>
                  <span className="font-semibold text-red-700 tabular-nums">−{duracao(v.devendo)}</span>
                </li>
              )}
            </ul>
          )}
        </Painel>
        <Painel titulo="Acordo de banco de horas" icone={FileSignature} descricao="Sem acordo escrito assinado o banco não vale (CLT art. 59): as horas viram extra.">
          <div className="space-y-3 border-t px-5 py-4 text-sm">
            {acordo ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <Status tom="sucesso">Assinado em {formatarData(acordo.assinado_em)}</Status>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {acordo.tipo === "coletivo" ? "Coletivo (sindicato)" : "Individual escrito"}
                    {acordo.observacao ? ` · ${acordo.observacao}` : ""}
                  </span>
                </span>
                {podeLancar && <ConfirmarAcao titulo="Remover o acordo?" descricao="O registro sai do portal (fica na auditoria). O papel assinado continua valendo." rotuloBotao="Remover" rotuloConfirmar="Remover acordo" action={removerAcordoBanco} campos={{ employee_id: b.func.id }} />}
              </div>
            ) : (
              <Status tom="atencao">Acordo não registrado</Status>
            )}
            {podeLancar && <AcordoBancoForm action={salvarAcordoBanco.bind(null, b.func.id)} hoje={hoje} atual={acordo} />}
          </div>
        </Painel>
      </div>
    </>
  );
}

export default async function BancoPage({ searchParams }: PageProps<"/ponto/banco">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/ponto/banco"), searchParams]);
  const gestor = gerePonto(sessao);
  const hoje = hojeLocal();
  const pedido = lerUuid(sp.funcionario);
  const eu = await meuFuncionario();

  // um funcionário: o pedido (gestor) ou o próprio
  if (pedido || !gestor) {
    const func = pedido && gestor ? await obterFuncPonto(pedido) : eu;
    if (!func) {
      return (
        <>
          <PageHeader eyebrow="Ponto" titulo="Banco de horas" />
          <Painel>
            <EstadoVazio icone={UserX} titulo="Seu usuário não está ligado a um funcionário" descricao="Peça ao administrador para ligar o seu usuário ao seu cadastro no RH." />
          </Painel>
        </>
      );
    }
    const [[b], regras, acordos] = await Promise.all([bancoDeHoras([func]), obterRegrasBanco(), listarAcordos([func.id])]);
    return (
      <>
        <PageHeader
          eyebrow="Ponto"
          titulo={`Banco de horas${func.id === eu?.id ? "" : ` · ${func.nome}`}`}
          descricao={`${func.nome} · ${func.filialCodigo} ${func.filialNome}. Meses fechados entram pelo fechamento; o mês aberto é calculado das marcações e ainda pode mudar.`}
          acoes={gestor && <Link href="/ponto/banco" className="text-sm text-fct-tinta underline">Equipe toda</Link>}
        />
        <Extrato b={b} podeLancar={administraPonto(sessao)} hoje={hoje} regras={regras} v={vencimentosDo(b, regras, hoje)} acordo={acordos.get(func.id) ?? null} />
      </>
    );
  }

  const filtros = lerFiltrosPonto(sp, sessao.papel === "gerente" ? sessao.branchId : null);
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const equipe = await listarEquipe({ filial: filtros.filial, departamento: filtros.departamento, q: filtros.q });
  const [bancosTodos, regras, acordos] = await Promise.all([bancoDeHoras(equipe), obterRegrasBanco(), listarAcordos(equipe.map((f) => f.id))]);
  const linhasTodas = bancosTodos.map((b) => ({ b, v: vencimentosDo(b, regras, hoje), acordo: acordos.get(b.func.id) ?? null })).sort((a, c) => a.b.total - c.b.total);
  type Linha = (typeof linhasTodas)[number];
  const acimaLimite = (l: Linha) => (regras.limitePositivoMin > 0 && l.b.total > regras.limitePositivoMin) || (regras.limiteNegativoMin > 0 && l.b.total < -regras.limiteNegativoMin);
  const situacao: Situacao = typeof sp.situacao === "string" && sp.situacao in SITUACOES ? (sp.situacao as Situacao) : "todos";
  const filtroSituacao: Record<Situacao, (l: Linha) => boolean> = {
    todos: () => true,
    vencidas: (l) => l.v.vencidas > 0,
    vencer: (l) => l.v.aVencer30 > 0,
    limite: acimaLimite,
    sem_acordo: (l) => !l.acordo,
  };
  const linhas = linhasTodas.filter(filtroSituacao[situacao]);
  const bancos = linhasTodas.map((l) => l.b);
  const totalPos = bancos.filter((b) => b.total > 0).reduce((s, b) => s + b.total, 0);
  const totalNeg = bancos.filter((b) => b.total < 0).reduce((s, b) => s + b.total, 0);
  const comVencidas = linhasTodas.filter((l) => l.v.vencidas > 0);
  const aVencer = linhasTodas.filter((l) => l.v.aVencer30 > 0);
  const assinados = linhasTodas.filter((l) => l.acordo).length;
  const pag = linhas.slice((pagina - 1) * TAMANHO, pagina * TAMANHO);
  const params = { filial: filtros.filial ?? (sp.filial === "todas" ? "todas" : undefined), departamento: filtros.departamento, q: filtros.q, situacao: situacao === "todos" ? undefined : situacao };
  const linkSituacao = (s: string) => {
    const q = new URLSearchParams(Object.entries({ ...params, situacao: s === "todos" ? undefined : s }).filter((e): e is [string, string] => !!e[1]));
    return `/ponto/banco${q.size ? `?${q}` : ""}`;
  };

  return (
    <>
      <PageHeader
        eyebrow="Ponto"
        titulo="Banco de horas"
        descricao={`Saldo de cada funcionário: meses fechados + o mês em aberto calculado das marcações. ${ACORDO_LABEL[regras.tipoAcordo]}: as horas vencem em ${regras.prazoMeses} meses. Clique no nome para ver o extrato.`}
        acoes={<BotoesExportar params={{ relatorio: "banco", filial: filtros.filial, departamento: filtros.departamento, q: filtros.q }} />}
      />
      <section className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador rotulo="Saldo da equipe" valor={saldoTexto(totalPos + totalNeg)} tomValor={totalPos + totalNeg < 0 ? "perigo" : "sucesso"} />
        <Indicador rotulo="Horas a compensar ou pagar" valor={duracao(totalPos)} tomValor="sucesso" detalhe={`${bancos.filter((b) => b.total > 0).length} com saldo positivo`} />
        <Indicador rotulo="Horas devidas" valor={duracao(-totalNeg)} tomValor={totalNeg ? "perigo" : undefined} detalhe={`${bancos.filter((b) => b.total < 0).length} com saldo negativo`} />
        <Indicador rotulo="Fora do limite" valor={linhasTodas.filter(acimaLimite).length} tomValor="atencao" detalhe={`Acima de ${duracao(regras.limitePositivoMin)} ou devendo mais de ${duracao(regras.limiteNegativoMin)}`} />
        <Indicador rotulo="Horas vencidas" icone={CalendarClock} valor={duracao(comVencidas.reduce((s, l) => s + l.v.vencidas, 0))} tomValor={comVencidas.length ? "perigo" : undefined} detalhe={`${comVencidas.length} pessoa(s): pagar com ${regras.adicionalPct}%`} />
        <Indicador rotulo="Vencem em 30 dias" valor={duracao(aVencer.reduce((s, l) => s + l.v.aVencer30, 0))} tomValor={aVencer.length ? "atencao" : undefined} detalhe={`${aVencer.length} pessoa(s): programar folga`} />
        <Indicador rotulo="Acordos assinados" icone={FileSignature} valor={`${assinados} de ${linhasTodas.length}`} tomValor={assinados < linhasTodas.length ? "atencao" : "sucesso"} detalhe="Registre no extrato de cada um" />
        <Indicador rotulo="Prazo de compensação" icone={Scale} valor={`${regras.prazoMeses} meses`} detalhe={regras.vigenteDesde ? `Implantado em ${formatarData(regras.vigenteDesde)}` : "Data de implantação não definida"} />
      </section>
      <BarraFiltrosPonto rota="/ponto/banco" filtros={filtros} />
      <nav aria-label="Situação no banco" className="mb-3 flex flex-wrap gap-2 text-sm">
        {Object.entries(SITUACOES).map(([k, rotulo]) => (
          <Link key={k} href={linkSituacao(k)} aria-current={situacao === k ? "page" : undefined} className={cn("rounded-full border px-3 py-1", situacao === k ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40")}>
            {rotulo}
          </Link>
        ))}
      </nav>
      <Painel titulo={`${linhas.length} funcionário(s)`} descricao="Do mais negativo ao mais positivo.">
        {linhas.length === 0 ? (
          <EstadoVazio icone={Hourglass} titulo="Ninguém neste filtro" compacto />
        ) : (
          <>
            <div className="border-t">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Funcionário</TableHead>
                    <TableHead className="hidden md:table-cell">Filial</TableHead>
                    <TableHead className="text-right">Positivas</TableHead>
                    <TableHead className="text-right">Negativas</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Mês aberto</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">Vence em 30d</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">Vencidas</TableHead>
                    <TableHead className="hidden xl:table-cell">Acordo</TableHead>
                    <TableHead className="text-right">Saldo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pag.map(({ b, v, acordo }) => (
                    <TableRow key={b.func.id}>
                      <TableCell>
                        <Link href={`/ponto/banco?funcionario=${b.func.id}`} className="font-medium hover:underline">
                          {b.func.nome}
                        </Link>
                        {b.func.departamento && <p className="text-xs text-muted-foreground">{b.func.departamento}</p>}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <span className="font-mono text-xs text-fct-tinta">{b.func.filialCodigo}</span> {b.func.filialNome}
                      </TableCell>
                      <TableCell className="text-right text-emerald-700 tabular-nums">{b.creditos ? duracao(b.creditos) : ""}</TableCell>
                      <TableCell className="text-right text-red-700 tabular-nums">{b.debitos ? duracao(b.debitos) : ""}</TableCell>
                      <TableCell className={cn("hidden text-right tabular-nums sm:table-cell", tomSaldo(b.saldoAberto))}>{saldoTexto(b.saldoAberto)}</TableCell>
                      <TableCell className="hidden text-right text-amber-700 tabular-nums lg:table-cell">{v.aVencer30 ? duracao(v.aVencer30) : ""}</TableCell>
                      <TableCell className="hidden text-right font-medium text-red-700 tabular-nums lg:table-cell">{v.vencidas ? duracao(v.vencidas) : ""}</TableCell>
                      <TableCell className="hidden xl:table-cell">{acordo ? <span className="text-xs text-muted-foreground">{formatarData(acordo.assinado_em)}</span> : <Status tom="atencao">Pendente</Status>}</TableCell>
                      <TableCell className={cn("text-right font-semibold tabular-nums", tomSaldo(b.total))}>{saldoTexto(b.total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="border-t px-4 py-3">
              <Paginacao pagina={pagina} paginas={Math.max(1, Math.ceil(linhas.length / TAMANHO))} total={linhas.length} tamanho={TAMANHO} params={params} />
            </div>
          </>
        )}
      </Painel>
      <Painel
        className="mt-4"
        titulo="Regras do banco de horas"
        icone={Scale}
        descricao={`${ACORDO_LABEL[regras.tipoAcordo]} · compensar em ${regras.prazoMeses} meses · vencidas pagas com ${regras.adicionalPct}% · limite de +${duracao(regras.limitePositivoMin)} / −${duracao(regras.limiteNegativoMin)}${regras.atualizadoEm ? ` · atualizado em ${formatarData(regras.atualizadoEm)}` : ""}`}
      >
        {administraPonto(sessao) ? (
          <details className="border-t">
            <summary className="cursor-pointer px-5 py-3 text-sm font-medium select-none">Mudar as regras (Administrador e RH)</summary>
            <RegrasBancoForm action={salvarRegrasBanco} regras={regras} />
          </details>
        ) : (
          regras.observacao && <p className="border-t px-5 py-3 text-sm text-muted-foreground">{regras.observacao}</p>
        )}
      </Painel>
    </>
  );
}
