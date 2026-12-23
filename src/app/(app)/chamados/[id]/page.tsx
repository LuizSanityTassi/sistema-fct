import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Download, History, MessageSquare, Paperclip } from "lucide-react";
import { AvisoAtencao, AvisoSucesso } from "@/components/form/campo";
import { Aviso } from "@/components/layout/aviso";
import { PageHeader } from "@/components/layout/page-header";
import { TentarDeNovo } from "@/components/layout/tentar-de-novo";
import { exigirAcesso, podeAbrir } from "@/lib/auth/session";
import { ETAPAS_CHAMADO, papelAtende, STATUS_CHAMADO_LABEL, STATUS_ENCERRADOS, TRANSICOES, TRANSICOES_SOLICITANTE } from "@/lib/chamados/rotulos";
import { COR_SLA, duracao, situacaoSla } from "@/lib/chamados/sla";
import { ehImagem } from "@/lib/chamados/anexos";
import { dataHoje, podeAprovarGastos, podeVerGastos } from "@/lib/chamados/gastos";
import { linhaDoTempo, listarAtendentes, obterChamado } from "@/lib/data/chamados";
import { criarLeitor } from "@/lib/data/consulta";
import { coordenaFilialDoChamado, listarGastos } from "@/lib/data/gastos";
import { equipamentoDoChamado } from "@/lib/data/ti";
import { formatarDataHora } from "@/lib/formatos";
import { garantiaDoAtivo, nomeDoEquipamento } from "@/lib/ti/rotulos";
import { hojeBrasil } from "@/lib/validacao/datas";
import { alterarPrioridade, alterarStatusChamado, assumirChamado, atribuirChamado, comentarChamado } from "../actions";
import { AlterarPrioridade, AlterarStatusChamado, AssumirChamado, AtribuirChamado, ComentarioForm } from "../acoes-chamado";
import { adicionarGasto, aprovarGasto, editarGasto, removerGasto } from "../gastos-actions";
import { FotoAnexo } from "../foto-anexo";
import { GastosChamado } from "../gastos-chamado";
import { BadgePrioridade, BadgeStatusChamado, BadgeTipo } from "../badges-chamado";

export async function generateMetadata({ params }: PageProps<"/chamados/[id]">): Promise<Metadata> {
  const { id } = await params;
  const t = await obterChamado(id);
  return { title: t ? `#${t.numero} ${t.titulo}` : "Chamado" };
}

