// As situações de chamado que os cartões, as filas dos setores, a central de pendências e o filtro da lista usam.
// Cada situação é um critério só, lido de dois jeitos: `filtrarSituacao` monta o filtro da consulta e `naSituacao` confere uma
// linha já lida. Quem conta e quem lista passam por aqui, então o número do cartão é sempre o tamanho da lista que ele abre.
// Módulo puro (servidor e navegador).
import { STATUS_CHAMADO_LABEL, type PrioridadeChamado, type StatusChamado } from "./rotulos";
import { ehMes, limitesDoMes } from "@/lib/validacao/datas";
import { filtroSlaEstourado, situacaoSla } from "./sla";

export const STATUS_EM_ABERTO: StatusChamado[] = ["aberto", "em_analise", "em_atendimento", "aguardando_usuario", "aguardando_terceiro"];

const DIAS_RESOLVIDOS = 30;

type Criterio = {
  rotulo: string;
  /** Situações do banco que entram. */
  status: StatusChamado[];
  /** Só os que ninguém assumiu. */
  semResponsavel?: true;
  /** Os novos (status "aberto") só entram se alguém já assumiu. */
  novoSoComResponsavel?: true;
  /** Passou do prazo da primeira resposta e ninguém respondeu. */
  slaEstourado?: true;
  /** Resolvidos de tantos dias para cá. */
  resolvidosHaDias?: number;
};

export const SITUACOES = {
  abertos: { rotulo: "Em aberto", status: STATUS_EM_ABERTO },
  sem_responsavel: { rotulo: "Em aberto sem responsável", status: STATUS_EM_ABERTO, semResponsavel: true },
  em_andamento: { rotulo: "Em andamento", status: ["aberto", "em_analise", "em_atendimento"], novoSoComResponsavel: true },
  aguardando: { rotulo: "Aguardando (solicitante ou terceiro)", status: ["aguardando_usuario", "aguardando_terceiro"] },
  sla_estourado: { rotulo: "SLA estourado", status: STATUS_EM_ABERTO, slaEstourado: true },
  resolvidos_30: { rotulo: `Resolvidos nos últimos ${DIAS_RESOLVIDOS} dias`, status: ["resolvido"], resolvidosHaDias: DIAS_RESOLVIDOS },
  encerrados: { rotulo: "Encerrados", status: ["resolvido", "cancelado"] },
} as const satisfies Record<string, Criterio>;

export type Situacao = keyof typeof SITUACOES;
/** O que o filtro "Situação" aceita: um grupo, uma situação do banco ou tudo. */
export type FiltroSituacao = Situacao | StatusChamado | "todos";

export const ehSituacao = (v: string): v is Situacao => Object.hasOwn(SITUACOES, v);
export const ehFiltroSituacao = (v: string): v is FiltroSituacao => v === "todos" || ehSituacao(v) || Object.hasOwn(STATUS_CHAMADO_LABEL, v);

/** Critério do filtro; null = não filtra por situação. */
function criterioDe(f: FiltroSituacao): Criterio | null {
  if (f === "todos") return null;
  return ehSituacao(f) ? SITUACOES[f] : { rotulo: STATUS_CHAMADO_LABEL[f], status: [f] };
}

export const rotuloSituacao = (f: FiltroSituacao) => criterioDe(f)?.rotulo ?? "Todas as situações";

const inicioResolvidos = (dias: number, agora: number) => new Date(agora - dias * 86_400_000).toISOString();

export type LinhaChamado = {
  status: StatusChamado;
  responsavel: string | null;
  prioridade: PrioridadeChamado;
  created_at: string;
  /** Abertura ou última reabertura: é daqui que o prazo conta. */
  prazo_desde: string;
  resolved_at: string | null;
  primeira_resposta_em: string | null;
};

/** A linha já lida entra nesta situação? */
export function naSituacao(f: FiltroSituacao, t: LinhaChamado, agora = Date.now()) {
  const c = criterioDe(f);
  if (!c) return true;
  if (!c.status.includes(t.status)) return false;
  if (c.semResponsavel && t.responsavel) return false;
  if (c.novoSoComResponsavel && t.status === "aberto" && !t.responsavel) return false;
  if (c.slaEstourado && situacaoSla(t, agora).estado !== "estourado") return false;
  if (c.resolvidosHaDias && !(t.resolved_at && Date.parse(t.resolved_at) >= Date.parse(inicioResolvidos(c.resolvidosHaDias, agora)))) return false;
  return true;
}

