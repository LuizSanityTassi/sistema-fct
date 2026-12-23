// Boletos fora do padrão: compara cada boleto com o que já se viu do mesmo fornecedor. Só regras, sem banco: vale para a
// conciliação da FCT e para a da GI. Avisa valor muito ou EXTREMAMENTE acima do normal, banco ou CNPJ diferente do habitual,
// fornecedor novo, fornecedor do Trier que costuma usar outro CNPJ e boleto mais de 10% diferente do título.
import type { Json } from "@/lib/supabase/types";
import { Motor } from "./motor";

/** Avisos que somem só quando alguém confere e libera: banco, CNPJ e fornecedor que ainda não são conhecidos. */
export type TipoAviso = "banco" | "cnpj" | "fornecedor";
/** O que identifica cada um no texto. A função conc_fornecedor_habitos (migração 0350) procura os mesmos trechos. */
const TRECHO: Record<TipoAviso, string> = { banco: "banco diferente do habitual", cnpj: "CNPJ do beneficiário novo", fornecedor: "Fornecedor novo" };
export const TIPOS_AVISO = Object.keys(TRECHO) as TipoAviso[];
export const tipoDoAviso = (aviso: string): TipoAviso | null => TIPOS_AVISO.find((t) => aviso.includes(TRECHO[t])) ?? null;

/** Anomalia que bloqueia o envio ao Omie (as outras só avisam). */
export const anomaliaGrave = (a: string) => /EXTREMAMENTE|banco diferente/.test(a);

const so = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");
export const raizDe = (cnpj: string) => so(cnpj).padStart(14, "0").slice(0, 8);
/** O boleto sem a filial: a mesma conta muda de chave quando a filial muda. */
const codigoDe = (chave: string) => chave.split("|")[0];

export type DadosDoAviso = { raiz: string; banco: string; cnpj: string };
/** O que cada tipo de aviso compara neste boleto. null = sem código de barras ou sem CNPJ completo. */
export function dadosDoAviso(b: { barra?: string | null; cnpj?: string | null }): DadosDoAviso | null {
  const cnpj = so(b.cnpj);
  return b.barra && cnpj.length === 14 ? { raiz: raizDe(cnpj), banco: b.barra.slice(0, 3), cnpj } : null;
}
export const valorDoAviso = (tipo: TipoAviso, d: DadosDoAviso) => (tipo === "fornecedor" ? d.raiz : d[tipo]);
export const chaveDoAviso = (tipo: TipoAviso, d: DadosDoAviso) => `${d.raiz}|${tipo}|${valorDoAviso(tipo, d)}`;

/**
 * Um banco, CNPJ ou fornecedor já conhecido e o menor e o maior código dos boletos que o mostraram: com os dois dá para saber se
 * só este boleto o conhece. Sem códigos (null) é o que alguém liberou, e vale sempre.
 */
export type Habito = [tipo: TipoAviso, valor: string, de: string | null, ate: string | null];
export type HistoricoFornecedor = { valores: [chave: string, valor: number][]; habitos: Habito[] };

export type ResumoAnomalia = { chave: string; beneficiario: string | null; filial: number | null; valor: number; vencimento: string | null; avisos: string[]; barra?: string | null; cnpj?: string | null };
type Aprendido = { fornecedor: string; raiz: string; bloqueado: boolean; confirmado: boolean; vezes: number };
type Linha = {
  chave: string;
  barra?: string | null;
  cnpj?: string | null;
  beneficiario?: string | null;
  fornecedor?: string | null;
  filial?: number | null;
  valor: number;
  valor_trier?: number | null;
  vencimento?: string | null;
  categoria: string;
  dados?: Json;
};

const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Raízes de CNPJ dos boletos que dá para comparar. */
export const raizesDosBoletos = (linhas: Linha[]) => [...new Set(linhas.flatMap((l) => dadosDoAviso(l)?.raiz ?? []))];

/**
 * Marca em `dados` os avisos de cada boleto e devolve o resumo da conciliação. O próprio boleto nunca conta a favor de si mesmo:
 * ele já está no histórico desde a primeira vez que apareceu.
 */