function Dado({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="sobrescrito">{rotulo}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

export default async function ChamadoPage({ params, searchParams }: PageProps<"/chamados/[id]">) {
  const [sessao, { id }, sp] = await Promise.all([exigirAcesso("/chamados"), params, searchParams]);
  const t = await obterChamado(id);
  if (!t) notFound();

  const atendente = t.responsavel === sessao.id || papelAtende(sessao.papel, t.categoria, sessao.equipeManutencao);
  const solicitante = t.solicitante === sessao.id;
  const encerrado = STATUS_ENCERRADOS.includes(t.status);
  const transicoes = atendente ? TRANSICOES[t.status] : solicitante ? TRANSICOES_SOLICITANTE[t.status] : [];
  const podeAssumir = !encerrado && papelAtende(sessao.papel, t.categoria, sessao.equipeManutencao) && t.responsavel !== sessao.id;
  const podeAtribuir = atendente && !encerrado;
  // a lista de atendentes e o equipamento não podem derrubar a ficha: se falharem, só o lugar deles avisa
  const { falhas, ler } = criarLeitor("chamado");
  const [itens, atendentes, equipamento] = await Promise.all([
    linhaDoTempo(id),
    podeAtribuir ? ler("quem pode atender", () => listarAtendentes(t.categoria)) : [],
    ler("equipamento", () => equipamentoDoChamado(id)),
  ]);
  const garantia = equipamento && garantiaDoAtivo(equipamento.garantia_ate, hojeBrasil());
  // gasto: manutenção, admin e Equipe de manutenção em qualquer chamado de manutenção; coordenador só nos da regional dele (e só lança)
  const gestaoGastos = podeVerGastos(sessao);
  const verGastos = t.categoria === "manutencao" && (gestaoGastos || (await coordenaFilialDoChamado(sessao, t.branch_id)));
  const gastos = verGastos ? await listarGastos(id) : [];
  const sla = situacaoSla(t);
  const fotos = itens.flatMap((i) => (i.anexo && ehImagem(i.anexo.nome) ? [i.anexo] : []));
  // trilho: as duas esperas ficam na etapa "Em atendimento"; cancelado mostra o trilho apagado
  const etapaAtual = t.status === "aguardando_usuario" || t.status === "aguardando_terceiro" ? "em_atendimento" : t.status;
  const indiceAtual = ETAPAS_CHAMADO.indexOf(etapaAtual);
  const tempoResolucao = t.resolved_at ? duracao((Date.parse(t.resolved_at) - Date.parse(t.created_at)) / 60_000) : null;

  return (
    <>
      <PageHeader
        eyebrow={`Chamado #${t.numero}`}
        titulo={t.titulo}
        acoes={
          <>
            <BadgeStatusChamado status={t.status} />
            {podeAssumir && (
              <AssumirChamado action={assumirChamado.bind(null, t.id, t.responsavel)} atendidoPor={t.quem_atende?.nome ?? null} />
            )}
            <AlterarStatusChamado action={alterarStatusChamado.bind(null, t.id)} statusAtual={t.status} opcoes={transicoes.filter((s) => s !== "resolvido")} />
            {/* sempre montado: se o relato não gravar, o diálogo aberto continua com o texto e o aviso */}
            <AlterarStatusChamado action={alterarStatusChamado.bind(null, t.id)} statusAtual={t.status} opcoes={transicoes.filter((s) => s === "resolvido")} exigeRelato={t.categoria === "manutencao"} />
          </>
        }
      />

      {sp.aberto === "1" && (
        <div className="mb-6 space-y-2">
          <AvisoSucesso mensagem={`Chamado #${t.numero} aberto. ${t.categoria === "manutencao" ? "Cada atualização aparece aqui e no sino, no alto da tela." : "Acompanhe as atualizações por aqui."}`} />
          {typeof sp.faltou === "string" && /^[1-9]$/.test(sp.faltou) && (
            <AvisoAtencao mensagem={`${sp.faltou === "1" ? "Um arquivo não foi enviado" : `${sp.faltou} arquivos não foram enviados`}. Confira na linha do tempo e envie de novo na caixa de comentário.`} />
          )}
        </div>
      )}

      <nav aria-label="Etapas do chamado" className="mb-4 rounded-xl border bg-card p-4">
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {ETAPAS_CHAMADO.map((e, i) => {
            const feita = t.status !== "cancelado" && i < indiceAtual;
            const atual = t.status !== "cancelado" && i === indiceAtual;
            return (
              <li key={e} className="flex items-center gap-2">
                {i > 0 && <span className={`h-px w-6 ${feita || atual ? "bg-fct-tinta" : "bg-border"}`} aria-hidden />}
                <span
                  aria-current={atual ? "step" : undefined}
                  className={`rounded-full border px-2.5 py-1 font-medium ${atual ? "border-fct-tinta/60 bg-fct-tinta/10 text-foreground" : feita ? "border-primary/30 bg-fct-tinta/5 text-fct-tinta" : "text-muted-foreground"}`}
                >
                  {STATUS_CHAMADO_LABEL[e]}
                  {atual && (t.status === "aguardando_usuario" || t.status === "aguardando_terceiro") ? ` · ${STATUS_CHAMADO_LABEL[t.status].toLowerCase()}` : ""}
                </span>
              </li>
            );
          })}
          {t.status === "cancelado" && <li className="ml-2 rounded-full border border-slate-300 bg-slate-50 px-2.5 py-1 font-medium text-slate-700">Cancelado</li>}
        </ol>
      </nav>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-2 text-sm font-semibold">Descrição</h2>
            {t.descricao ? (
              <p className="text-sm break-words whitespace-pre-line">{t.descricao}</p>
            ) : (
              <p className="text-sm text-muted-foreground">Sem descrição.</p>
            )}
          </section>

          {verGastos && <GastosChamado ticketId={t.id} gastos={gastos} hoje={dataHoje()} cancelado={t.status === "cancelado"} adicionar={adicionarGasto.bind(null, t.id)} editar={editarGasto} remover={removerGasto} podeEditar={gestaoGastos} podeAprovar={podeAprovarGastos(sessao)} aprovar={aprovarGasto} />}

          <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold">Linha do tempo</h2>
            <ol className="space-y-4">
              {itens.map((item) => (
                <li key={`${item.tipo}-${item.id}`} className="flex gap-3">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-fct-tinta/6 text-fct-tinta">
                    {item.tipo === "comentario" ? (
                      <MessageSquare className="size-3.5" aria-hidden />
                    ) : item.tipo === "anexo" ? (
                      <Paperclip className="size-3.5" aria-hidden />
                    ) : (
                      <History className="size-3.5" aria-hidden />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{item.autor ?? "Sistema"}</span> · {formatarDataHora(item.quando)}
                    </p>
                    {item.tipo === "comentario" && <p className="mt-1 text-sm break-words whitespace-pre-line">{item.texto}</p>}
                    {item.anexo &&
                      (ehImagem(item.anexo.nome) ? (
                        <FotoAnexo foto={item.anexo} fotos={fotos} />
                      ) : (
                        <a href={`/api/arquivos/anexo/${item.anexo.id}`} className="mt-1 inline-flex max-w-full items-center gap-1 text-sm text-fct-tinta underline">
                          <Download className="size-3.5 shrink-0" aria-hidden /> <span className="truncate">{item.anexo.nome}</span>
                        </a>
                      ))}
                    {item.tipo === "historico" && (
                      <p className="mt-1 text-sm">
                        {item.acao === "aberto" && "Abriu o chamado"}
                        {item.acao === "status" && (
                          <>
                            Situação: {item.de ?? "—"} <ArrowRight className="inline size-3" aria-hidden /> <strong>{item.para}</strong>
                          </>
                        )}
                        {item.acao === "prioridade" && (
                          <>
                            Prioridade: {item.de ?? "—"} <ArrowRight className="inline size-3" aria-hidden /> <strong>{item.para}</strong>
                          </>
                        )}
                        {item.acao === "responsavel" && (
                          <>
                            Responsável: {item.de ?? "ninguém"} <ArrowRight className="inline size-3" aria-hidden /> <strong>{item.para}</strong>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            {!encerrado ? (
              <div className="mt-6 border-t pt-4">
                <ComentarioForm action={comentarChamado.bind(null, t.id)} />
              </div>
            ) : (
              <p className="mt-6 border-t pt-4 text-sm text-muted-foreground">Chamado encerrado. Reabra para comentar.</p>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-2 text-sm font-semibold">Prazo de atendimento (SLA)</h2>
            <span className={`inline-block rounded-full border px-2.5 py-1 text-sm font-medium ${COR_SLA[sla.estado]}`}>{sla.texto}</span>
            <p className="mt-2 text-xs text-muted-foreground">
              Primeira resposta em até {duracao(sla.prazoMin)} (tempo corrido). Conta quando quem atende assume, muda a situação ou comenta.
            </p>
            {tempoResolucao && <p className="mt-2 text-xs text-muted-foreground">Resolvido em {tempoResolucao} desde a abertura.</p>}
          </section>
          <section className="rounded-xl border bg-card p-5">
            <h2 className="mb-4 text-sm font-semibold">Informações</h2>
            <dl className="grid gap-4">
              <Dado rotulo="Categoria">
                <BadgeTipo subcategoria={t.subcategoria} categoria={t.categoria} />
              </Dado>
              <Dado rotulo="Prioridade">
                <BadgePrioridade prioridade={t.prioridade} />
              </Dado>
              <Dado rotulo="Unidade">
                {t.unidade ? (
                  <Link href={`/filiais/${t.unidade.id}`} className="hover:underline">
                    <span className="font-mono text-xs text-fct-tinta">{t.unidade.codigo}</span> {t.unidade.nome}
                  </Link>
                ) : (
                  "—"
                )}
              </Dado>
              {equipamento && (
                <Dado rotulo="Equipamento">
                  {podeAbrir(sessao, "/ti/ativos") ? (
                    <Link href={`/ti/ativos/${equipamento.id}`} className="hover:underline">
                      {nomeDoEquipamento(equipamento)}
                    </Link>
                  ) : (
                    nomeDoEquipamento(equipamento)
                  )}
                  {garantia && garantia.situacao !== "vencida" && <span className="mt-1 block text-xs font-medium text-amber-800">Em garantia {garantia.texto}. Acione a garantia antes de pagar conserto.</span>}
                </Dado>
              )}
              {falhas.includes("equipamento") && (
                <Dado rotulo="Equipamento">
                  <span className="text-muted-foreground">Não consegui consultar agora.</span>
                </Dado>
              )}
              <Dado rotulo="Solicitante">{t.quem_abriu?.nome ?? "—"}</Dado>
              <Dado rotulo="Responsável">{t.quem_atende?.nome ?? <span className="text-muted-foreground">sem responsável</span>}</Dado>
              <Dado rotulo="Aberto em">{formatarDataHora(t.created_at)}</Dado>
              <Dado rotulo="Última atualização">{formatarDataHora(t.updated_at)}</Dado>
              {t.resolved_at && <Dado rotulo="Resolvido em">{formatarDataHora(t.resolved_at)}</Dado>}
            </dl>
          </section>
          {podeAtribuir && (
            <section className="space-y-4 rounded-xl border bg-card p-5">
              <AlterarPrioridade action={alterarPrioridade.bind(null, t.id)} atual={t.prioridade} />
              {atendentes ? (
                <AtribuirChamado action={atribuirChamado.bind(null, t.id)} atendentes={atendentes} responsavelAtual={t.responsavel} />
              ) : (
                <Aviso tom="atencao" acao={<TentarDeNovo />}>
                  Não consegui carregar a lista de quem pode atender este chamado.
                </Aviso>
              )}
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
