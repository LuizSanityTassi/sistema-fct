// Erros no formato do PostgREST ({code, message, details, hint}) e o status HTTP que ele usa para cada código.

export class ErroApi extends Error {
  constructor(status, code, message, details = null, hint = null) {
    super(message);
    Object.assign(this, { status, code, details, hint });
  }
  corpo() {
    return { code: this.code, details: this.details, hint: this.hint, message: this.message };
  }
}

/** O que a homologação não cobre: 501 com o motivo, nunca um resultado inventado. */
export const naoCoberto = (o_que) => new ErroApi(501, "HOMOLOGACAO", `A homologação local não cobre: ${o_que}`, null, "Veja as limitações em homologacao/LEIA-ME.md.");

/** Status HTTP de um erro do Postgres (mesma tabela do PostgREST, Error.hs). */
export function statusDoPostgres(code, mensagem, autenticado) {
  if (!code) return 500;
  if (code.startsWith("PT")) {
    const n = Number(code.slice(2));
    return n >= 100 && n < 600 ? n : 500;
  }
  const exatos = { 23503: 409, 23505: 409, 25006: 405, 53400: 500, "57P01": 503, P0001: 400, "42P01": 404, "42P17": 500 };
  if (code in exatos) return exatos[code];
  if (code === "21000") return mensagem.endsWith("requires a WHERE clause") ? 400 : 500;
  if (code === "22023") return mensagem.startsWith("role") && mensagem.endsWith("does not exist") ? 401 : 400;
  if (code === "42883") return mensagem.startsWith("function xmlagg(") ? 406 : 404;
  if (code === "42501") return autenticado ? 403 : 401;
  const classes = {
    "08": 503, "09": 500, "0L": 403, "0P": 403, 25: 500, 28: 403, "2D": 500, 38: 500, 39: 500, "3B": 500, 40: 500,
    53: 503, 54: 500, 55: 500, 57: 500, 58: 500, F0: 500, HV: 500, P0: 500, XX: 500,
  };
  return classes[code.slice(0, 2)] ?? 400;
}

/** Converte a exceção do driver para o corpo que o supabase-js espera. */
export function erroDoPostgres(e, autenticado) {
  // RAISE SQLSTATE 'PGRST': mensagem e detalhe em JSON decidem corpo e status
  if (e.code === "PGRST") {
    try {
      const m = JSON.parse(e.message);
      const d = JSON.parse(e.detail);
      const r = new ErroApi(d.status, m.code, m.message, m.details ?? null, m.hint ?? null);
      r.cabecalhos = d.headers ?? {};
      return r;
    } catch {
      return new ErroApi(500, "PGRST121", "Could not parse JSON in the \"RAISE SQLSTATE 'PGRST'\" error", "MESSAGE/DETAIL inválidos");
    }
  }
  return new ErroApi(statusDoPostgres(e.code, e.message ?? "", autenticado), e.code ?? "", e.message, e.detail ?? null, e.hint ?? null);
}
