// Fluxo de caixa mensal no formato da planilha do contador: por empresa, uma linha por item (Faturamento, Recebimento,
// A Pagar CMV…) e, para cada mês, quatro colunas: Provisão/Omie, Média dos meses, Realizado e Acertividade.
//  • vermelho (CMV, fixas, variáveis): a previsão é o a pagar do Omie;
//  • verde e amarelo: a previsão é digitada à mão (recebimento e cartão começam pela previsão diária, se houver);
//  • realizado = a parte contábil (Caixa contábil): todo o a receber em Recebimento e o a pagar em cada bloco;
//  • média de um mês = média dos meses de out/2026 até o mês anterior (o realizado; enquanto o mês não fecha, a previsão),
//    mais ou menos a acertividade do mês anterior (realizado contra previsão);
//  • acertividade = (realizado − previsão) ÷ previsão;
//  • qualquer célula aceita valor digitado no lugar do calculado.
import type { DiaFluxo } from "@/lib/data/fluxo-caixa";
import type { classificador } from "./classes";

export type Coluna = "provisao" | "media" | "realizado";
export const COLUNAS: Coluna[] = ["provisao", "media", "realizado"];

export type Cor = "azul" | "verde" | "vermelho" | "amarelo";
export type Natureza = "receita" | "despesa" | "info" | "calc";
export type LinhaDef = {
  chave: string;
  rotulo: string;
  cor: Cor;
  natureza: Natureza;
  /** bloco do relatório do Omie que alimenta a linha (só as vermelhas) */
  omie?: string;
  /** aceita valor digitado? (as calculadas — Saldo do Mês e Acumulado + CG — não) */
  editavel: boolean;
};

export const LINHAS: LinhaDef[] = [
  { chave: "acumulado", rotulo: "Acumulado", cor: "azul", natureza: "calc", editavel: true },
  { chave: "saldo", rotulo: "Saldo do Mês", cor: "verde", natureza: "calc", editavel: false },
  { chave: "faturamento", rotulo: "Faturamento", cor: "verde", natureza: "info", editavel: true },
  { chave: "recebimento", rotulo: "Recebimento", cor: "verde", natureza: "receita", editavel: true },
  { chave: "credito", rotulo: "A Receber Crédito", cor: "verde", natureza: "receita", editavel: true },
  { chave: "rec_variaveis", rotulo: "Receitas Variáveis Média", cor: "verde", natureza: "receita", editavel: true },
  { chave: "outros_rec", rotulo: "Outros Recebimentos", cor: "verde", natureza: "receita", editavel: true },
  { chave: "cmv", rotulo: "A Pagar CMV", cor: "vermelho", natureza: "despesa", omie: "CUSTO DA MERCADORIA", editavel: true },
  { chave: "fixas", rotulo: "Despesas Fixas", cor: "vermelho", natureza: "despesa", omie: "DESPESAS FIXAS", editavel: true },
  { chave: "variaveis", rotulo: "Despesas Variáveis", cor: "vermelho", natureza: "despesa", omie: "DESPESAS VARIÁVEIS", editavel: true },
  { chave: "financeiras", rotulo: "Despesas Financeiras", cor: "amarelo", natureza: "despesa", editavel: true },
  { chave: "outras", rotulo: "Outras Despesas", cor: "amarelo", natureza: "despesa", editavel: true },
  { chave: "emprestimos", rotulo: "Pagamento de empréstimos", cor: "amarelo", natureza: "despesa", editavel: true },
  { chave: "investimento", rotulo: "Investimento", cor: "amarelo", natureza: "despesa", editavel: true },
  { chave: "cg", rotulo: "Conta Garantida", cor: "vermelho", natureza: "info", editavel: true },
  { chave: "acum_cg", rotulo: "Acumulado + CG", cor: "azul", natureza: "calc", editavel: false },
];
/** Linhas que o banco aceita guardar (as editáveis). */
export const LINHAS_EDITAVEIS = LINHAS.filter((l) => l.editavel).map((l) => l.chave);

