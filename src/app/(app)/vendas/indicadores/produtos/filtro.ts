// Filtro das listas de produtos do Click, lido da URL (a tela e a planilha usam o mesmo).
import { ehAbaProdutos, ORDENS_PRODUTOS, type FiltroProdutos } from "@/lib/data/click-produtos";
import { ehMes } from "@/lib/validacao/datas";

export const DIAS_PARADO = [90, 180, 365] as const;

const mesAnterior = (mes: string) => {
  const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 2;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
};
/** Os meses com venda por produto (o robô guarda o atual e o anterior). */
export const mesesProdutos = (hoje: string) => {
  const atual = `${hoje.slice(0, 7)}-01`;
  return [atual, mesAnterior(atual)];
};

export function lerFiltroProdutos(get: (k: string) => string, hoje: string, filialFixa: number | null): FiltroProdutos {
  const abaPedida = get("aba");
  const aba = ehAbaProdutos(abaPedida) ? abaPedida : "falta";
  const ordem = ORDENS_PRODUTOS[aba].some((o) => o.chave === get("ordem")) ? get("ordem") : ORDENS_PRODUTOS[aba][0].chave;
  const meses = mesesProdutos(hoje);
  const mesPedido = ehMes(get("mes")) ? `${get("mes")}-01` : "";
  const dias = Number(get("dias"));
  const tipo = get("tipo");
  const loja = /^\d{1,3}$/.test(get("loja")) ? Number(get("loja")) : null;
  return {
    aba,
    filial: filialFixa ?? loja,
    busca: get("busca").slice(0, 60),
    ordem,
    mes: meses.includes(mesPedido) ? mesPedido : meses[0],
    diasParado: (DIAS_PARADO as readonly number[]).includes(dias) ? dias : 180,
    tipoMargem: tipo === "negativa" || tipo === "suspeito" ? tipo : "todos",
  };
}

/** Os parâmetros da URL de um filtro (para links, paginação e planilha). */
export function paramsDoFiltro(f: FiltroProdutos, extra: Record<string, string> = {}): Record<string, string> {
  const p: Record<string, string> = { aba: f.aba, ordem: f.ordem };
  if (f.filial !== null) p.loja = String(f.filial);
  if (f.busca) p.busca = f.busca;
  if (f.aba === "parados") p.dias = String(f.diasParado);
  if (f.aba === "margem" || f.aba === "vendidos") p.mes = f.mes.slice(0, 7);
  if (f.aba === "margem" && f.tipoMargem !== "todos") p.tipo = f.tipoMargem;
  return { ...p, ...extra };
}