/** O pedaço do construtor de consultas do Supabase que o filtro usa. */
type Consulta<Q> = {
  in(coluna: "status", valores: StatusChamado[]): Q;
  is(coluna: "responsavel" | "primeira_resposta_em", valor: null): Q;
  gte(coluna: "resolved_at", valor: string): Q;
  or(filtros: string): Q;
};

/** Põe a situação na consulta de `tickets` (serve para listar e para contar). */
export function filtrarSituacao<Q extends Consulta<Q>>(consulta: Q, f: FiltroSituacao, agora = Date.now()): Q {
  const c = criterioDe(f);
  if (!c) return consulta;
  let q = consulta.in("status", c.status);
  if (c.semResponsavel) q = q.is("responsavel", null);
  if (c.novoSoComResponsavel) q = q.or("status.neq.aberto,responsavel.not.is.null");
  if (c.slaEstourado) q = q.is("primeira_resposta_em", null).or(filtroSlaEstourado(agora));
  if (c.resolvidosHaDias) q = q.gte("resolved_at", inicioResolvidos(c.resolvidosHaDias, agora));
  return q;
}

/** Alta e crítica: o que as telas chamam de "urgente". */
export const PRIORIDADES_URGENTES: PrioridadeChamado[] = ["alta", "critica"];
export const ehUrgente = (p: PrioridadeChamado) => PRIORIDADES_URGENTES.includes(p);

/** As situações que a lista recebe com outro parâmetro (lerFiltrosChamados, em src/lib/data/chamados.ts). O resto vai em `status`. */
const NO_ENDERECO: Partial<Record<FiltroSituacao, Record<string, string>>> = {
  abertos: {},
  sem_responsavel: { responsavel: "sem" },
  em_andamento: { status: "andamento" },
  sla_estourado: { sla: "estourado" },
  resolvidos_30: { status: "resolvido", dias: String(DIAS_RESOLVIDOS) },
};

/** Quando o chamado foi aberto: os últimos N dias ("30") ou um mês ("2026-12"). É o período dos indicadores e das perguntas prontas. */
export const ehAbertura = (v: string) => /^[1-9]\d{0,2}$/.test(v) || ehMes(v);
export const rotuloAbertura = (v: string) => (ehMes(v) ? `abertos em ${v.slice(5)}/${v.slice(0, 4)}` : `abertos nos últimos ${v} dias`);
export function periodoAbertura(v: string, agora = Date.now()): { de: string; antesDe?: string } {
  if (!ehMes(v)) return { de: new Date(agora - Number(v) * 86_400_000).toISOString() };
  const { inicio, fim } = limitesDoMes(v);
  return { de: inicio, antesDe: fim };
}

/** Os indicadores dos chamados abertos num mês ("2026-12"). */
export const linkIndicadores = (mes: string) => `/chamados/indicadores?mes=${mes}`;

/** Endereço da lista de chamados já filtrada. Prioridade "urgente" = alta ou crítica. */
export function linkChamados(f: { situacao?: FiltroSituacao; categoria?: string; tipo?: string; prioridade?: PrioridadeChamado | "urgente"; filial?: string; visao?: "meus" | "atendo"; abertura?: string }) {
  const q = new URLSearchParams();
  if (f.categoria) q.set("categoria", f.categoria);
  if (f.tipo) q.set("tipo", f.tipo);
  for (const [nome, valor] of Object.entries(NO_ENDERECO[f.situacao ?? "abertos"] ?? { status: f.situacao! })) q.set(nome, valor);
  if (f.prioridade) q.set("prioridade", f.prioridade);
  if (f.filial) q.set("filial", f.filial);
  if (f.visao) q.set("visao", f.visao);
  if (f.abertura) q.set("abertura", f.abertura);
  const s = q.toString();
  return s ? `/chamados?${s}` : "/chamados";
}
