import Link from "next/link";
import { FileCheck2, Paperclip, Plus } from "lucide-react";
import { AvisoSucesso } from "@/components/form/campo";
import { ConfirmarAcao } from "@/components/layout/confirmar-acao";
import { PageHeader } from "@/components/layout/page-header";
import { EstadoVazio, Painel } from "@/components/layout/painel";
import { Status } from "@/components/layout/status";
import { Button } from "@/components/ui/button";
import { exigirAcesso } from "@/lib/auth/session";
import { apurar, gerePonto, lerData, listarFechamentos, listarJustificativas, meuFuncionario, recusadoHaPouco, type JustificativaLinha } from "@/lib/data/ponto";
import { competenciasDoPeriodo } from "@/lib/data/ponto-filial";
import { formatarData, formatarDataHora } from "@/lib/formatos";
import { hojeLocal, somarDias, TIPO_MARCACAO_LABEL } from "@/lib/ponto/calculo";
import { EFEITO_LABEL, MOTIVO_JUSTIFICATIVA_LABEL, OCORRENCIAS_JUSTIFICAVEIS, type MotivoJustificativa } from "@/lib/ponto/justificativas";
import type { Tom } from "@/lib/tons";
import { cn } from "@/lib/utils";
import { horaLocal } from "../_ui/marcacoes";
import { cancelarJustificativa, decidirJustificativa, enviarJustificativa } from "./actions";
import { DecidirJustificativa } from "./decidir-form";
import { NovaJustificativaForm } from "./nova-justificativa-form";

export const metadata = { title: "Justificativas de ponto" };

function situacao(j: JustificativaLinha): [string, Tom] {
  if (j.status === "pendente") return ["Pendente", "atencao"];
  if (j.status === "recusado") return ["Recusada", "perigo"];
  if (j.status === "cancelado") return ["Cancelada", "neutro"];
  return j.efeito === "abonar" ? [EFEITO_LABEL.abonar, "sucesso"] : [EFEITO_LABEL.registrar, "info"];
}

function periodoJustificativa(j: Pick<JustificativaLinha, "inicio" | "fim">) {
  return j.inicio === j.fim ? formatarData(j.inicio) : `${formatarData(j.inicio)} a ${formatarData(j.fim)}`;
}

