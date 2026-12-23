// O critério das pendências do DDA x Trier que os avisos contam e o endereço da lista já filtrada no mesmo critério.
// Módulo puro (servidor e navegador).
import { hojeBrasil, somarDias } from "@/lib/validacao/datas";

/** Situações que contam como pendência em aberto. */
export const STATUS_PENDENCIA_ABERTA = ["pendente", "em_analise"] as const;

const DIAS_A_VENCER = 3;
export const ROTULO_A_VENCER = `em até ${DIAS_A_VENCER} dias`;

/** De hoje até daqui a 3 dias, pelo calendário de São Paulo (os dois dias entram). */
export function janelaAVencer(agora: Date | number = Date.now()) {
  const de = hojeBrasil(agora);
  return { de, ate: somarDias(de, DIAS_A_VENCER) };
}

type FiltrosLink = {
  status?: string;
  prioridade?: number;
  filial?: number;
  responsavel?: string;
  q?: string;
  ordem?: "vencimento" | "valor" | "filial" | "antigas";
  /** Vencimento: sem ele o endereço diz "qualquer data". */
  vencimento?: { de: string; ate: string };
  /** Só as que a conciliação encontrou deste dia em diante (aaaa-mm-dd). */
  desde?: string;
};

/** Marca o endereço que veio de um número ou atalho: as datas dele não trocam as que a pessoa deixou guardadas. */
export const PARAMETRO_ATALHO = "atalho";

/**
 * Endereço da lista para um número que alguém contou. As datas vão sempre (vazias = qualquer data): sem elas a tela aplicaria o
 * período guardado no navegador e mostraria menos do que o número.
 */
export function linkPendencias(f: FiltrosLink = {}) {
  const q = new URLSearchParams();
  for (const [nome, valor] of Object.entries({ status: f.status, prioridade: f.prioridade, filial: f.filial, responsavel: f.responsavel, q: f.q, ordem: f.ordem, desde: f.desde })) {
    if (valor !== undefined && valor !== "") q.set(nome, String(valor));
  }
  q.set("venc_de", f.vencimento?.de ?? "");
  q.set("venc_ate", f.vencimento?.ate ?? "");
  q.set(PARAMETRO_ATALHO, "1");
  return `/conciliacao/pendencias?${q}`;
}
