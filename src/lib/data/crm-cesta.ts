// Cesta do CRM (Bunker): o que vai junto com um produto/categoria e o que o cliente compra quando volta. As contas são
// feitas no banco (crm_cesta_analise, migração 0207) com a regra de leitura das tabelas da cesta (gerente: só a filial).
import { createClient } from "@/lib/supabase/server";

export const TIPOS_ALVO = { nome: "Produto (pelo nome)", subcategoria: "Subcategoria", categoria: "Categoria", laboratorio: "Laboratório / marca" } as const;
export type TipoAlvo = keyof typeof TIPOS_ALVO;
export type PorCesta = "produto" | "categoria";

export type OpcoesCesta = { de: string | null; ate: string | null; categorias: string[]; subcategorias: string[]; laboratorios: string[] };

export type LinhaCesta = {
  k: string;
  nome: string | null;
  categoria: string | null;
  /** vendas (mesma compra) ou clientes (na volta) */
  n: number;
  /** % das compras/clientes com o alvo */
  pct: number;
  /** % em todas as compras/todos os clientes */
  base_pct: number;
  /** quantas vezes mais que o normal (pct ÷ base_pct) */
  ligacao: number | null;
};

export type ResumoCesta = {
  vendas: number;
  vendas_alvo: number;
  produtos_alvo: number;
  ticket_alvo: number | null;
  ticket_geral: number | null;
  itens_alvo: number | null;
  itens_geral: number | null;
  clientes_alvo: number;
  voltaram: number;
  clientes_todos: number;
  voltaram_todos: number;
  dias_mediana: number | null;
  /** dias entre a 1ª compra com o alvo e o último dia com dados (quanto tempo de volta deu para ver) */
  dias_volta_max: number | null;
};

export type AnaliseCesta = {
  resumo: ResumoCesta;
  alvo: { cod: number; nome: string | null; categoria: string | null; vendas: number }[];
  junto: LinhaCesta[];
  depois: LinhaCesta[];
};

export async function opcoesCesta(): Promise<OpcoesCesta> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("crm_cesta_opcoes");
  if (error) throw new Error(`Não consegui ler as opções da cesta: ${error.message}`);
  const o = (data ?? {}) as Partial<OpcoesCesta>;
  return { de: o.de ?? null, ate: o.ate ?? null, categorias: o.categorias ?? [], subcategorias: o.subcategorias ?? [], laboratorios: o.laboratorios ?? [] };
}

export async function analisarCesta(p: { de: string; ate: string; tipo: TipoAlvo; alvo: string; filial: string | null; por: PorCesta; janela: number }): Promise<{ ok: true; dados: AnaliseCesta } | { ok: false; erro: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("crm_cesta_analise", {
    p_de: p.de,
    p_ate: p.ate,
    p_tipo: p.tipo,
    p_alvo: p.alvo,
    p_filial: p.filial,
    p_por: p.por,
    p_janela: p.janela,
  });
  if (error) return { ok: false, erro: error.message.includes("statement timeout") ? "A conta demorou demais: diminua o período ou escolha uma filial." : error.message };
  return { ok: true, dados: data as unknown as AnaliseCesta };
}
