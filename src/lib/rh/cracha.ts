// Código do crachá: EAN-13 e o desenho do código de barras (o mesmo na tela e na imagem baixada). Módulo puro.
import { barrasEan, barrasRetangulos, digitoEan } from "@/lib/cartazes/barras";

/** Código novo, sorteado. Começa com 2, faixa de uso interno do EAN: nunca é igual ao código de um produto. */
export function novoCodigoCracha(): string {
  // o byte de 250 em diante é descartado, para os dez dígitos saírem com a mesma chance
  let d = "2";
  while (d.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 250 && d.length < 12) d += b % 10;
  return d + digitoEan(d);
}

/** 13 números com o dígito verificador certo. */
export const codigoCrachaValido = (codigo: string) => /^\d{13}$/.test(codigo) && barrasEan(codigo) !== null;

const MARGEM = 11;
const BARRA = 50;
const GUARDA = 55;

export type DesenhoCracha = { largura: number; altura: number; tamanhoTexto: number; barras: { x: number; w: number; h: number }[]; textos: { x: number; y: number; texto: string }[] };

/** Desenho em módulos (a menor barra tem largura 1), com a margem branca que o leitor precisa. Código inválido → null. */
export function desenhoCracha(codigo: string): DesenhoCracha | null {
  const b = codigoCrachaValido(codigo) ? barrasEan(codigo) : null;
  if (!b) return null;
  // as barras das pontas e do meio descem até os números
  const guarda = (x: number) => x < 3 || (x >= 45 && x < 50) || x >= 92;
  return {
    largura: b.modulos.length + 2 * MARGEM,
    altura: 66,
    tamanhoTexto: 10,
    barras: barrasRetangulos(b.modulos).map((r) => ({ x: r.x + MARGEM, w: r.w, h: guarda(r.x) ? GUARDA : BARRA })),
    textos: [
      { x: MARGEM - 6, y: 60, texto: codigo[0] },
      { x: MARGEM + 24, y: 60, texto: codigo.slice(1, 7) },
      { x: MARGEM + 71, y: 60, texto: codigo.slice(7) },
    ],
  };
}