type Mes12 = (number | null)[];
/** O que o sistema já sabe sozinho, por linha e mês (índice 0 = janeiro). */
export type AutoLinha = { provisao: Mes12; realizado: Mes12 };
export type AutoEmpresa = Record<string, AutoLinha>;

export type Celula = {
  /** valor mostrado (digitado ou calculado) */
  valor: number | null;
  /** o que está gravado à mão (null = automático) */
  manual: number | null;
  /** o calculado, sem o valor digitado */
  auto: number | null;
  editavel: boolean;
};
export type LinhaPronta = { def: LinhaDef; meses: { provisao: Celula; media: Celula; realizado: Celula; acertividade: number | null }[] };
export type Secao = { empresa: string; editavel: boolean; linhas: LinhaPronta[] };

const vazio = (): Mes12 => Array(12).fill(null);
const soma = (xs: (number | null)[]) => (xs.every((x) => x == null) ? null : xs.reduce<number>((t, x) => t + (x ?? 0), 0));
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Bloco do relatório → linha do quadro (o realizado da contábil entra em todas; a previsão do Omie só nas vermelhas). */
const BLOCO_LINHA: Record<string, string> = {
  "CUSTO DA MERCADORIA": "cmv",
  "DESPESAS FIXAS": "fixas",
  "DESPESAS VARIÁVEIS": "variaveis",
  "DESPESAS FINANCEIRAS": "financeiras",
  "OUTRAS DESPESAS": "outras",
  "PAGAMENTO DE EMPRÉSTIMOS": "emprestimos",
  INVESTIMENTO: "investimento",
};
/** Primeiro mês com a parte contábil no sistema (a média começa aqui): out/2026. */
export const ANO_INICIO_MEDIA = 2026;
const MES_INICIO_MEDIA = 9;

/** Provisão (a pagar do Omie por data) e realizado (a parte contábil por competência) do ano, por linha. */
export function autoDoAno(
  ano: string,
  fluxo: Map<string, DiaFluxo>,
  realizado: { tipo: "pagar" | "receber"; competencia: string; grupo: string; categoria: string; valor: number }[],
  classifica: ReturnType<typeof classificador>,
): AutoEmpresa {
  const auto: AutoEmpresa = Object.fromEntries(LINHAS.map((l) => [l.chave, { provisao: vazio(), realizado: vazio() }]));
  const add = (arr: Mes12, m: number, v: number) => {
    arr[m] = r2((arr[m] ?? 0) + v);
  };
  const linhaDoBloco = (grupo: string, categoria: string) => {
    const bloco = classifica(grupo, categoria).lugar.split("|")[0];
    return LINHAS.find((l) => l.omie === bloco)?.chave;
  };
  for (const [data, d] of fluxo) {
    if (!data.startsWith(ano)) continue;
    const m = Number(data.slice(5, 7)) - 1;
    if (d.receber != null) add(auto.recebimento.provisao, m, d.receber);
    if (d.cartao != null) add(auto.credito.provisao, m, d.cartao);
    for (const c of d.pagarCats) {
      const l = linhaDoBloco(c.grupo, c.categoria);
      if (l) add(auto[l].provisao, m, c.valor);
    }
  }
  for (const r of realizado) {
    if (!r.competencia.startsWith(ano)) continue;
    const m = Number(r.competencia.slice(5, 7)) - 1;
    if (r.tipo === "receber") {
      add(auto.recebimento.realizado, m, r.valor); // todo o a receber da contábil entra em Recebimento
      continue;
    }
    const l = BLOCO_LINHA[classifica(r.grupo, r.categoria).lugar.split("|")[0]];
    if (l) add(auto[l].realizado, m, r.valor);
  }
  // soma zero = nada lançado: fica em branco, não "0,00"
  for (const l of Object.values(auto)) for (const a of [l.provisao, l.realizado]) a.forEach((v, i) => (a[i] = v === 0 ? null : v));
  return auto;
}

