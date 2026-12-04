"use server";

import { lerPlanilhaPrecos } from "@/lib/auditoria/precos-planilha";
import { getSessao } from "@/lib/auth/session";
import { buscarProdutoTrier } from "@/lib/conciliacao/trier-robo";
import { credenciaisTrierServico } from "@/lib/integracoes/segredos";
import { podeAcessar } from "@/lib/nav";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/types";

export type ProdutoAchado = {
  codigo: string;
  descricao: string;
  preco: number;
  ean: string | null;
  linha: string | null;
  fabricante: string | null;
  origem: "base" | "trier" | "planilha";
  precoLiquido?: number | null;
};
export type ResultadoBusca = { itens: ProdutoAchado[]; erro?: string; aviso?: string };

// o Trier ao vivo é consultado com o login do robô (Integrações): os mesmos papéis da auditoria de precificação
const PAPEIS_TRIER = new Set(["admin", "financeiro", "coordenador"]);

async function sessaoComAcesso() {
  const sessao = await getSessao();
  return podeAcessar(sessao.papel, "/cartazes", sessao.telasExtras, sessao.bloqueios) ? sessao : null;
}

/** Código reduzido, EAN ou parte do nome → produtos da base de preços; código que não está na base, no Trier. */
export async function buscarProdutoCartaz(termo: string): Promise<ResultadoBusca> {
  const sessao = await sessaoComAcesso();
  if (!sessao) return { itens: [], erro: "Sem acesso ao criador de cartazes." };
  const t = String(termo ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (t.length < 2) return { itens: [], erro: "Digite pelo menos 2 letras ou o código." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cartaz_buscar_precos", { p_termo: t });
  if (error) return { itens: [], erro: `Não consegui buscar na base de preços: ${error.message}` };
  const itens: ProdutoAchado[] = (data ?? []).map((p) => ({ codigo: p.codigo, descricao: p.descricao, preco: Number(p.preco), ean: p.ean, linha: p.linha, fabricante: p.fabricante, origem: "base" }));
  if (itens.length || !/^\d{1,14}$/.test(t)) return { itens };

  // código que não está na base: o Trier ao vivo (só para quem pode), anotado como na auditoria
  const admin = PAPEIS_TRIER.has(sessao.papel) ? createAdminClient() : null;
  if (!admin) return { itens, aviso: "Não está na base de preços. Digite o nome e o preço à mão." };
  const cred = await credenciaisTrierServico(admin);
  if (!cred.usuario || !cred.senha) return { itens, aviso: "Não está na base de preços (e o login do Trier não está em Integrações)." };
  const codigo = t.replace(/^0+(?=\d)/, "");
  const t0 = Date.now();
  const r = await buscarProdutoTrier(cred, codigo, 30_000);
  await admin.from("integracao_diagnosticos").insert({
    sistema: "trier",
    criado_por: sessao.id,
    resumo: { tema: "produto_trier", origem: "cartazes", codigo, ok: !!r.produto, motivo: r.motivo ?? null, preco: r.produto?.preco ?? null, ms: Date.now() - t0 },
    dados: r.diag as unknown as Json,
  });
  if (!r.produto) return { itens, aviso: `Não achei o código ${codigo} na base nem no Trier${r.motivo ? ` (${r.motivo})` : ""}.` };
  return { itens: [{ codigo, descricao: r.produto.descricao, preco: r.produto.preco, ean: null, linha: null, fabricante: null, origem: "trier", precoLiquido: r.produto.precoLiquido }] };
}

/** Lista de produtos de uma planilha (exportada do Trier: código, descrição e preço) para fazer vários cartazes de uma vez. */
export async function lerPlanilhaCartazes(fd: FormData): Promise<ResultadoBusca> {
  const sessao = await sessaoComAcesso();
  if (!sessao) return { itens: [], erro: "Sem acesso ao criador de cartazes." };
  const arq = fd.get("planilha");
  if (!(arq instanceof File) || arq.size === 0) return { itens: [], erro: "Escolha a planilha." };
  if (arq.size > 10 * 1024 * 1024) return { itens: [], erro: "Planilha muito grande (máximo 10 MB)." };
  try {
    const leitura = lerPlanilhaPrecos(Buffer.from(await arq.arrayBuffer()));
    const MAX = 300;
    return {
      itens: leitura.produtos.slice(0, MAX).map((p) => ({ codigo: p.codigo, descricao: p.descricao, preco: p.preco, ean: p.ean, linha: null, fabricante: null, origem: "planilha" })),
      aviso: leitura.produtos.length > MAX ? `A planilha tem ${leitura.produtos.length} produtos: vieram os ${MAX} primeiros.` : undefined,
    };
  } catch (e) {
    return { itens: [], erro: e instanceof Error ? e.message : "Não consegui ler a planilha." };
  }
}
