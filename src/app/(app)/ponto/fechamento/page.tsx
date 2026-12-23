import Link from "next/link";
import { Lock, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Indicador, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { exigirAcesso } from "@/lib/auth/session";
import { dados } from "@/lib/data/consulta";
import { listarUnidadesParaSelecao } from "@/lib/data/funcionarios";
import { administraPonto, apurar, listarAjustes, listarEquipe, listarFechamentos, mesAnterior, nomesDePerfis, rotuloMes } from "@/lib/data/ponto";
import { espelhoCongelado, fechamentosComCopia, previaDoCongelado, versoesDoFechamento } from "@/lib/data/ponto-fechados";
import { formatarData, formatarDataHora, pluralizar } from "@/lib/formatos";
import { duracao, hojeLocal, limitesMes, saldoTexto } from "@/lib/ponto/calculo";
import { classificarFilial, ehRecorte, RECORTES, ROTULO_SITUACAO_FECHAMENTO, type Classificacao, type FilialNoMes, type Recorte } from "@/lib/ponto/fechamento";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { ehMes } from "@/lib/validacao/datas";
import { AbasPonto } from "../_ui/abas";
import { BarraFiltrosPonto, lerFiltrosPonto } from "../_ui/filtros";
import { FecharMes, ReabrirMes } from "./acoes-fechamento";
import { fecharMes, reabrirMes } from "./actions";

export const metadata = { title: "Fechamento do ponto" };

export default async function FechamentoPage({ searchParams }: PageProps<"/ponto/fechamento">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/ponto/fechamento"), searchParams]);
  const filtros = lerFiltrosPonto(sp, sessao.papel === "gerente" ? sessao.branchId : null);
  const hoje = hojeLocal();
  const mes = typeof sp.mes === "string" && ehMes(sp.mes) ? sp.mes : mesAnterior(hoje.slice(0, 7));
  const { de, ate } = limitesMes(mes);
  const terminou = ate < hoje;
  const pode = administraPonto(sessao);
  const supabase = await createClient();

  const equipe = (await listarEquipe({ filial: filtros.filial, desligados: true })).filter((f) => (!f.data_desligamento || f.data_desligamento >= de) && (!f.data_admissao || f.data_admissao <= ate));
  // quem marcou no mês: administrador e RH leem a mesma função do aviso da Central; os outros, as marcações que enxergam
  const aFechar = pode ? new Set((await dados(supabase.rpc("ponto_filiais_a_fechar", { p_competencia: `${mes}-01` }))).map((f) => f.branch_id)) : null;
  const [unidades, aps, fechs, pendentes] = await Promise.all([listarUnidadesParaSelecao(), apurar(equipe, de, ate > hoje ? hoje : ate, { comoFechado: true }), listarFechamentos([`${mes}-01`]), listarAjustes({ status: "pendente", filial: filtros.filial, de, ate })]);
  const fechados = fechs.filter((f) => f.status === "fechado" && (!filtros.filial || f.branch_id === filtros.filial));
  const escolhido = filtros.filial ? fechs.find((f) => f.branch_id === filtros.filial) : undefined;
  const [comCopia, versoes, congelado] = await Promise.all([pode ? fechamentosComCopia(fechados.map((f) => f.id)) : null, pode && escolhido ? versoesDoFechamento(escolhido.id) : [], pode && fechados.length ? espelhoCongelado() : false]);
  // a prévia compara a cópia com o cálculo de hoje: com o recurso ligado, o que a tela já leu é a própria cópia
  const verPrevia = pode && sp.previa === "1" && fechados.length > 0;
  const previa = verPrevia ? await previaDoCongelado(fechados, congelado ? await apurar(equipe, de, ate) : aps) : null;
  const nomes = await nomesDePerfis(supabase, [...fechs, ...versoes].flatMap((f) => [f.fechado_por, f.reaberto_por]).filter(Boolean) as string[]);

  type Linha = FilialNoMes & { id: string; nome: string; faltas: number; extra: number; saldo: number; saldoSemMarcar: number; semJornada: number; classe: Classificacao };
  const vazia = (id: string, nome: string): Linha => ({ id, nome, pessoas: 0, marcou: false, fechamento: null, ajustesPendentes: 0, inconsistencias: 0, marcaramSemJornada: 0, previstosSemMarcar: 0, faltas: 0, extra: 0, saldo: 0, saldoSemMarcar: 0, semJornada: 0, classe: classificarFilial({ pessoas: 0, marcou: false, fechamento: null, ajustesPendentes: 0, inconsistencias: 0, marcaramSemJornada: 0, previstosSemMarcar: 0 }) });
  // todas as filiais ativas entram na lista, mesmo sem ninguém no quadro: a tela diz por que cada uma fecha ou não. Gerente e
  // coordenador continuam vendo só as que têm gente que eles enxergam
  const porFilial = new Map<string, Linha>(pode ? unidades.filter((u) => (u.ativo || aFechar?.has(u.id)) && (!filtros.filial || u.id === filtros.filial)).map((u) => [u.id, vazia(u.id, `${u.codigo} ${u.nome}`)]) : []);
  for (const a of aps) {
    const l = porFilial.get(a.func.branch_id) ?? vazia(a.func.branch_id, `${a.func.filialCodigo} ${a.func.filialNome}`);
    const marcou = a.totais.diasTrabalhados > 0;
    l.pessoas++;
    if (marcou) l.marcou = true;
    if (marcou && a.totais.previsto === 0 && a.dias.some((d) => d.situacao === "sem_jornada" && d.marcacoes.length)) l.marcaramSemJornada++;
    if (!marcou && a.totais.previsto > 0) {
      l.previstosSemMarcar++;
      l.saldoSemMarcar += a.totais.saldo;
    }
    l.inconsistencias += a.totais.inconsistencias;
    l.faltas += a.totais.faltas;
    l.extra += a.totais.extra;
    l.saldo += a.totais.saldo;
    if (!a.jornadaAtual) l.semJornada++;
    porFilial.set(a.func.branch_id, l);
  }
  for (const p of pendentes) {
    const l = porFilial.get(p.branch_id);
    if (l) l.ajustesPendentes++;
  }
  const fechDe = new Map(fechs.map((f) => [f.branch_id, f]));
  for (const l of porFilial.values()) {
    l.fechamento = fechDe.get(l.id)?.status ?? null;
    if (aFechar) l.marcou = aFechar.has(l.id);
    l.classe = classificarFilial(l);
  }
  const filiais = [...porFilial.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  const recorte: Recorte = ehRecorte(sp.ver) ? sp.ver : filtros.filial ? "todas" : "entram";
  const no = (r: Recorte) => filiais.filter((f) => RECORTES[r].testa(f.classe, f));
  const naTabela = no(recorte);
  const entram = no("entram");
  const semMarcacao = no("sem_marcacao");
  const somar = (ls: Linha[], k: "saldo" | "inconsistencias" | "ajustesPendentes") => ls.reduce((s, f) => s + f[k], 0);
  const link = (r: Recorte) => `/ponto/fechamento?${new URLSearchParams({ mes, ...(filtros.filial ? { filial: filtros.filial } : typeof sp.filial === "string" && sp.filial ? { filial: sp.filial } : {}), ver: r })}`;
  const uma = filtros.filial ? filiais.find((f) => f.id === filtros.filial) : undefined;
  const fechUma = uma ? fechDe.get(uma.id) : undefined;
  const fechadas = no("fechadas").length;
  const comProblema = aps.filter((a) => a.totais.inconsistencias > 0 || !a.jornadaAtual);

  return (
    <>
      <PageHeader
        eyebrow="Ponto"
        titulo={`Fechamento · ${rotuloMes(mes)}`}
        descricao="Confira as inconsistências e os ajustes pendentes de cada filial. Fechar trava o mês e lança o saldo de cada funcionário no banco de horas; só o administrador reabre."
      />
      <AbasPonto grupo="fechamento" ativa="/ponto/fechamento" papel={sessao.papel} extras={sessao.telasExtras} sp={sp} />
      <BarraFiltrosPonto rota="/ponto/fechamento" filtros={filtros} mes={mes} busca={false} />

      <section className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador rotulo="Filiais fechadas" icone={Lock} valor={`${fechadas} de ${entram.length}`} detalhe="das que marcaram ponto no mês" tomValor={fechadas === entram.length && entram.length ? "sucesso" : undefined} href={link("entram")} />
        <Indicador rotulo="Dias com inconsistência" icone={TriangleAlert} valor={somar(entram, "inconsistencias")} detalhe="nas filiais que entram no fechamento" tomValor={somar(entram, "inconsistencias") ? "alerta" : undefined} href={link("inconsistencias")} />
        <Indicador rotulo="Ajustes pendentes" valor={pendentes.length} tomValor={pendentes.length ? "atencao" : undefined} href={link("aguardando")} />
        <Indicador
          rotulo="Saldo do mês"
          valor={saldoTexto(somar(entram, "saldo"))}
          detalhe={somar(semMarcacao, "saldo") ? `Fora desta conta: ${saldoTexto(somar(semMarcacao, "saldo"))} de filiais em que ninguém marcou ponto` : "nas filiais que entram no fechamento"}
        />
      </section>

      <nav aria-label="Filiais por situação" className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(RECORTES) as Recorte[]).map((r) => (
          <Link
            key={r}
            href={link(r)}
            aria-current={recorte === r ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm transition-colors", recorte === r ? "border-fct-tinta bg-fct-tinta/10 font-medium text-fct-tinta" : "text-muted-foreground hover:bg-muted")}
          >
            {RECORTES[r].rotulo} ({no(r).length})
          </Link>
        ))}
      </nav>

      {!pode && (
        <p className="mb-4 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          Aqui você acompanha o fechamento das suas filiais. Quem fecha o mês é o RH ou o administrador.
        </p>
      )}

      {!terminou && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {rotuloMes(mes)} ainda não terminou: dá para conferir, mas fechar só depois do último dia.
        </p>
      )}

      {uma && (
        <Painel
          className="mb-4"
          titulo={uma.nome}
          descricao={fechUma?.status === "fechado" ? `Fechado em ${formatarDataHora(fechUma.fechado_em)}${fechUma.fechado_por && nomes.get(fechUma.fechado_por) ? ` por ${nomes.get(fechUma.fechado_por)}` : ""}.` : fechUma?.status === "reaberto" ? `Reaberto em ${formatarDataHora(fechUma.reaberto_em)}: ${fechUma.motivo_reabertura ?? ""}` : "Mês aberto."}
          acao={
            fechUma?.status === "fechado"
              ? sessao.papel === "admin" && <ReabrirMes action={reabrirMes} id={fechUma.id} rotulo={`${rotuloMes(mes)} · ${uma.nome}`} />
              : pode && (
                  <FecharMes
                    action={fecharMes}
                    branchId={uma.id}
                    mes={mes}
                    rotulo={`${rotuloMes(mes)} · ${uma.nome}`}
                    inconsistencias={uma.inconsistencias}
                    aviso={
                      uma.previstosSemMarcar
                        ? `${uma.previstosSemMarcar === 1 ? "1 pessoa tem" : `${uma.previstosSemMarcar} pessoas têm`} jornada ou escala e não ${uma.previstosSemMarcar === 1 ? "marcou" : "marcaram"} nenhum dia: fechar agora lança ${saldoTexto(uma.saldoSemMarcar)} de falta no banco de horas.`
                        : null
                    }
                    bloqueio={!terminou ? "O mês ainda não terminou" : uma.ajustesPendentes ? `${uma.ajustesPendentes} ajuste(s) pendente(s)` : null}
                  />
                )
          }
        >
          {comProblema.length === 0 ? (
            <EstadoVazio icone={Lock} titulo="Nenhuma inconsistência" descricao="Todos com jornada definida e dias sem problemas." compacto />
          ) : (
            <ul className="border-t">
              {comProblema.map((a) => {
                const graves = a.dias.filter((d) => d.ocorrencias.some((o) => o.grave));
                return (
                  <li key={a.func.id} className="border-b px-5 py-2.5 text-sm last:border-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link href={`/ponto/espelho?funcionario=${a.func.id}&mes=${mes}`} className="font-medium hover:underline">
                        {a.func.nome}
                      </Link>
                      <span className="flex gap-2 text-xs">
                        {!a.jornadaAtual && <Status tom="atencao">Sem jornada</Status>}
                        {a.totais.incompletos > 0 && <Status tom="alerta">{a.totais.incompletos} incompleto(s)</Status>}
                        {a.totais.faltas > 0 && <Status tom="perigo">{a.totais.faltas} falta(s)</Status>}
                        <span className={cn("tabular-nums", a.totais.saldo < 0 ? "text-red-700" : "text-emerald-700")}>{saldoTexto(a.totais.saldo)}</span>
                      </span>
                    </div>
                    {graves.length > 0 && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {graves
                          .slice(0, 6)
                          .map((d) => `${formatarData(d.data).slice(0, 5)}: ${d.ocorrencias.find((o) => o.grave)!.texto.toLowerCase()}`)
                          .join(" · ")}
                        {graves.length > 6 ? ` · e mais ${graves.length - 6}` : ""}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Painel>
      )}

      {versoes.length > 0 && (
        <Painel className="mb-4" titulo="Fechamentos anteriores" descricao="Como o mês estava antes de cada reabertura. O saldo destas versões já saiu do banco de horas.">
          <ul className="border-t">
            {versoes.map((v) => (
              <li key={v.id} className="border-b px-5 py-2.5 text-sm last:border-0">
                <p className="font-medium">
                  {v.versao}º fechamento · {v.fechado_em ? formatarDataHora(v.fechado_em) : "—"}
                  {v.fechado_por && nomes.get(v.fechado_por) ? ` por ${nomes.get(v.fechado_por)}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  Reaberto em {formatarDataHora(v.reaberto_em)}
                  {v.reaberto_por && nomes.get(v.reaberto_por) ? ` por ${nomes.get(v.reaberto_por)}` : ""}: {v.motivo}
                </p>
                <details className="mt-1 text-xs">
                  <summary className="cursor-pointer underline">Saldo de cada pessoa ({v.pessoas.length})</summary>
                  <ul className="mt-1 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
                    {v.pessoas.map((p) => (
                      <li key={p.employee_id} className="flex justify-between gap-2">
                        <span>{equipe.find((f) => f.id === p.employee_id)?.nome ?? "Pessoa de outra filial hoje"}</span>
                        <span className="tabular-nums">{saldoTexto(p.minutos)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </Painel>
      )}

      {pode && fechados.length > 0 && (
        <Painel
          className="mb-4"
          titulo="Espelho dos meses fechados"
          descricao={
            congelado
              ? "O recurso está ligado: mês fechado com cópia mostra o espelho como estava no fechamento."
              : "O recurso está desligado: mês fechado é calculado de novo com as jornadas e os feriados de hoje. Quem decide ligar é o RH."
          }
          acao={
            !verPrevia && (
              <Link href={`${link(recorte)}&previa=1`} className="text-sm underline">
                {congelado ? "Comparar com o cálculo de hoje" : "Ver o que mudaria se ligar"}
              </Link>
            )
          }
        >
          {previa && (
            <div className="border-t px-5 py-3 text-sm">
              <p>
                {previa.mudam.length === 0 ? "Nenhum espelho com cópia está diferente do cálculo de hoje." : `${pluralizar(previa.mudam.length, "pessoa tem", "pessoas têm")} o espelho guardado diferente do calculado hoje.`}{" "}
                {previa.iguais > 0 && `${pluralizar(previa.iguais, "pessoa está igual", "pessoas estão iguais")}.`}{previa.semCopia > 0 && ` ${pluralizar(previa.semCopia, "pessoa", "pessoas")} sem cópia: o espelho continua calculado na hora.`}
              </p>
              {previa.mudam.length > 0 && (
                <ul className="mt-2 divide-y">
                  {previa.mudam.map((p) => (
                    <li key={p.id} className="flex flex-wrap justify-between gap-x-4 py-1.5">
                      <Link href={`/ponto/espelho?funcionario=${p.id}&mes=${mes}`} className="hover:underline">
                        <span className="font-mono text-xs">{p.filial}</span> {p.nome}
                      </Link>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        no fechamento {saldoTexto(p.guardado)} · hoje {saldoTexto(p.hoje)} · {pluralizar(p.dias.length, "dia muda", "dias mudam")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Painel>
      )}

      <Painel titulo="Por filial" descricao={uma ? undefined : "Escolha uma filial no filtro para ver os detalhes e fechar."}>
        {naTabela.length === 0 ? (
          <EstadoVazio icone={Lock} titulo="Nenhuma filial nesta situação" compacto />
        ) : (
          <div className="border-t">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Filial</TableHead>
                  <TableHead className="text-right">Pessoas</TableHead>
                  <TableHead className="text-right">Inconsistências</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Faltas</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Extras</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                  <TableHead className="text-right">Ajustes</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {naTabela.map((f) => {
                  const st = ROTULO_SITUACAO_FECHAMENTO[f.classe.situacao];
                  return (
                    <TableRow key={f.id} className={cn(f.id === uma?.id && "bg-muted/40")}>
                      <TableCell>
                        <Link href={`/ponto/fechamento?mes=${mes}&filial=${f.id}`} className="font-medium hover:underline">
                          {f.nome}
                        </Link>
                        {f.semJornada > 0 && <p className="text-xs text-amber-800">{f.semJornada} sem jornada</p>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{f.pessoas}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", f.inconsistencias && "text-orange-700")}>{f.inconsistencias}</TableCell>
                      <TableCell className="hidden text-right tabular-nums md:table-cell">{f.faltas}</TableCell>
                      <TableCell className="hidden text-right tabular-nums md:table-cell">{duracao(f.extra)}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", f.saldo < 0 ? "text-red-700" : "text-emerald-700")}>{saldoTexto(f.saldo)}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", f.ajustesPendentes && "text-amber-800")}>{f.ajustesPendentes}</TableCell>
                      <TableCell className="whitespace-normal">
                        <Status tom={st.tom}>{st.rotulo}</Status>
                        <p className="mt-0.5 max-w-72 min-w-44 text-xs text-muted-foreground">{f.classe.motivo}</p>
                        {comCopia && f.fechamento === "fechado" && !comCopia.has(fechDe.get(f.id)!.id) && <p className="mt-0.5 text-xs text-amber-800">Fechado sem a cópia do espelho: é sempre calculado na hora.</p>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </Painel>
    </>
  );
}