/** Chave de um valor digitado: empresa|mês (0–11)|linha|coluna. */
export const chaveManual = (empresa: string, m: number, linha: string, coluna: string) => `${empresa}|${m}|${linha}|${coluna}`;

type Efetivo = Record<string, Record<Coluna, Mes12>>;

/** Acertividade: o quanto o realizado ficou acima (+) ou abaixo (−) da previsão. */
function acert(real: number | null, previsao: number | null) {
  return real == null || previsao == null || previsao === 0 ? null : (real - previsao) / Math.abs(previsao);
}

export type SerieLinha = { provisao: Mes12; realizado: Mes12 };
/** Previsão e realizado de cada linha de entrada do ano, já com o que foi digitado à mão por cima do calculado. */
export function efetivoDoAno(empresa: string, auto: AutoEmpresa, manual: Map<string, number>): Record<string, SerieLinha> {
  return Object.fromEntries(
    LINHAS.filter((l) => l.natureza !== "calc").map((l) => {
      const a = auto[l.chave] ?? { provisao: vazio(), realizado: vazio() };
      const man = (m: number, c: Coluna) => manual.get(chaveManual(empresa, m, l.chave, c)) ?? null;
      return [l.chave, { provisao: a.provisao.map((v, m) => man(m, "provisao") ?? v), realizado: a.realizado.map((v, m) => man(m, "realizado") ?? v) }];
    }),
  );
}

