// Lê os horários de robô (formato do cron, em UTC, como no vercel.json e no pg_cron) e diz quando foi e quando será a rodada.
const LIMITES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]] as const;
const MINUTO = 60_000;
/** Até onde procurar: nenhuma rotina fica mais de uma semana sem rodar. */
const MINUTOS_PROCURADOS = 8 * 24 * 60;

function valores(campo: string, [min, max]: readonly [number, number]): Set<number> {
  const out = new Set<number>();
  for (const parte of campo.split(",")) {
    const m = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(parte);
    if (!m) throw new Error(`Horário de robô que não sei ler: "${campo}"`);
    const de = m[1] === undefined ? min : Number(m[1]);
    const ate = m[1] === undefined ? max : Number(m[2] ?? m[1]);
    for (let v = de; v <= ate; v += Number(m[3] ?? 1)) out.add(v);
  }
  return out;
}

function casa(agenda: readonly string[]) {
  const regras = agenda.map((h) => {
    const campos = h.trim().split(/\s+/);
    if (campos.length !== 5) throw new Error(`Horário de robô que não sei ler: "${h}"`);
    return campos.map((c, i) => valores(c, LIMITES[i]));
  });
  return (ms: number) => {
    const d = new Date(ms);
    const agora = [d.getUTCMinutes(), d.getUTCHours(), d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCDay()];
    return regras.some((r) => r.every((v, i) => v.has(agora[i])));
  };
}

function procurar(agenda: readonly string[], partida: number, passo: 1 | -1): Date | null {
  const roda = casa(agenda);
  for (let i = 0; i < MINUTOS_PROCURADOS; i++) if (roda(partida + passo * i * MINUTO)) return new Date(partida + passo * i * MINUTO);
  return null;
}

/** A primeira rodada depois de `agora`. */
export const proximaRodada = (agenda: readonly string[], agora: Date) => procurar(agenda, Math.floor(agora.getTime() / MINUTO) * MINUTO + MINUTO, 1);
/** A última rodada que já devia ter começado em `ate`. */
export const rodadaPrevista = (agenda: readonly string[], ate: Date) => procurar(agenda, Math.floor(ate.getTime() / MINUTO) * MINUTO, -1);
