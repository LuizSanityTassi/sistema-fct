// Número digitado por uma pessoa. Um leitor só para o portal inteiro: "2.500" é dois mil e quinhentos em todas as telas.
// (Os arquivos importados do Trier, da Omie e das planilhas têm leitores próprios, porque o formato de cada um é conhecido.)

const MILHAR = String.raw`[1-9]\d{0,2}(?:\.\d{3})+`;
const INTEIRO = /^\d+$/;
const MILHAR_SEM_DECIMAL = new RegExp(`^${MILHAR}$`);
/** Vírgula é o decimal: "1234,56", "1.234,56", ",5" e "8," (ainda digitando). */
const COM_VIRGULA = new RegExp(String.raw`^(\d*|${MILHAR}),(\d*)$`);
/** Ponto como decimal, copiado de planilha ou sistema em inglês: "2022.02". */
const COM_PONTO = /^(\d+)\.(\d+)$/;
/** Os dois separadores em ordem inglesa: "1,234.56". */
const INGLES = /^([1-9]\d{0,2}(?:,\d{3})+)\.(\d+)$/;

/**
 * Lê um número digitado em português. Volta null quando está vazio ou quando não dá para ter certeza do valor: a tela pede para
 * corrigir, em vez de gravar um número mil vezes maior ou menor.
 *
 *   "2.500" → 2500 · "2.500,50" → 2500.5 · "2500,5" → 2500.5 · "2022.02" → 2022.02 · "R$ 10" → 10 · "-3,5" → -3.5
 *   "0,125" → null com 2 casas (dinheiro) e 0.125 com `casas: 4`
 *
 * `casas`: quantas casas depois da vírgula são aceitas (2 = dinheiro; null = sem limite).
 */
export function lerNumero(texto: string | null | undefined, { casas = 2 }: { casas?: number | null } = {}): number | null {
  if (!texto) return null;
  let t = texto.replace(/R\$|\s/gi, "").replace(/^[−–]/, "-");
  const negativo = t.startsWith("-");
  if (negativo) t = t.slice(1);

  let inteiro = "";
  let decimal = "";
  let m: RegExpExecArray | null;
  if (INTEIRO.test(t)) inteiro = t;
  else if (MILHAR_SEM_DECIMAL.test(t)) inteiro = t.replace(/\./g, "");
  else if ((m = COM_VIRGULA.exec(t))) [inteiro, decimal] = [m[1].replace(/\./g, ""), m[2]];
  else if ((m = COM_PONTO.exec(t))) [inteiro, decimal] = [m[1], m[2]];
  else if ((m = INGLES.exec(t))) [inteiro, decimal] = [m[1].replace(/,/g, ""), m[2]];

  if (!inteiro && !decimal) return null;
  if (casas !== null && decimal.length > casas) return null;
  const n = Number(`${inteiro || "0"}.${decimal || "0"}`);
  return Number.isFinite(n) ? (negativo && n !== 0 ? -n : n) : null;
}

/** Para células editáveis: vazio apaga (null) e texto que não é número volta NaN, para a tela apontar o erro. Arredonda em centavos. */
export function lerCelula(texto: string): number | null {
  if (!texto.replace(/R\$|\s/gi, "")) return null;
  const n = lerNumero(texto, { casas: 4 });
  return n === null ? Number.NaN : Math.round(n * 100) / 100;
}
