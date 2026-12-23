// Micromarketing: etapas do funil, resultados de visita e contas de distância. Sem banco (tela, ações e testes).
import type { RegraArquivo } from "@/lib/arquivos/regras";
import { ehMes } from "@/lib/validacao/datas";
import { ehChaveDe } from "@/lib/validacao/parametros";

export const ETAPAS = {
  prospectar: { rotulo: "A visitar", dica: "Achada, ainda sem visita.", tom: "neutro" },
  visitada: { rotulo: "Visitada", dica: "Já recebeu a visita e a apresentação.", tom: "info" },
  negociando: { rotulo: "Negociando", dica: "Interessada ou pediu retorno.", tom: "atencao" },
  convenio: { rotulo: "Convênio", dica: "Fechou o convênio.", tom: "sucesso" },
  sem_interesse: { rotulo: "Sem interesse", dica: "Não quer agora.", tom: "perigo" },
} as const;
export type Etapa = keyof typeof ETAPAS;
export const ORDEM_ETAPAS = Object.keys(ETAPAS) as Etapa[];
export const ehEtapa = (v: string): v is Etapa => ehChaveDe(ETAPAS, v);

export const RESULTADOS = {
  apresentou: "Apresentei o convênio",
  interessada: "Ficou interessada",
  retornar: "Pediu para voltar",
  sem_interesse: "Sem interesse",
  fechou: "Fechou o convênio",
} as const;
export type Resultado = keyof typeof RESULTADOS;
export const ehResultado = (v: string): v is Resultado => ehChaveDe(RESULTADOS, v);

/** Foto da visita: a tela e o servidor conferem a mesma regra. */
export const FOTO_VISITA = { extensoes: [".jpg", ".jpeg", ".png", ".webp"], tipos: ["image/jpeg", "image/png", "image/webp"], maximo: 10 * 1024 * 1024 } as const satisfies RegraArquivo;

/** A etapa da empresa depois de uma visita. Só anda para a frente, menos "sem interesse" e "fechou", que valem sempre. */
export function etapaDepoisDaVisita(atual: Etapa, r: Resultado): Etapa {
  if (r === "fechou") return "convenio";
  if (r === "sem_interesse") return atual === "convenio" ? "convenio" : "sem_interesse";
  const nova: Etapa = r === "apresentou" ? "visitada" : "negociando";
  if (atual === "convenio") return "convenio";
  if (atual === "sem_interesse") return nova;
  return ORDEM_ETAPAS.indexOf(nova) > ORDEM_ETAPAS.indexOf(atual) ? nova : atual;
}

/** Distância em metros entre dois pontos (haversine). */
export function distanciaM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

export const formatarDistancia = (m: number | null | undefined) =>
  m === null || m === undefined ? "—" : m < 1000 ? `${m} m` : `${(m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;

/** CNPJ só com os 14 dígitos (null se não tem 14). */
export function normalizarCnpj(v: string) {
  const d = v.replace(/\D/g, "");
  return d.length === 14 ? d : null;
}
export const formatarCnpj = (d: string | null) => (d && d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : "");

/** Visita a mais de 300 m da empresa: o GPS do celular não bate com o endereço (vale conferir). */
export const LONGE_DA_EMPRESA_M = 300;

/** "2026-12" → "2026-12-01"; vazio ou inválido = o mês de hoje. */
export function lerMes(v: string | undefined, hoje: string) {
  return v && ehMes(v) ? `${v}-01` : `${hoje.slice(0, 7)}-01`;
}
