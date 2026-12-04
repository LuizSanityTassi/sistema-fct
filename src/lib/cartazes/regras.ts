// Criador de cartazes e etiquetas: formatos de impressão, chamadas da FCT e a conferência de cada cartaz contra a
// RDC 96/2008 da ANVISA (propaganda de medicamento, texto consolidado lido em 04/12/2026) e a oferta de preço (CDC).
// Sem banco: tela, ações e testes. Na dúvida sobre medicamento, quem decide é a farmacêutica responsável (RT).
//
// O que a RDC 96 pede e o sistema aplica:
// - art. 18: preço de medicamento ao público com nome comercial, substância ativa (DCB), apresentação (concentração,
//   forma e quantidade), nº de registro na ANVISA, detentor do registro e o preço; com receita, só em lista;
// - art. 22: substância ativa com no mínimo 50% do tamanho do nome comercial; sem receita: "SE PERSISTIREM OS
//   SINTOMAS, O MÉDICO DEVERÁ SER CONSULTADO";
// - arts. 23 e 24: sem receita, a advertência "(NOME) É UM MEDICAMENTO. SEU USO PODE TRAZER RISCOS…" (ou a do anexo
//   III para a substância) com no mínimo 35% do tamanho da maior letra da peça;
// - art. 11, §4º: preço promocional junto com o preço integral; arts. 5º, 8º, 9º, 10 e 26: expressões proibidas.

export const FORMATOS = {
  a4: { rotulo: "Cartaz A4", dica: "1 por folha A4", porFolha: 1 },
  a5: { rotulo: "Cartaz A5", dica: "2 por folha A4 (deitado)", porFolha: 2 },
  a6: { rotulo: "Cartaz A6", dica: "4 por folha A4", porFolha: 4 },
  etiqueta: { rotulo: "Etiqueta de gôndola", dica: "24 por folha A4 (7 × 3,7 cm)", porFolha: 24 },
} as const;
export type Formato = keyof typeof FORMATOS;
export const ehFormato = (v: string): v is Formato => v in FORMATOS;

/** Chamadas das campanhas da FCT (o texto da faixa do cartaz); "" = sem chamada. */
export const CHAMADAS = ["OFERTA", "PREÇO BAIXO", "OUTLET FCT", "FECHA MÊS FCT", "OFERTA RELÂMPAGO", "LEVE MAIS PAGUE MENOS", "CAIXOTE DOURADO", "LANÇAMENTO", ""] as const;

export const TIPOS = {
  comum: { rotulo: "Não é medicamento", dica: "Higiene, beleza, bebê, suplemento, conveniência." },
  mip: { rotulo: "Medicamento sem receita", dica: "Isento de prescrição: o cartaz leva os dados do registro e a advertência da ANVISA." },
  receita: { rotulo: "Medicamento com receita", dica: "Tarja vermelha ou preta: sem cartaz; só a etiqueta de preço (lista)." },
} as const;
export type TipoProduto = keyof typeof TIPOS;
export const ehTipo = (v: string): v is TipoProduto => v in TIPOS;

export type ItemCartaz = {
  id: string;
  codigo: string;
  ean: string;
  /** Nome comercial (ou a substância, no genérico). */
  nome: string;
  /** Apresentação: concentração, forma e quantidade ("500 mg, 20 comprimidos"); no não-medicamento, o complemento. */
  complemento: string;
  substancia: string;
  registro: string;
  detentor: string;
  /** null = a advertência padrão do art. 23. */
  advertencia: string | null;
  preco: number | null;
  precoDe: number | null;
  /** null = a chamada padrão da impressão. */
  chamada: string | null;
  /** null = a condição padrão da impressão. */
  condicao: string | null;
  tipo: TipoProduto;
  copias: number;
};

export type Ajustes = { formato: Formato; chamada: string; condicao: string; validade: string; mostrarCodigo: boolean };

export function itemVazio(id: string, parcial: Partial<ItemCartaz> = {}): ItemCartaz {
  return { id, codigo: "", ean: "", nome: "", complemento: "", substancia: "", registro: "", detentor: "", advertencia: null, preco: null, precoDe: null, chamada: null, condicao: null, tipo: "comum", copias: 1, ...parcial };
}

/** Parece medicamento pelo nome ou pela linha do Click: começa como "com receita" (o mais restrito) até alguém marcar. */
const CARA_DE_REMEDIO = /\d+(?:[.,]\d+)?\s*(?:mg|mcg|ui)\b|comprimid|\bcomp\b|\bcpr?s?\b|c[aá]psula|dr[aá]gea|xarope|\bgotas\b|suspens[aã]o|pomada|injet[aá]vel|ampola|supositório|col[ií]rio|gen[eé]rico|similar|medicament/i;
export function tipoProvavel(nome: string, linha?: string | null): TipoProduto {
  return CARA_DE_REMEDIO.test(`${nome} ${linha ?? ""}`) ? "receita" : "comum";
}