export default async function JustificativasPage({ searchParams }: PageProps<"/ponto/justificativas">) {
  const [sessao, sp] = await Promise.all([exigirAcesso("/ponto/justificativas"), searchParams]);
  const gestor = gerePonto(sessao);
  const decide = gestor && sessao.papel !== "coordenador";
  const eu = await meuFuncionario();
  const aba = sp.aba === "minhas" || sp.aba === "equipe" || sp.aba === "decidir" ? sp.aba : decide ? "decidir" : "minhas";
  const nova = sp.nova === "1";
  const hoje = hojeLocal();

  // ---------- nova justificativa (sempre do próprio ponto) ----------
  let formNova: React.ReactNode = null;
  if (nova) {
    const data = lerData(sp.data) ?? hoje;
    let resumoDia: string | null = null;
    if (eu && data <= hoje) {
      const dia = (await apurar([eu], data, data))[0]?.dias[0];
      if (dia) {
        const marc = dia.marcacoes.length ? dia.marcacoes.map((m) => `${horaLocal(m.momento)} ${TIPO_MARCACAO_LABEL[m.tipo].toLowerCase()}`).join(" · ") : "nenhuma marcação";
        const oc = dia.ocorrencias.filter((o) => (OCORRENCIAS_JUSTIFICAVEIS as readonly string[]).includes(o.codigo)).map((o) => o.texto);
        resumoDia = `${formatarData(data)}: ${marc}${oc.length ? ` — ${oc.join("; ")}` : ""}`;
      }
    }
    formNova = (
      <Painel
        className="mb-4"
        titulo="Justificar o meu ponto"
        icone={FileCheck2}
        descricao="Faltou, chegou atrasado ou saiu antes? Diga o motivo e, se tiver, anexe o atestado ou a declaração. O gestor da filial decide: abonar, aceitar sem abonar ou recusar. Esqueceu de bater o ponto? Aí é um ajuste de ponto, não uma justificativa."
      >
        {eu ? (
          <>
            {resumoDia && <p className="border-t px-5 py-2 text-sm text-muted-foreground">{resumoDia}</p>}
            <NovaJustificativaForm action={enviarJustificativa} employeeId={eu.id} data={data} max={somarDias(hoje, 30)} />
          </>
        ) : (
          <p className="border-t px-5 py-3 text-sm text-destructive">Seu usuário não está ligado a um funcionário. Peça ao RH para fazer a ligação.</p>
        )}
      </Painel>
    );
  }

  // ---------- listas ----------
  const [pendentes, minhas, historico] = await Promise.all([
    decide ? listarJustificativas({ status: "pendente" }) : Promise.resolve([]),
    listarJustificativas({ meus: true, limite: 100 }),
    gestor && aba === "equipe" ? listarJustificativas({ limite: 300 }) : Promise.resolve([]),
  ]);
  const paraDecidir = pendentes.filter((j) => j.solicitado_por !== sessao.id && j.employee_id !== eu?.id);
  const meses = [...new Set(paraDecidir.flatMap((j) => competenciasDoPeriodo(j.inicio, j.fim)))];
  const fechados = new Set((meses.length ? await listarFechamentos(meses) : []).filter((f) => f.status === "fechado").map((f) => `${f.branch_id}|${f.competencia}`));
  // o endereço do aviso: os pedidos da pessoa recusados há pouco
  const soRecusados = aba === "minhas" && sp.so === "recusadas";
  const lista = aba === "decidir" ? paraDecidir : aba === "minhas" ? (soRecusados ? minhas.filter((j) => recusadoHaPouco(j, sessao.id)) : minhas) : historico.filter((j) => j.status !== "pendente");
  const ok = sp.ok === "enviada" ? "Justificativa enviada. O gestor da filial vai decidir; você acompanha aqui e no sino." : null;

  const abas = [
    ...(decide ? [{ v: "decidir", r: `Para decidir (${paraDecidir.length})` }] : []),
    { v: "minhas", r: "Minhas justificativas" },
    ...(gestor ? [{ v: "equipe", r: "Histórico da equipe" }] : []),
  ];

  return (
    <>
      <PageHeader
        eyebrow="Ponto"
        titulo="Justificativas"
        descricao="O colaborador justifica falta, atraso ou saída antecipada, com o comprovante. O gestor abona, aceita sem abonar ou recusa. Tudo fica registrado."
        acoes={
          !nova &&
          eu && (
            <Button nativeButton={false} render={<Link href="/ponto/justificativas?nova=1" />}>
              <Plus aria-hidden /> Nova justificativa
            </Button>
          )
        }
      />
      {ok && (
        <div className="mb-4">
          <AvisoSucesso mensagem={ok} />
        </div>
      )}
      {formNova}

      <nav aria-label="Listas" className="mb-3 flex flex-wrap gap-2">
        {abas.map((a) => (
          <Link
            key={a.v}
            href={`/ponto/justificativas?aba=${a.v}`}
            aria-current={aba === a.v ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm transition-colors", aba === a.v ? "border-fct-tinta bg-fct-tinta/10 font-medium text-fct-tinta" : "text-muted-foreground hover:bg-muted")}
          >
            {a.r}
          </Link>
        ))}
      </nav>

      <Painel>
        {lista.length === 0 ? (
          <EstadoVazio
            icone={FileCheck2}
            titulo={aba === "decidir" ? "Nenhuma justificativa esperando você" : aba === "minhas" ? "Você não enviou justificativas" : "Nenhuma justificativa decidida"}
            descricao={aba === "minhas" ? "Faltou ou chegou atrasado? Use “Nova justificativa” ou o link “Justificar” no espelho." : undefined}
            compacto
          />
        ) : (
          <ul>
            {lista.map((j) => {
              const [rotulo, tom] = situacao(j);
              const mesFechado = competenciasDoPeriodo(j.inicio, j.fim).some((m) => fechados.has(`${j.branch_id}|${m}`));
              return (
                <li key={j.id} className="grid gap-3 border-b px-5 py-3 last:border-0 md:grid-cols-[1fr_auto] md:items-center">
                  <div className="min-w-0 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{j.funcionario}</span>
                      <span className="text-xs text-muted-foreground">{j.filial}</span>
                      <Status tom={tom}>{rotulo}</Status>
                      {mesFechado && j.status === "pendente" && <Status tom="info">Mês fechado</Status>}
                    </p>
                    <p className="text-sm">
                      <Link href={`/ponto/espelho?funcionario=${j.employee_id}&mes=${j.inicio.slice(0, 7)}`} className="tabular-nums hover:underline">
                        {periodoJustificativa(j)}
                      </Link>{" "}
                      · {MOTIVO_JUSTIFICATIVA_LABEL[j.motivo_tipo as MotivoJustificativa] ?? j.motivo_tipo}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      “{j.motivo}” · enviada {j.solicitante && j.solicitado_por !== sessao.id ? `por ${j.solicitante} ` : ""}em {formatarDataHora(j.solicitado_em)}
                    </p>
                    {j.anexo_path && (
                      <p className="text-xs">
                        <a href={`/api/arquivos/justificativa/${j.id}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-fct-tinta hover:underline">
                          <Paperclip className="size-3" aria-hidden /> {j.anexo_nome ?? "Comprovante"}
                        </a>
                      </p>
                    )}
                    {j.decidido_em && j.status !== "cancelado" && (
                      <p className="text-xs text-muted-foreground">
                        {rotulo} {j.decisor ? `por ${j.decisor} ` : ""}em {formatarDataHora(j.decidido_em)}
                        {j.resposta ? `: “${j.resposta}”` : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex justify-end">
                    {aba === "decidir" && j.status === "pendente" && (sessao.papel === "admin" || !mesFechado) && (
                      <DecidirJustificativa
                        action={decidirJustificativa}
                        id={j.id}
                        resumo={`${j.funcionario} · ${periodoJustificativa(j)} · ${MOTIVO_JUSTIFICATIVA_LABEL[j.motivo_tipo as MotivoJustificativa] ?? j.motivo_tipo}`}
                        mesFechado={mesFechado}
                      />
                    )}
                    {aba === "minhas" && j.status === "pendente" && j.solicitado_por === sessao.id && (
                      <ConfirmarAcao
                        titulo="Cancelar justificativa?"
                        descricao="Ela sai da fila do gestor. Você pode mandar de novo depois."
                        rotuloBotao="Cancelar"
                        rotuloConfirmar="Cancelar justificativa"
                        action={cancelarJustificativa}
                        campos={{ id: j.id }}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Painel>
    </>
  );
}
