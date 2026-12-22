// Peças dos testes da conciliação DDA x Trier: boletos e títulos inventados, e um banco falso que responde como o de verdade às
// perguntas que a conciliação faz (as funções SQL verdadeiras são conferidas em testes/banco/dda-*.test.ts).
import type { ArquivoDDA, Desconto, ResultadoTrier, TituloDDA, TituloTrier } from "@/lib/conciliacao/motor";
import { supabaseFalso, type Linha, type Opcoes } from "../apoio/supabase-falso";

export const EU = "00000000-0000-4000-8000-000000000001";
export const ARQ_DDA = "00000000-0000-4000-8000-0000000000d1";
export const ARQ_TRIER = "00000000-0000-4000-8000-0000000000e1";
export const FAIXA = { ddaIds: [ARQ_DDA], trierIds: [ARQ_TRIER], filMin: 301, filMax: 504 };

const dia = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
/** CNPJ da filial pagadora no teste: 301 → …/0301-00 (não é matriz, então o boleto é daquela filial). */
export const cnpjDaFilial = (fil: number) => `77000000${String(fil).padStart(4, "0")}00`;

export type BoletoTeste = { n: number; banco?: string; cnpj?: string; nome?: string; valor?: number; venc?: string; fil?: number | null; desconto?: Desconto | null };
/** Código de barras inventado: banco + número repetido até 44 dígitos. Boletos com `n` diferente têm códigos diferentes. */
export const barraDe = (n: number, banco = "341") => banco + String(n).padStart(41, "0");

export function boleto({ n, banco = "341", cnpj = "10000001000101", nome = "FORNECEDOR UM LTDA", valor = 100, venc = "2026-12-28", fil = 301, desconto = null }: BoletoTeste): TituloDDA {
  return {
    arquivo: "banco.ret", geracao: dia("2026-12-22"), mov: "01", barra: barraDe(n, banco), doc: cnpj.padStart(15, "0"), raiz: cnpj.slice(0, 8), tipo: "2", nome, venc: dia(venc), valor,
    numdoc: `NF${n}`, desconto, emis: dia("2026-12-10"), pagador: fil == null ? "77000000000100" : cnpjDaFilial(fil),
  };
}
export type TituloTeste = { doc: string; fil?: number; forn?: string; valor?: number; venc?: string; emis?: string };
export const titulo = ({ doc, fil = 301, forn = "FORNECEDOR UM", valor = 100, venc = "2026-12-28", emis = "2026-12-10" }: TituloTeste): TituloTrier => ({
  doc, fil, fcod: forn, forn, curto: forn, emis: dia(emis), venc: dia(venc), valor, pagar: valor,
});

/** O fornecedor do Trier que o motor já conhece: com ele, boleto e título de mesmo valor e vencimento são "Bateu exato". */
export const CONHECIDO = { id: "a1", fornecedor: "FORNECEDOR UM", raiz: "10000001", taxas: [], bloqueado: false, confirmado: true, vezes: 9 };

/**
 * O que os arquivos "contêm": o teste troca entre uma rodada e outra. `planilha`: o arquivo do banco é a planilha do portal, que mostra
 * tudo o que está em aberto (é o que faz título sem boleto virar "Só no Trier"; com um .RET só, ele fica fora do período coberto).
 */
export const conteudo: { boletos: TituloDDA[]; titulos: TituloTrier[]; planilha?: boolean } = { boletos: [], titulos: [] };
export const leitoresFalsos = {
  lerDDA: (nome: string): ArquivoDDA => {
    const geracao = conteudo.planilha ? null : dia("2026-12-22");
    return { arquivo: nome, empresaCnpj: "77000000000100", empresaNome: "EMPRESA TESTE", geracao, planilha: !!conteudo.planilha, titulos: conteudo.boletos.map((t) => ({ ...t, geracao })), lotes: [] };
  },
  lerTrier: async (): Promise<ResultadoTrier> => ({ titulos: conteudo.titulos.map((t) => ({ ...t })), totalGeral: null, ignoradas: [] }),
  detectarTipo: () => "dda_ret" as const,
  filialDaPlanilha: () => null,
};

const so = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const codigo = (chave: unknown) => String(chave).split("|")[0];

/** A leitura mais nova de cada boleto (conc_boletos_da_raiz), a partir dos itens que o teste gravou. */
export function boletosDaRaiz(tabelas: Record<string, Linha[]>, raizes: string[]) {
  const atual = new Map<string, Linha>();
  for (const i of tabelas.conc_itens ?? []) if (i.barra && so(i.cnpj).length === 14) atual.set(String(i.chave), i);
  return [...atual.values()].filter((i) => raizes.includes(so(i.cnpj).slice(0, 8))).map((i) => {
    const dados = (i.dados ?? {}) as { anomalias?: string[]; fora_padrao?: boolean };
    return { raiz: so(i.cnpj).slice(0, 8), cnpj: so(i.cnpj), banco: String(i.barra).slice(0, 3), chave: String(i.chave), valor: Number(i.valor), fora: !!dados.fora_padrao, avisos: JSON.stringify(dados.anomalias ?? []) };
  });
}