/** A advertência do art. 23, parágrafo único (substância fora do anexo III), com o nome do produto. */
export function advertenciaMip(nome: string) {
  const n = nome.trim().toUpperCase() || "ESTE PRODUTO";
  return `${n} É UM MEDICAMENTO. SEU USO PODE TRAZER RISCOS. PROCURE O MÉDICO E O FARMACÊUTICO. LEIA A BULA.`;
}
export const PERSISTIREM = "SE PERSISTIREM OS SINTOMAS, O MÉDICO DEVERÁ SER CONSULTADO.";

/** Valor em reais separado para o preço grande: "12", "99". */
export function partesPreco(v: number) {
  const [i, c] = v.toFixed(2).split(".");
  return { inteiro: Number(i).toLocaleString("pt-BR"), centavos: c };
}
export const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "12,90", "R$ 12.90", "1.234,5" → número (null se não é preço). */
export function lerPreco(v: string): number | null {
  const t = v.replace(/[R$\s]/g, "");
  if (!t) return null;
  const n = Number(/,\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
}

// o que a propaganda de medicamento não pode dizer (bloqueia a impressão)
const PROIBIDO_MEDICAMENTO: [RegExp, string][] = [
  [/\bcura(?!tiv)|\bcurar|\bcurad[oa]\b/i, "promessa de cura (propaganda enganosa, arts. 4º e 7º)"],
  [/milagr/i, "“milagre” (propaganda enganosa, art. 4º)"],
  [/garant/i, "garantia de resultado (art. 4º)"],
  [/sem (efeitos? colatera|contra.?indica|riscos?)/i, "dizer que não tem risco ou efeito colateral (art. 4º)"],
  [/\b(segur[oa]|eficaz|eficiente|absolut[oa]|excelente|total|totalmente|100\s?%)/i, "seguro, eficaz, absoluto, total… (art. 9º: só com estudo citado)"],
  [/comprovad|cientificamente|ensaios? cl[ií]nicos?|aprovado pela anvisa|recomendado por m[eé]dicos?/i, "“comprovado” ou aval de estudo, ANVISA ou médico (art. 26)"],
  [/gr[aá]tis|brinde|sorteio|pr[eê]mio|\bganhe\b|\bpontos?\b/i, "brinde, sorteio, prêmio ou pontos com medicamento (arts. 5º e 10)"],
  [/\b(tome|use|experimente|tenha|compre j[aá])\b/i, "imperativo como “tome”, “use”, “experimente” (art. 8º, VII)"],
  [/saboros[oa]|gostos[oa]|delicios[oa]/i, "“saboroso”, “gostoso” (art. 8º, VI)"],
];
// em qualquer produto (aviso): o que costuma ser propaganda enganosa
const PROIBIDO_TODOS: [RegExp, string][] = [
  [/\bcura(?!tiv)|\bcurar\b/i, "promessa de cura"],
  [/milagr/i, "“milagre”"],
];
const ESTIMULA_CONSUMO = /leve\s*\d|pague\s*\d|leve mais|compre\s*\d|\d\s*por\s*\d|unidades? por/i;
const CHAMADA_PROMO = /oferta|promo|outlet|rel[aâ]mpago|desconto|off\b|black|queima|leve|pague/i;

export type Conferencia = { bloqueios: string[]; avisos: string[] };

/** Como o cartaz sai de fato (o que a regra tira fica de fora). */
export function cartazFinal(item: ItemCartaz, a: Ajustes) {
  const remedio = item.tipo !== "comum";
  const lista = remedio && a.formato === "etiqueta"; // etiqueta de medicamento = lista de preço (art. 18)
  const semOferta = item.tipo === "receita" || lista;
  const chamada = semOferta ? "" : (item.chamada ?? a.chamada).trim();
  const condicao = semOferta ? "" : (item.condicao ?? a.condicao).trim();
  const de = !semOferta && item.precoDe !== null && item.preco !== null && item.precoDe > item.preco ? item.precoDe : null;
  const advertencias = item.tipo === "mip" && a.formato !== "etiqueta" ? [(item.advertencia ?? "").trim() || advertenciaMip(item.nome), PERSISTIREM] : [];
  return { chamada, condicao, de, advertencias, remedio, lista };
}

/** O que impede imprimir (bloqueio) e o que vale olhar antes (aviso), para um cartaz no formato escolhido. */
export function conferirCartaz(item: ItemCartaz, a: Ajustes): Conferencia {
  const bloqueios: string[] = [];
  const avisos: string[] = [];
  const remedio = item.tipo !== "comum";
  const fin = cartazFinal(item, a);
  const texto = [item.nome, item.complemento, (item.chamada ?? a.chamada), (item.condicao ?? a.condicao), item.advertencia ?? ""].join(" ");

  if (!item.nome.trim()) bloqueios.push("Falta o nome do produto.");
  if (item.preco === null || item.preco <= 0) bloqueios.push("Falta o preço à vista em reais.");
  if (item.precoDe !== null && item.preco !== null && item.precoDe <= item.preco) avisos.push("O preço “DE” não é maior que o “POR”: o “DE” não sai.");

  if (remedio) {
    const falta = [
      !item.substancia.trim() && "a substância ativa (DCB)",
      !item.complemento.trim() && "a apresentação (concentração, forma e quantidade)",
      !item.registro.trim() && "o nº de registro na ANVISA",
      !item.detentor.trim() && "o detentor do registro (laboratório)",
    ].filter(Boolean);
    if (falta.length) bloqueios.push(`Medicamento: falta ${falta.join(", ")} (RDC 96/2008, art. 18).`);
    const digitos = item.registro.replace(/\D/g, "");
    if (item.registro.trim() && (digitos.length < 9 || digitos.length > 13)) avisos.push("O nº de registro na ANVISA costuma ter 9 a 13 dígitos (está na caixa: “Reg. MS nº …”).");
    // a advertência é texto obrigatório: não entra na procura por palavra proibida
    const semAdv = [item.nome, item.complemento, (item.chamada ?? a.chamada), (item.condicao ?? a.condicao)].join(" ");
    for (const [re, oque] of PROIBIDO_MEDICAMENTO) if (re.test(semAdv)) bloqueios.push(`Tire do texto: ${oque}.`);
  } else {
    for (const [re, oque] of PROIBIDO_TODOS) if (re.test(texto)) avisos.push(`Evite: ${oque} (propaganda enganosa).`);
  }

  if (item.tipo === "receita" && a.formato !== "etiqueta") bloqueios.push("Medicamento com receita não tem cartaz: o preço vai só na etiqueta, como lista (RDC 96/2008, art. 18).");
  if (remedio && a.formato === "etiqueta" && ((item.chamada ?? a.chamada).trim() || (item.precoDe ?? 0) > (item.preco ?? 0)))
    avisos.push("Etiqueta de medicamento sai como lista de preço: sem chamada e sem “DE”. Oferta de medicamento sem receita vai no cartaz.");
  if (item.tipo === "mip" && a.formato !== "etiqueta") {
    if (ESTIMULA_CONSUMO.test(texto)) avisos.push("“Leve mais / pague menos” em medicamento pode estimular o uso indiscriminado (art. 8º, I): confirme com a RT.");
    if (CHAMADA_PROMO.test(fin.chamada) && fin.de === null) avisos.push("Oferta de medicamento: informe também o preço integral no “DE” (art. 11, §4º).");
    if (item.advertencia === null) avisos.push("Algumas substâncias têm advertência própria no anexo III da RDC 96/2008: confira com a RT e troque no campo “Advertência”, se for o caso.");
  }
  if (a.formato !== "etiqueta" && !a.validade && (fin.chamada || fin.de !== null)) avisos.push("Oferta sem validade: o preço vale enquanto o cartaz estiver exposto.");
  if (item.nome.length > 60 && a.formato !== "a4") avisos.push("Nome comprido: pode ficar pequeno nesse formato.");
  return { bloqueios, avisos };
}

/**
 * Tamanhos das letras do cartaz, em % do lado menor (cqmin). No medicamento sem receita, a maior letra fica menor para
 * a advertência caber com 35% dela (art. 24) e a substância tem pelo menos 50% do nome (art. 22).
 */
export function tamanhos(item: ItemCartaz, chamada: string, comAdvertencia: boolean) {
  const n = item.nome.trim().length;
  const escNome = n <= 14 ? 1 : n <= 22 ? 0.82 : n <= 32 ? 0.68 : n <= 45 ? 0.57 : 0.48;
  const digitos = item.preco === null ? 2 : partesPreco(item.preco).inteiro.length;
  const escPreco = digitos <= 2 ? 1 : digitos === 3 ? 0.8 : 0.64;
  const teto = comAdvertencia ? 11 : 99; // maior letra da peça (com a advertência a 35% dela, o cartaz ainda cabe no A6)
  const chamadaT = chamada ? Math.min(13, 100 / Math.max(chamada.length, 1), teto) : 0;
  const nomeT = Math.min(12 * escNome, teto);
  const precoT = Math.min(30 * escPreco, teto);
  const maior = Math.max(chamadaT, nomeT, precoT);
  return {
    chamada: chamadaT,
    nome: nomeT,
    substancia: Math.max(nomeT * 0.5, 3.2),
    complemento: Math.min(5.5, Math.max(nomeT * 0.62, 3.2)),
    preco: precoT,
    centavos: precoT * 0.4,
    advertencia: comAdvertencia ? Math.ceil(maior * 0.36 * 10) / 10 : 0,
    maior,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
export function dataBr(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
export const textoValidade = (validade: string) => (dataBr(validade) ? `Oferta válida até ${dataBr(validade)} ou enquanto durarem os estoques.` : "");
export const hojeIsoLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