/** As três seções do quadro: VARELA, NAZÁRIO e o grupo inteiro (soma das duas). */
export function montarMensal(
  empresas: string[],
  auto: Record<string, AutoEmpresa>,
  manual: Map<string, number>,
  podeEditar: boolean,
  ano: string,
  /** por empresa e linha: previsão e realizado de out/2026 até dez do ano anterior (vazio em 2026) */
  historico: Record<string, Record<string, SerieLinha>> = {},
): Secao[] {
  const anoN = Number(ano);
  const efetivos: Record<string, Efetivo> = {};
  const secoes: Secao[] = [];

  for (const e of empresas) {
    const man = (l: string, m: number, c: Coluna) => manual.get(chaveManual(e, m, l, c)) ?? null;
    const ef: Efetivo = {};
    const autos: Record<string, Record<Coluna, Mes12>> = {};
    // linhas de entrada: provisão e realizado = digitado ?? automático; média = digitado ?? média desde out/2026 ajustada
    for (const l of LINHAS.filter((x) => x.natureza !== "calc")) {
      const a = auto[e]?.[l.chave] ?? { provisao: vazio(), realizado: vazio() };
      const prov = a.provisao.map((v, m) => man(l.chave, m, "provisao") ?? v);
      const real = a.realizado.map((v, m) => man(l.chave, m, "realizado") ?? v);
      // média do mês = média dos meses de out/2026 até o mês anterior (realizado; sem ele, a previsão) × (1 + acertividade do mês anterior)
      const hist = historico[e]?.[l.chave] ?? { provisao: [], realizado: [] };
      const P: Mes12 = anoN === ANO_INICIO_MEDIA ? prov.slice(MES_INICIO_MEDIA) : [...hist.provisao, ...prov];
      const R: Mes12 = anoN === ANO_INICIO_MEDIA ? real.slice(MES_INICIO_MEDIA) : [...hist.realizado, ...real];
      const desloc = anoN === ANO_INICIO_MEDIA ? -MES_INICIO_MEDIA : hist.provisao.length;
      const mediaAuto = real.map((_, m) => {
        const pos = m + desloc;
        if (anoN < ANO_INICIO_MEDIA || pos < 1) return null;
        const valores: number[] = [];
        for (let i = 0; i < pos; i++) {
          const v = R[i] ?? P[i];
          if (v != null) valores.push(v);
        }
        if (!valores.length) return null;
        const base = valores.reduce((t, x) => t + x, 0) / valores.length;
        return r2(base * (1 + (acert(R[pos - 1], P[pos - 1]) ?? 0)));
      });
      const media = mediaAuto.map((v, m) => man(l.chave, m, "media") ?? v);
      ef[l.chave] = { provisao: prov, media, realizado: real };
      autos[l.chave] = { provisao: a.provisao, media: mediaAuto, realizado: a.realizado };
    }
    // saldo = receitas − despesas, coluna a coluna
    const rec = LINHAS.filter((l) => l.natureza === "receita");
    const desp = LINHAS.filter((l) => l.natureza === "despesa");
    ef.saldo = { provisao: vazio(), media: vazio(), realizado: vazio() };
    autos.saldo = { provisao: vazio(), media: vazio(), realizado: vazio() };
    for (const c of COLUNAS) {
      for (let m = 0; m < 12; m++) {
        const r = soma(rec.map((l) => ef[l.chave][c][m]));
        const d = soma(desp.map((l) => ef[l.chave][c][m]));
        const v = r == null && d == null ? null : r2((r ?? 0) - (d ?? 0));
        ef.saldo[c][m] = v;
        autos.saldo[c][m] = v;
      }
    }
    // acumulado: soma do saldo mês a mês; valor digitado num mês vira o ponto de partida dos seguintes
    ef.acumulado = { provisao: vazio(), media: vazio(), realizado: vazio() };
    autos.acumulado = { provisao: vazio(), media: vazio(), realizado: vazio() };
    for (const c of COLUNAS) {
      let anterior: number | null = null;
      for (let m = 0; m < 12; m++) {
        const s = ef.saldo[c][m];
        const calc: number | null = s == null && anterior == null ? null : r2((anterior ?? 0) + (s ?? 0));
        autos.acumulado[c][m] = calc;
        const v: number | null = man("acumulado", m, c) ?? calc;
        ef.acumulado[c][m] = v;
        anterior = v;
      }
    }
    ef.acum_cg = { provisao: vazio(), media: vazio(), realizado: vazio() };
    autos.acum_cg = { provisao: vazio(), media: vazio(), realizado: vazio() };
    for (const c of COLUNAS) {
      for (let m = 0; m < 12; m++) {
        const a = ef.acumulado[c][m];
        const g = ef.cg[c][m];
        const v = a == null && g == null ? null : r2((a ?? 0) + (g ?? 0));
        ef.acum_cg[c][m] = v;
        autos.acum_cg[c][m] = v;
      }
    }
    efetivos[e] = ef;
    secoes.push({
      empresa: e,
      editavel: podeEditar,
      linhas: LINHAS.map((def) => ({
        def,
        meses: Array.from({ length: 12 }, (_, m) => {
          const cel = (c: Coluna): Celula => ({ valor: ef[def.chave][c][m], manual: def.editavel ? man(def.chave, m, c) : null, auto: autos[def.chave][c][m], editavel: podeEditar && def.editavel });
          return { provisao: cel("provisao"), media: cel("media"), realizado: cel("realizado"), acertividade: acert(ef[def.chave].realizado[m], ef[def.chave].provisao[m]) };
        }),
      })),
    });
  }

  // grupo inteiro: soma das empresas (só leitura)
  if (empresas.length > 1) {
    secoes.push({
      empresa: "GRUPO INTEIRO",
      editavel: false,
      linhas: LINHAS.map((def) => ({
        def,
        meses: Array.from({ length: 12 }, (_, m) => {
          const cel = (c: Coluna): Celula => {
            const v = soma(empresas.map((e) => efetivos[e][def.chave][c][m]));
            return { valor: v == null ? null : r2(v), manual: null, auto: null, editavel: false };
          };
          const real = cel("realizado");
          const prov = cel("provisao");
          return { provisao: prov, media: cel("media"), realizado: real, acertividade: acert(real.valor, prov.valor) };
        }),
      })),
    });
  }
  return secoes;
}
