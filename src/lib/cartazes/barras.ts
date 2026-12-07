// Código de barras EAN-13 / EAN-8 da etiqueta de gôndola (sem biblioteca): devolve os módulos (1 = barra, 0 = espaço)
// para desenhar em SVG. UPC-A (12 dígitos) vira EAN-13 com 0 na frente. Dígito verificador errado = sem barras.

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((c) => c.replace(/./g, (b) => (b === "0" ? "1" : "0")));
const G = R.map((c) => c.split("").reverse().join(""));
const PARIDADE = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** Dígito verificador do EAN (pesos 3 e 1 a partir da direita). */
export function digitoEan(semDv: string) {
  let soma = 0;
  for (let i = 0; i < semDv.length; i++) soma += Number(semDv[semDv.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (soma % 10)) % 10;
}

/** EAN válido → { modulos, texto }; qualquer outra coisa → null. */
export function barrasEan(ean: string): { modulos: string; texto: string } | null {
  let d = ean.replace(/\D/g, "");
  if (d.length === 12) d = `0${d}`;
  if ((d.length !== 13 && d.length !== 8) || /^0+$/.test(d)) return null;
  if (digitoEan(d.slice(0, -1)) !== Number(d.at(-1))) return null;
  if (d.length === 8) {
    const esq = d.slice(0, 4).split("").map((c) => L[Number(c)]).join("");
    const dir = d.slice(4).split("").map((c) => R[Number(c)]).join("");
    return { modulos: `101${esq}01010${dir}101`, texto: d };
  }
  const par = PARIDADE[Number(d[0])];
  const esq = d.slice(1, 7).split("").map((c, i) => (par[i] === "L" ? L : G)[Number(c)]).join("");
  const dir = d.slice(7).split("").map((c) => R[Number(c)]).join("");
  return { modulos: `101${esq}01010${dir}101`, texto: d };
}

/** Retângulos das barras (x e largura em módulos), juntando as barras vizinhas. */
export function barrasRetangulos(modulos: string) {
  const r: { x: number; w: number }[] = [];
  for (let i = 0; i < modulos.length; i++) {
    if (modulos[i] !== "1") continue;
    const ult = r.at(-1);
    if (ult && ult.x + ult.w === i) ult.w++;
    else r.push({ x: i, w: 1 });
  }
  return r;
}
