// Venda diária do Painel de vendas: o dia (ou os dias) que a pessoa escolheu e com o que ele é comparado.
import { ehData, somarDias } from "@/lib/validacao/datas";
import { INICIO_HISTORICO } from "@/lib/vendas/coleta";

/** Até três meses por vez: cada dia volta do banco com uma linha por regional, e o retorno é limitado a 1.000 linhas. */
export const MAX_DIAS = 92;

const DIA_MS = 86_400_000;
const contarDias = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / DIA_MS) + 1;

export type DiasEscolhidos = { de: string; ate: string; dias: number; cortado: boolean };

/**
 * ?de=aaaa-mm-dd sozinho = só aquele dia; com ?ate= = de um dia a outro. `ultimo` = último dia com vendas (hoje parcial ou
 * ontem): é o que abre sem escolha, e nada passa dele. Datas trocadas são desviradas.
 */
export function lerDias(sp: Record<string, string | string[] | undefined>, ultimo: string): DiasEscolhidos {
  const dentro = (v: unknown) => (ehData(v) ? (v > ultimo ? ultimo : v < INICIO_HISTORICO ? INICIO_HISTORICO : v) : null);
  const a = dentro(sp.de) ?? dentro(sp.ate) ?? ultimo;
  const b = dentro(sp.ate) ?? a;
  const ate = a > b ? a : b;
  let de = a > b ? b : a;
  const cortado = contarDias(de, ate) > MAX_DIAS;
  if (cortado) de = somarDias(ate, -(MAX_DIAS - 1));
  return { de, ate, dias: contarDias(de, ate), cortado };
}

/**
 * Base da comparação: os mesmos dias da semana, semanas inteiras antes (um dia → 7 dias antes; um mês → 35). Só entram dias
 * fechados (até `ontem`): hoje pela metade contra um dia inteiro pareceria queda. Sem dia fechado, não há comparação.
 */
export function baseDaComparacao({ de, ate }: { de: string; ate: string }, ontem: string) {
  const fim = ate < ontem ? ate : ontem;
  if (de > fim) return null;
  const salto = Math.ceil(contarDias(de, fim) / 7) * 7;
  return { de, ate: fim, salto, baseDe: somarDias(de, -salto), baseAte: somarDias(fim, -salto) };
}

export const listarDias = (de: string, ate: string) => Array.from({ length: Math.max(0, contarDias(de, ate)) }, (_, i) => somarDias(de, i));