/** As funções do banco que a conciliação chama, com as mesmas regras das verdadeiras. */
export function funcoesDoBanco(tabelas: Record<string, Linha[]>): NonNullable<Opcoes["rpc"]> {
  const porRaiz = (p: Linha) => {
    const out = new Map<string, ReturnType<typeof boletosDaRaiz>>();
    for (const b of boletosDaRaiz(tabelas, p.p_raizes as string[])) out.set(b.raiz, [...(out.get(b.raiz) ?? []), b]);
    return out;
  };
  const valores = (l: ReturnType<typeof boletosDaRaiz>) => l.filter((b) => !b.fora).map((b) => [b.chave, b.valor]);
  return {
    conc_fornecedor_historico: (p) =>
      [...porRaiz(p)].map(([raiz, l]) => ({ raiz, n: l.length, cnpjs: [...new Set(l.map((b) => b.cnpj))], bancos: [...new Set(l.map((b) => b.banco))], valores: valores(l) })),
    conc_fornecedor_habitos: (p) => {
      const decisoes = (tabelas.conc_avisos_liberados ?? []).filter((d) => (p.p_raizes as string[]).includes(String(d.raiz)));
      const linhas = porRaiz(p);
      for (const d of decisoes) if (!linhas.has(String(d.raiz))) linhas.set(String(d.raiz), []);
      return [...linhas].map(([raiz, l]) => {
        const vistos = new Map<string, [string, string, string, string]>();
        for (const b of l)
          for (const [tipo, valor, trecho] of [["banco", b.banco, "banco diferente do habitual"], ["cnpj", b.cnpj, "CNPJ do beneficiário novo"], ["fornecedor", raiz, "Fornecedor novo"]]) {
            if (b.avisos.includes(trecho)) continue;
            const v = vistos.get(`${tipo}|${valor}`);
            const c = codigo(b.chave);
            vistos.set(`${tipo}|${valor}`, [tipo, valor, v && v[2] < c ? v[2] : c, v && v[3] > c ? v[3] : c]);
          }
        const minhas = decisoes.filter((d) => d.raiz === raiz);
        const liberados = minhas.filter((d) => !d.desfeito_em).map((d) => [d.tipo, d.valor, null, null]);
        return { raiz, valores: valores(l), habitos: [...[...vistos.values()].filter(([t, v]) => !minhas.some((d) => d.tipo === t && d.valor === v)), ...liberados] };
      });
    },
    conc_pendencias_dos_codigos: (p) => (tabelas.conc_pendencias ?? []).filter((l) => (p.p_codigos as string[]).includes(codigo(l.chave))),
    conc_regras_registrar_uso: () => null,
    conc_reservar_envio: (p) => p.p_ids,
    conc_liberar_envio: () => null,
  };
}

/** Banco falso com os dois arquivos da rodada. `semFuncao`: funções que ainda não existem (migração não aplicada). */
export function bancoDda({ tabelas = {}, semFuncao = [], semTabela = [], rpc = {}, ...o }: Opcoes & { semFuncao?: string[]; semTabela?: string[] } = {}) {
  const arquivo = (id: string, tipo: string, nome: string) => ({ id, tipo, nome, storage_path: `arquivos/${id}`, enviado_em: "2026-12-22T09:00:00Z", arquivado_em: null, filial: null });
  Object.assign(tabelas, { conc_arquivos: [arquivo(ARQ_DDA, "dda_ret", "banco.ret"), arquivo(ARQ_TRIER, "trier", "trier.xlsx"), ...(tabelas.conc_arquivos ?? [])] });
  const falso = supabaseFalso({
    ...o,
    tabelas,
    unicos: { conc_pendencias: [["chave"]], conc_enviados_omie: [["chave"]], ...o.unicos },
    arquivos: { [`conciliacao/arquivos/${ARQ_DDA}`]: new Blob(["x"]), [`conciliacao/arquivos/${ARQ_TRIER}`]: new Blob(["x"]), ...o.arquivos },
    rpc: { ...funcoesDoBanco(tabelas), ...rpc },
  });
  const chamadas: { nome: string; args: Linha }[] = [];
  const naoExiste = (code: string, message: string) => {
    const r = { data: null, count: null, error: { code, message } };
    const p: unknown = new Proxy({}, { get: (_, k) => (k === "then" ? (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok) : () => p) });
    return p;
  };
  return {
    ...falso,
    tabelas,
    chamadas,
    auth: { getClaims: async () => ({ data: { claims: { sub: EU, email: "pessoa@teste.local" } } }), signOut: async () => ({ error: null }) },
    from: (t: string) => (semTabela.includes(t) ? naoExiste("PGRST205", `Could not find the table 'public.${t}' in the schema cache`) : falso.from(t)) as ReturnType<typeof falso.from>,
    rpc: (nome: string, args: Linha = {}) => {
      chamadas.push({ nome, args });
      return semFuncao.includes(nome) ? naoExiste("PGRST202", `Could not find the function public.${nome} in the schema cache`) : falso.rpc(nome, args);
    },
  };
}

export const formulario = (campos: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) for (const x of [v].flat()) fd.append(k, x);
  return fd;
};
