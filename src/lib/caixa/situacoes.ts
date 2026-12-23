// As situações da diferença de caixa: um critério só para o aviso que conta e para a lista que ele abre.
// Módulo puro (servidor e navegador).
import { INICIO_OPERACAO } from "@/lib/operacao";
import { hojeBrasil } from "@/lib/validacao/datas";

const DIAS_PARADA = 5;
export const QUEBRA_EM_ABERTO = ["pendente", "justificada"];

export const FILTROS_SITUACAO = [
  { valor: "", rotulo: "Todas as situações" },
  { valor: "quebras", rotulo: "Todas as quebras (acima de R$ 2,00)" },
  { valor: "em_aberto", rotulo: "Em aberto (sem decisão)" },
  { valor: "pendente", rotulo: "Aguardando justificativa" },
  { valor: "parada", rotulo: `Sem justificativa há mais de ${DIAS_PARADA} dias` },
  { valor: "justificada", rotulo: "Justificadas (aguardando decisão)" },
  { valor: "sem_funcionario", rotulo: "Em aberto sem funcionário ligado" },
  { valor: "sem_gestor", rotulo: "Em aberto sem gestor" },
  { valor: "mantida", rotulo: "Desconto mantido" },
  { valor: "abonada", rotulo: "Abonadas" },
  { valor: "tolerancia", rotulo: "Tolerância (até R$ 2,00)" },
  { valor: "sem_diferenca", rotulo: "Sem diferença" },
] as const;

export type FiltroCaixa = (typeof FILTROS_SITUACAO)[number]["valor"];

type Consulta<Q> = {
  eq(coluna: string, valor: string): Q;
  in(coluna: string, valores: string[]): Q;
  is(coluna: string, valor: null): Q;
  lt(coluna: string, valor: string): Q;
};

/** Põe a situação na consulta de `caixa_diferencas` (serve para listar e para contar). Situação desconhecida não filtra. */
export function filtrarCaixa<Q extends Consulta<Q>>(consulta: Q, situacao: string, agora = Date.now()): Q {
  const quebra = () => consulta.eq("classe", "quebra");
  switch (situacao) {
    case "quebras":
      return quebra();
    case "em_aberto":
      return quebra().in("andamento", QUEBRA_EM_ABERTO);
    case "pendente":
    case "justificada":
    case "mantida":
    case "abonada":
      return quebra().eq("andamento", situacao);
    case "parada":
      return quebra().eq("andamento", "pendente").lt("coletado_em", new Date(agora - DIAS_PARADA * 86_400_000).toISOString());
    case "sem_funcionario":
      return quebra().in("andamento", QUEBRA_EM_ABERTO).is("employee_id", null);
    case "sem_gestor":
      return quebra().in("andamento", QUEBRA_EM_ABERTO).is("gestor_id", null);
    case "tolerancia":
    case "sem_diferenca":
      return consulta.eq("classe", situacao);
    default:
      return consulta;
  }
}

/** Só as quebras que a pessoa justifica: em que ela é o gestor; para o gerente, também as da loja sem gestor definido. */
export const daGestao = <Q extends { eq: (c: string, v: string) => Q; or: (f: string) => Q }>(q: Q, sessao: { id: string; papel: string }) =>
  sessao.papel === "gerente" ? q.or(`gestor_id.eq.${sessao.id},gestor_id.is.null`) : q.eq("gestor_id", sessao.id);

/** Endereço da lista na situação, desde o início da operação (é o período que os avisos contam). */
export const linkCaixa = (situacao: FiltroCaixa, periodo: { de?: string; ate?: string; filial?: string } = {}) =>
  `/financeiro/diferenca-caixa?${new URLSearchParams({ de: periodo.de ?? INICIO_OPERACAO, ate: periodo.ate ?? hojeBrasil(), ...(periodo.filial ? { filial: periodo.filial } : {}), ...(situacao ? { situacao } : {}) })}`;