export function analisarBoletos(linhas: Linha[], historico: Map<string, HistoricoFornecedor>, dePara: { dda: string }[], aprendido: Aprendido[]) {
  const temHistorico = historico.size > 0;
  const apPorForn = new Map<string, Set<string>>();
  for (const x of aprendido) {
    if (x.bloqueado || !(x.confirmado || x.vezes >= 5)) continue;
    const k = Motor.norm(x.fornecedor);
    if (!apPorForn.has(k)) apPorForn.set(k, new Set());
    apPorForn.get(k)!.add(x.raiz.trim());
  }
  const lista: ResumoAnomalia[] = [];
  for (const l of linhas) {
    const este = dadosDoAviso(l);
    if (!este) continue;
    const av: string[] = [];
    const h = historico.get(este.raiz);
    const proprio = codigoDe(l.chave);
    const conhecidos = (tipo: TipoAviso) => [...new Set((h?.habitos ?? []).filter(([t, , de, ate]) => t === tipo && !(de === proprio && ate === proprio)).map(([, v]) => v))];
    const valor = Number(l.valor);
    const vals = (h?.valores ?? []).filter(([k]) => codigoDe(k) !== proprio).map(([, v]) => v).sort((a, b) => a - b);
    if (temHistorico && !conhecidos("fornecedor").length) av.push(`${TRECHO.fornecedor}: este CNPJ ainda não tem outro boleto conhecido. Confira antes de pagar`);
    let foraPadrao = false;
    // só avisa com histórico suficiente e diferença grande (evita alarme falso em fornecedor que varia muito)
    if (vals.length >= 15) {
      const med = vals[Math.floor(vals.length / 2)];
      const p90 = vals[Math.floor(0.9 * (vals.length - 1))];
      const mx = vals[vals.length - 1];
      if (valor >= 2000 && valor > Math.max(4 * p90, 8 * med, 1.5 * mx)) {
        foraPadrao = true;
        av.push(`${valor > 10 * p90 ? "Valor EXTREMAMENTE acima" : "Valor muito acima"} do histórico deste fornecedor (normal até ${moeda(p90)}, maior já visto ${moeda(mx)})`);
      }
    }
    const bancos = conhecidos("banco");
    if (vals.length >= 5 && bancos.length && !bancos.includes(este.banco)) av.push(`Boleto emitido por ${TRECHO.banco} (antes: ${bancos.sort().join(", ")}; agora: ${este.banco})`);
    const cnpjs = conhecidos("cnpj");
    if (vals.length >= 5 && cnpjs.length && !cnpjs.includes(este.cnpj)) av.push(`${TRECHO.cnpj} para este fornecedor (${l.cnpj})`);
    if (l.fornecedor) {
      const viaDePara = dePara.some((e) => e.dda && Motor.norm(l.beneficiario ?? "").startsWith(Motor.norm(e.dda)));
      const rs = apPorForn.get(Motor.norm(l.fornecedor));
      if (!viaDePara && rs && rs.size && !rs.has(este.raiz)) av.push(`O fornecedor do Trier “${l.fornecedor}” costuma usar outro CNPJ`);
      const vt = l.valor_trier == null ? null : Number(l.valor_trier);
      if ((l.categoria === "VALOR" || l.categoria === "DOCUMENTO") && vt && Math.abs(valor - vt) / Math.abs(vt) > 0.1) av.push(`Boleto ${Math.round((100 * (valor - vt)) / vt)}% diferente do título do Trier`);
    }
    if (av.length) {
      l.dados = { ...((l.dados ?? {}) as Record<string, Json>), anomalias: av, fora_padrao: foraPadrao };
      lista.push({ chave: l.chave, beneficiario: l.beneficiario ?? null, filial: l.filial ?? null, valor, vencimento: l.vencimento ?? null, avisos: av, barra: l.barra ?? null, cnpj: l.cnpj ?? null });
    }
  }
  lista.sort((a, b) => Number(b.avisos.some(anomaliaGrave)) - Number(a.avisos.some(anomaliaGrave)) || b.valor - a.valor);
  return { qtd: lista.length, graves: lista.filter((x) => x.avisos.some(anomaliaGrave)).length, lista: lista.slice(0, 60) };
}

/** Histórico das funções antigas (sem os códigos): tudo o que já apareceu conta como conhecido. */
export const historicoAntigo = (h: { raiz: string; cnpjs: string[] | null; bancos: string[] | null; valores: Json }): HistoricoFornecedor => ({
  valores: lerValores(h.valores),
  habitos: [...(h.bancos ?? []).map((b): Habito => ["banco", b, null, null]), ...(h.cnpjs ?? []).map((c): Habito => ["cnpj", c, null, null]), ["fornecedor", h.raiz, null, null]],
});
export const lerValores = (v: Json): [string, number][] => ((v as [string, number][] | null) ?? []).map(([k, x]) => [k, Number(x)]);

/** Quem conferiu e liberou um banco, CNPJ ou fornecedor. */
export type Liberacao = { id: string; raiz: string; tipo: TipoAviso; valor: string; observacao: string | null; liberado_em: string; quem: string | null };
/** O que as pessoas decidiram sobre cada aviso, por `chaveDoAviso`: o que vale como conhecido e o que alguém liberou e depois desfez. */
export type DecisoesDeAviso = { liberados: Map<string, Liberacao>; desfeitos: Set<string> };
export const SEM_DECISOES: DecisoesDeAviso = { liberados: new Map(), desfeitos: new Set() };

export type AvisoDoBoleto = { texto: string; tipo: TipoAviso | null; liberacao: Liberacao | null };
const DESFEITO: Record<TipoAviso, string> = {
  banco: `Boleto emitido por ${TRECHO.banco} (a liberação deste banco foi desfeita)`,
  cnpj: `${TRECHO.cnpj} para este fornecedor (a liberação dele foi desfeita)`,
  fornecedor: `${TRECHO.fornecedor}: a liberação dele foi desfeita`,
};

/**
 * Os avisos gravados na conciliação com o que se decidiu depois dela: o que já foi liberado vem com quem liberou, e liberação
 * desfeita volta a avisar na hora, mesmo no boleto conciliado enquanto ela valia.
 */
export function avisosDoBoleto(gravados: unknown, boleto: { barra?: string | null; cnpj?: string | null }, decisoes: DecisoesDeAviso): AvisoDoBoleto[] {
  const d = dadosDoAviso(boleto);
  const out = (Array.isArray(gravados) ? (gravados as string[]) : []).map((texto): AvisoDoBoleto => {
    const tipo = tipoDoAviso(texto);
    return { texto, tipo, liberacao: (tipo && d && decisoes.liberados.get(chaveDoAviso(tipo, d))) || null };
  });
  if (d) for (const tipo of TIPOS_AVISO) if (decisoes.desfeitos.has(chaveDoAviso(tipo, d)) && !out.some((a) => a.tipo === tipo)) out.push({ texto: DESFEITO[tipo], tipo, liberacao: null });
  return out;
}
/** Só os que continuam valendo. */
export const avisosAbertos = (...p: Parameters<typeof avisosDoBoleto>) => avisosDoBoleto(...p).flatMap((a) => (a.liberacao ? [] : a.texto));
