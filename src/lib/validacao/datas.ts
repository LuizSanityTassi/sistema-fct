// Datas, meses, horários e períodos: um lugar só para conferir o que chega pela URL, por formulário ou por arquivo.
//   data     "AAAA-MM-DD", dia de calendário, sem hora e sem fuso
//   mês      "AAAA-MM"
//   horário  "HH:MM", de 00:00 a 23:59
// "Hoje" é o dia em São Paulo, não o do servidor: ele roda em UTC e, depois das 21h daqui, já está no dia seguinte.

export const FUSO_BRASIL = "America/Sao_Paulo";

const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;
const RE_HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Fora destes anos é erro de digitação (o campo de data deixa passar 0202-03-01 no meio da digitação). */
const ANO_MIN = 1900;
const ANO_MAX = 2100;
const DIA_MS = 86_400_000;

const anoValido = (ano: number) => ano >= ANO_MIN && ano <= ANO_MAX;

/** Dia que existe no calendário: 2026-02-28 sim; 2026-02-31, 2026-13-01 e 2027-02-29 não. */
export function ehData(v: unknown): v is string {
  const m = typeof v === "string" ? RE_DATA.exec(v) : null;
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!anoValido(ano)) return false;
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

export function ehMes(v: unknown): v is string {
  const m = typeof v === "string" ? RE_MES.exec(v) : null;
  return !!m && anoValido(Number(m[1]));
}

/** Mês guardado como o primeiro dia dele: "2026-12-01". */
export function ehPrimeiroDiaDoMes(v: unknown): v is string {
  return ehData(v) && v.endsWith("-01");
}

export function ehHorario(v: unknown): v is string {
  return typeof v === "string" && RE_HORARIO.test(v);
}

/** O valor, se for uma data que existe; senão null. Serve para parâmetro da URL (que pode vir repetido) e campo de formulário. */
export const lerData = (v: unknown) => (ehData(v) ? v : null);
export const lerMes = (v: unknown) => (ehMes(v) ? v : null);

// ---------- hoje em São Paulo

const diaLocal = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO_BRASIL, year: "numeric", month: "2-digit", day: "2-digit" });

/** Dia em São Paulo de um instante (padrão: agora). */
export const diaBrasil = (instante: Date | string | number = new Date()) => diaLocal.format(new Date(instante));
export const hojeBrasil = (agora: Date | number = new Date()) => diaBrasil(agora);
export const mesBrasil = (agora: Date | number = new Date()) => diaBrasil(agora).slice(0, 7);
/** O dia de `n` dias atrás em São Paulo (0 = hoje, 1 = ontem). */
export const diasAtras = (n: number, agora: Date | number = new Date()) => somarDias(hojeBrasil(agora), -n);

// ---------- contas de calendário (sem fuso)

const meioDia = (data: string) => Date.parse(`${data}T12:00:00Z`);

export const somarDias = (data: string, n: number) => new Date(meioDia(data) + n * DIA_MS).toISOString().slice(0, 10);
/** Dias de `a` até `b` (negativo quando `b` vem antes). */
export const diasEntre = (a: string, b: string) => Math.round((meioDia(b) - meioDia(a)) / DIA_MS);

/** Último dia do mês "AAAA-MM" (aceita também uma data: vale o mês dela). */
export function ultimoDiaDoMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}

export function somarMeses(mes: string, n: number) {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
}

// ---------- dia e hora de São Paulo ↔ instante

const partesLocais = new Intl.DateTimeFormat("en-US", {
  timeZone: FUSO_BRASIL,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const deslocamentos = new Map<number, number>();

/** Diferença, em ms, entre o relógio de São Paulo e o UTC naquele instante. Vem da base de fusos, não de um "-3" fixo: se o horário de verão voltar, acompanha. */
export function deslocamentoBrasil(ms: number) {
  const hora = Math.floor(ms / 3_600_000); // o fuso só muda em hora cheia
  const guardado = deslocamentos.get(hora);
  if (guardado !== undefined) return guardado;
  const inicio = hora * 3_600_000;
  const p: Record<string, number> = {};
  for (const x of partesLocais.formatToParts(inicio)) p[x.type] = Number(x.value);
  const valor = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - inicio;
  if (deslocamentos.size > 5_000) deslocamentos.clear();
  deslocamentos.set(hora, valor);
  return valor;
}

/** Instante (ISO, UTC) de um dia e horário de São Paulo: ("2026-12-22", "08:30") → "2026-12-22T11:30:00.000Z". */
export function instanteBrasil(data: string, horario = "00:00") {
  const parede = Date.parse(`${data}T${horario.slice(0, 5)}:00Z`);
  // segunda passada: acerta o dia em que o relógio muda
  const palpite = parede - deslocamentoBrasil(parede);
  return new Date(parede - deslocamentoBrasil(palpite)).toISOString();
}

/**
 * Limites de um período de dias para filtrar coluna com data e hora: use `.gte(coluna, inicio)` e `.lt(coluna, fim)`.
 * O fim é o começo do dia seguinte: "até 23:59:59" perdia o que foi gravado no último segundo do dia.
 */
export const limitesDoPeriodo = (de: string, ate: string) => ({ inicio: instanteBrasil(de), fim: instanteBrasil(somarDias(ate, 1)) });
export const limitesDoMes = (mes: string) => limitesDoPeriodo(`${mes}-01`, ultimoDiaDoMes(mes));

// ---------- período de filtro

export type Periodo = { de: string; ate: string };

/**
 * Período "de / até" vindo da URL. Data que não existe não vale (entra a do padrão); `aviso` diz o que foi ignorado, para a
 * tela mostrar. Início depois do fim: entra o início do padrão ou, se nem ele couber, só o dia do fim.
 */
export function lerPeriodo(de: unknown, ate: unknown, padrao: Periodo): Periodo & { aviso: string | null } {
  const avisos: string[] = [];
  const ler = (v: unknown, reserva: string, nome: string) => {
    if (ehData(v)) return v;
    if (typeof v === "string" && v.trim()) avisos.push(`A data ${nome} não existe`);
    return reserva;
  };
  const fim = ler(ate, padrao.ate, "final");
  let inicio = ler(de, padrao.de, "inicial");
  if (inicio > fim) {
    if (!avisos.length) avisos.push("A data inicial era depois da final");
    inicio = padrao.de <= fim ? padrao.de : fim;
  }
  return { de: inicio, ate: fim, aviso: avisos.length ? `${avisos.join(" e ")}: mostrando o período abaixo.` : null };
}
