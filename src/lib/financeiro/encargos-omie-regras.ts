// Regras puras dos juros, multas e descontos do Omie (sem banco e sem rede): divisão dos centavos por filial e montagem
// das linhas a partir das baixas. Separadas de encargos-omie.ts para poderem ser testadas sozinhas.
import type { BaixaPagarOmie, EmpresaOmie } from "@/lib/conciliacao/omie-api";
import type { Database } from "@/lib/supabase/types";

export type TipoEncargo = "juros" | "multa" | "desconto";
export const TIPOS_ENCARGO: TipoEncargo[] = ["juros", "multa", "desconto"];
/** Categoria do Caixa contábil de cada tipo (já existem; não são criadas aqui). */
export const CATEGORIA_ENCARGO: Record<TipoEncargo, { tipo: "pagar" | "receber"; grupo: string; nome: string; rotulo: string }> = {
  juros: { tipo: "pagar", grupo: "Despesas Financeiras", nome: "Juros de Mora", rotulo: "Juros" },
  multa: { tipo: "pagar", grupo: "Despesas Financeiras", nome: "Multas de Mora", rotulo: "Multa" },
  desconto: { tipo: "receber", grupo: "Receitas Financeiras", nome: "Descontos Obtidos", rotulo: "Desconto" },
};

type LinhaEncargo = Database["public"]["Tables"]["fin_encargos_omie"]["Insert"];
export type Departamentos = { cCodDepartamento?: string; nDistrPercentual?: number }[];

/** Divide um valor em centavos pelo maior resto: as partes somam sempre o valor e nenhuma fica negativa ou zerada. */
export function repartirCentavos(valor: number, pesos: { k: string; p: number }[]): { k: string; valor: number }[] {
  const centavos = Math.round(valor * 100);
  const lista = pesos.filter((x) => x.p > 0);
  const soma = lista.reduce((s, x) => s + x.p, 0);
  if (!lista.length || soma <= 0) return centavos > 0 ? [{ k: "", valor: centavos / 100 }] : [];
  const partes = lista.map((x, i) => {
    const exato = (centavos * x.p) / soma;
    const c = Math.floor(exato + 1e-9);
    return { i, k: x.k, c, resto: exato - c };
  });
  let falta = centavos - partes.reduce((s, x) => s + x.c, 0);
  for (const x of [...partes].sort((a, b) => b.resto - a.resto || a.i - b.i)) {
    if (falta <= 0) break;
    x.c += 1;
    falta -= 1;
  }
  return partes.filter((x) => x.c > 0).map((x) => ({ k: x.k, valor: x.c / 100 }));
}

const centavos = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;
export const idBaixa = (b: BaixaPagarOmie) => `${b.detalhes?.nCodBaixa ?? ""}|${b.detalhes?.nCodTitulo ?? ""}|${b.detalhes?.nCodMovCC ?? ""}`;
export const valoresDa = (b: BaixaPagarOmie) =>
  ([
    ["juros", centavos(b.detalhes?.nJuros)],
    ["multa", centavos(b.detalhes?.nMulta)],
    ["desconto", centavos(b.detalhes?.nDesconto)],
  ] as [TipoEncargo, number][]).filter(([, v]) => v > 0);

export type Cadastros = { departamentos: Map<string, string>; filial: (nome: string) => string | null; codigoFilial: Map<string, string> };

/** Transforma as baixas de um dia em linhas: uma por baixa, tipo e filial. */
export function montarEncargos(emp: EmpresaOmie, dia: string, baixas: BaixaPagarOmie[], depsDoTitulo: Map<string, Departamentos>, cad: Cadastros): LinhaEncargo[] {
  const out: LinhaEncargo[] = [];
  for (const b of baixas) {
    const d = b.detalhes ?? {};
    const valores = valoresDa(b);
    if (!valores.length) continue;
    const daBaixa = b.departamentos ?? [];
    const doTitulo = depsDoTitulo.get(String(d.nCodTitulo ?? "")) ?? [];
    const deps = daBaixa.length ? daBaixa : doTitulo;
    const divisao = daBaixa.length ? "baixa" : doTitulo.length ? "título" : "sem departamento";
    const pesos = deps.map((x) => ({ k: String(x.cCodDepartamento ?? ""), p: Math.max(0, Number(x.nDistrPercentual ?? 0)) }));
    const titulo = d.cNumTitulo ?? String(d.nCodTitulo ?? "");
    for (const [tipo, valor] of valores) {
      // partes que caem na mesma filial viram uma só
      const porFilial = new Map<string, { depCod: string; depNome: string | null; branchId: string | null; valor: number }>();
      for (const p of repartirCentavos(valor, pesos)) {
        const depNome = p.k ? (cad.departamentos.get(p.k) ?? null) : null;
        const branchId = depNome ? cad.filial(depNome) : null;
        const chave = branchId ?? `dep:${p.k}`;
        const x = porFilial.get(chave) ?? { depCod: p.k, depNome, branchId, valor: 0 };
        x.valor = Math.round((x.valor + p.valor) * 100) / 100;
        porFilial.set(chave, x);
      }
      const varias = porFilial.size > 1;
      for (const x of porFilial.values()) {
        const sufixo = varias ? ` · ${(x.branchId ? cad.codigoFilial.get(x.branchId) : null) ?? x.depNome ?? x.depCod}` : "";
        out.push({
          empresa: emp,
          data: dia,
          tipo,
          titulo,
          cod_titulo: String(d.nCodTitulo ?? ""),
          cod_baixa: String(d.nCodBaixa ?? ""),
          cod_movcc: String(d.nCodMovCC ?? ""),
          categoria_titulo: String(d.cCodCateg ?? ""),
          valor_pago: centavos(b.resumo?.nValPago),
          departamento_codigo: x.depCod,
          departamento_nome: x.depNome,
          branch_id: x.branchId,
          divisao,
          valor: x.valor,
          descricao: `${CATEGORIA_ENCARGO[tipo].rotulo} Omie ${emp.toUpperCase()} · título ${titulo} · baixa ${d.nCodBaixa ?? ""}${sufixo}`,
        });
      }
    }
  }
  return out;
}
